import { Router } from 'express';
import { RunStatus, TriggerType } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { idParam, pageMeta, paginate, paginationQuery, parse } from '../../lib/validate.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { userId } from '../../middleware/auth.js';
import { resumePausedRuns } from '../../services/automation-engine.js';

const router = Router();

const stepSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('SEND_EMAIL'),
    templateId: z.string().min(1, 'Choose a template'),
    subject: z
      .string()
      .trim()
      .max(500)
      .nullish()
      .transform((v) => (v ? v : null)),
  }),
  z.object({
    type: z.literal('WAIT'),
    delayMinutes: z.coerce.number().int().min(1).max(525_600),
  }),
]);

const automationBody = z
  .object({
    name: z.string().trim().min(1).max(150),
    description: z
      .string()
      .trim()
      .max(2000)
      .nullish()
      .transform((v) => (v ? v : null)),
    triggerType: z.nativeEnum(TriggerType),
    triggerValue: z.string().nullish(),
    senderId: z.string().nullish(),
    steps: z.array(stepSchema).min(1, 'Add at least one step').max(50),
  })
  .refine((b) => b.triggerType === 'CONTACT_CREATED' || !!b.triggerValue, {
    message: 'Choose which list or tag triggers this automation',
    path: ['triggerValue'],
  })
  .refine((b) => b.steps.some((s) => s.type === 'SEND_EMAIL'), {
    message: 'An automation needs at least one "Send email" step',
    path: ['steps'],
  });

type AutomationBody = z.infer<typeof automationBody>;

async function validateRefs(uid: string, body: AutomationBody) {
  if (body.senderId && !(await prisma.senderAccount.findFirst({ where: { id: body.senderId, userId: uid } }))) {
    throw notFound('Sender');
  }
  if (body.triggerType === 'LIST_JOINED') {
    if (!(await prisma.list.findFirst({ where: { id: body.triggerValue!, userId: uid } }))) throw notFound('List');
  }
  if (body.triggerType === 'TAG_ADDED') {
    if (!(await prisma.tag.findFirst({ where: { id: body.triggerValue!, userId: uid } }))) throw notFound('Tag');
  }
  const templateIds = [...new Set(body.steps.flatMap((s) => (s.type === 'SEND_EMAIL' ? [s.templateId] : [])))];
  const owned = await prisma.template.count({ where: { userId: uid, id: { in: templateIds } } });
  if (owned !== templateIds.length) throw badRequest('One or more steps use a template that does not exist');
}

const stepRows = (steps: AutomationBody['steps']) =>
  steps.map((s, position) =>
    s.type === 'SEND_EMAIL'
      ? { position, type: s.type, templateId: s.templateId, subject: s.subject }
      : { position, type: s.type, delayMinutes: s.delayMinutes },
  );

async function runStats(ids: string[]) {
  const rows = await prisma.automationRun.groupBy({
    by: ['automationId', 'status'],
    where: { automationId: { in: ids } },
    _count: { _all: true },
  });
  const blank = () => Object.fromEntries(Object.values(RunStatus).map((s) => [s, 0])) as Record<RunStatus, number>;
  const map = new Map(ids.map((id) => [id, blank()]));
  for (const r of rows) map.get(r.automationId)![r.status] = r._count._all;
  return map;
}

async function getOwned(uid: string, id: string) {
  const a = await prisma.automation.findFirst({
    where: { id, userId: uid },
    include: { steps: { orderBy: { position: 'asc' } } },
  });
  if (!a) throw notFound('Automation');
  return a;
}

async function respond(uid: string, id: string) {
  const a = await getOwned(uid, id);
  const [stats, sent] = await Promise.all([
    runStats([id]),
    prisma.emailMessage.count({ where: { automationId: id, status: 'SENT' } }),
  ]);
  return { ...a, runStats: stats.get(id)!, emailsSent: sent };
}

router.get('/', async (req, res) => {
  const uid = userId(req);
  const automations = await prisma.automation.findMany({
    where: { userId: uid },
    orderBy: { createdAt: 'desc' },
    include: { steps: { orderBy: { position: 'asc' } } },
  });
  const stats = await runStats(automations.map((a) => a.id));
  res.json(automations.map((a) => ({ ...a, runStats: stats.get(a.id)! })));
});

router.get('/:id', async (req, res) => {
  const { id } = parse(idParam, req.params);
  res.json(await respond(userId(req), id));
});

router.post('/', async (req, res) => {
  const uid = userId(req);
  const body = parse(automationBody, req.body);
  await validateRefs(uid, body);
  const a = await prisma.automation.create({
    data: {
      userId: uid,
      name: body.name,
      description: body.description,
      triggerType: body.triggerType,
      triggerValue: body.triggerType === 'CONTACT_CREATED' ? null : body.triggerValue,
        senderId: body.senderId ?? null,
      steps: { create: stepRows(body.steps) },
    },
  });
  res.status(201).json(await respond(uid, a.id));
});

router.put('/:id', async (req, res) => {
  const uid = userId(req);
  const { id } = parse(idParam, req.params);
  const body = parse(automationBody, req.body);
  const current = await getOwned(uid, id);
  if (current.status === 'ACTIVE') throw conflict('Pause the automation before editing it');
  await validateRefs(uid, body);
  await prisma.$transaction([
    prisma.automationStep.deleteMany({ where: { automationId: id } }),
    prisma.automation.update({
      where: { id },
      data: {
        name: body.name,
        description: body.description,
        triggerType: body.triggerType,
        triggerValue: body.triggerType === 'CONTACT_CREATED' ? null : body.triggerValue,
        senderId: body.senderId ?? null,
        steps: { create: stepRows(body.steps) },
      },
    }),
  ]);
  res.json(await respond(uid, id));
});

router.post('/:id/activate', async (req, res) => {
  const uid = userId(req);
  const { id } = parse(idParam, req.params);
  const a = await getOwned(uid, id);
  if (!a.steps.length) throw badRequest('Add steps before activating');
  await prisma.automation.update({ where: { id }, data: { status: 'ACTIVE' } });
  await resumePausedRuns(id);
  res.json(await respond(uid, id));
});

router.post('/:id/pause', async (req, res) => {
  const uid = userId(req);
  const { id } = parse(idParam, req.params);
  await getOwned(uid, id);
  await prisma.automation.update({ where: { id }, data: { status: 'PAUSED' } });
  res.json(await respond(uid, id));
});

router.delete('/:id', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { count } = await prisma.automation.deleteMany({ where: { id, userId: userId(req) } });
  if (!count) throw notFound('Automation');
  res.status(204).end();
});

router.get('/:id/runs', async (req, res) => {
  const uid = userId(req);
  const { id } = parse(idParam, req.params);
  const q = parse(paginationQuery.extend({ status: z.nativeEnum(RunStatus).optional() }), req.query);
  await getOwned(uid, id);
  const where = { automationId: id, ...(q.status && { status: q.status }) };
  const [total, rows] = await prisma.$transaction([
    prisma.automationRun.count({ where }),
    prisma.automationRun.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: { contact: { select: { id: true, email: true, firstName: true, lastName: true } } },
      ...paginate(q.page, q.pageSize),
    }),
  ]);
  res.json({ data: rows, meta: pageMeta(q.page, q.pageSize, total) });
});

export default router;
