import { Router } from 'express';
import { StageKind } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { idParam, parse } from '../../lib/validate.js';
import { AppError, notFound } from '../../lib/errors.js';
import { requireRole } from '../../lib/access.js';
import { currentUser } from '../../middleware/auth.js';
import { randomBytes } from 'node:crypto';
import { env } from '../../config/env.js';
import { pluginZip } from '../inbound/wp-plugin.js';

const router = Router();

router.get('/', async (req, res) => {
  const me = currentUser(req);
  res.json(await prisma.workspace.findUniqueOrThrow({ where: { id: me.workspaceId }, select: { id: true, name: true, currency: true } }));
});

/** Website forms: the key and address forms post to. */
const formsInfo = (formKey: string | null) => ({
  enabled: Boolean(formKey),
  key: formKey,
  endpoint: `${env.PUBLIC_API_URL}/api/inbound/forms`,
  /** WordPress on the internet can't reach a CRM running on this computer. */
  local: /localhost|127\.0\.0\.1/.test(env.PUBLIC_API_URL),
});

router.get('/forms', requireRole('ADMIN'), async (req, res) => {
  const me = currentUser(req);
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: me.workspaceId }, select: { formKey: true } });
  const received = await prisma.contact.count({ where: { workspaceId: me.workspaceId, source: { startsWith: 'Website' } } });
  res.json({ ...formsInfo(ws.formKey), received });
});

/** Turn website forms on, or replace the key (the old one stops working at once). */
router.post('/forms/key', requireRole('ADMIN'), async (req, res) => {
  const me = currentUser(req);
  const formKey = `crm_${randomBytes(24).toString('base64url')}`;
  await prisma.workspace.update({ where: { id: me.workspaceId }, data: { formKey } });
  res.json({ ...formsInfo(formKey), received: 0 });
});

router.delete('/forms/key', requireRole('ADMIN'), async (req, res) => {
  const me = currentUser(req);
  await prisma.workspace.update({ where: { id: me.workspaceId }, data: { formKey: null } });
  res.status(204).end();
});

/** The WordPress plugin, with this CRM's address and key built in. */
router.get('/forms/wordpress-plugin', requireRole('ADMIN'), async (req, res) => {
  const me = currentUser(req);
  const ws = await prisma.workspace.findUniqueOrThrow({ where: { id: me.workspaceId }, select: { formKey: true } });
  if (!ws.formKey) throw new AppError(409, 'Turn on website forms first', 'FORMS_OFF');
  const zip = await pluginZip(formsInfo(ws.formKey).endpoint, ws.formKey);
  res.setHeader('Content-Type', 'application/zip');
  res.setHeader('Content-Disposition', 'attachment; filename="crm-forms.zip"');
  res.send(zip);
});

const workspaceBody = z.object({
  name: z.string().trim().min(1).max(120).optional(),
  currency: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z]{3}$/, 'Use a 3-letter currency code such as USD, EUR or INR')
    .optional(),
});

router.patch('/', requireRole('ADMIN'), async (req, res) => {
  const me = currentUser(req);
  const body = parse(workspaceBody, req.body);
  res.json(
    await prisma.workspace.update({
      where: { id: me.workspaceId },
      data: body,
      select: { id: true, name: true, currency: true },
    }),
  );
});

// ---- Sample data -----------------------------------------------------------------------
// The demo seed uses reserved ".example" addresses for every company, contact and teammate, so the sample records
// can be told apart from real ones and removed without touching anything imported or typed in.

async function sampleRecords(workspaceId: string, keepUserId: string) {
  const [companies, contacts, users] = await Promise.all([
    prisma.company.findMany({ where: { workspaceId, domain: { endsWith: '.example' } }, select: { id: true } }),
    prisma.contact.findMany({ where: { workspaceId, email: { endsWith: '.example' } }, select: { id: true } }),
    prisma.user.findMany({ where: { workspaceId, email: { endsWith: '@example.com' }, id: { not: keepUserId } }, select: { id: true } }),
  ]);
  const companyIds = companies.map((c) => c.id);
  const contactIds = contacts.map((c) => c.id);
  const deals = await prisma.deal.findMany({
    where: { workspaceId, OR: [{ companyId: { in: companyIds } }, { contactId: { in: contactIds } }] },
    select: { id: true },
  });
  return { companyIds, contactIds, dealIds: deals.map((d) => d.id), userIds: users.map((u) => u.id) };
}

router.get('/sample-data', requireRole('ADMIN'), async (req, res) => {
  const me = currentUser(req);
  const r = await sampleRecords(me.workspaceId, me.id);
  res.json({ companies: r.companyIds.length, contacts: r.contactIds.length, deals: r.dealIds.length, teammates: r.userIds.length });
});

/** Delete the demo companies, contacts, deals (with their activities) and demo teammates. Your own account stays. */
router.delete('/sample-data', requireRole('ADMIN'), async (req, res) => {
  const me = currentUser(req);
  const r = await sampleRecords(me.workspaceId, me.id);
  const [deals, contacts, companies, teammates] = await prisma.$transaction([
    prisma.deal.deleteMany({ where: { id: { in: r.dealIds } } }),
    prisma.contact.deleteMany({ where: { id: { in: r.contactIds } } }),
    prisma.company.deleteMany({ where: { id: { in: r.companyIds } } }),
    prisma.user.deleteMany({ where: { id: { in: r.userIds } } }),
  ]);
  res.json({ deals: deals.count, contacts: contacts.count, companies: companies.count, teammates: teammates.count });
});

// ---- Pipeline stages ------------------------------------------------------------------

const stageSelect = { id: true, name: true, position: true, probability: true, kind: true } as const;

router.get('/stages', async (req, res) => {
  const me = currentUser(req);
  const stages = await prisma.stage.findMany({
    where: { workspaceId: me.workspaceId },
    orderBy: { position: 'asc' },
    select: { ...stageSelect, _count: { select: { deals: true } } },
  });
  res.json(stages.map(({ _count, ...s }) => ({ ...s, dealCount: _count.deals })));
});

const stageBody = z.object({
  name: z.string().trim().min(1).max(60),
  probability: z.coerce.number().int().min(0).max(100),
  kind: z.nativeEnum(StageKind).default('OPEN'),
});

router.post('/stages', requireRole('ADMIN'), async (req, res) => {
  const me = currentUser(req);
  const body = parse(stageBody, req.body);
  const last = await prisma.stage.findFirst({
    where: { workspaceId: me.workspaceId },
    orderBy: { position: 'desc' },
    select: { position: true },
  });
  const stage = await prisma.stage.create({
    data: { ...body, workspaceId: me.workspaceId, position: (last?.position ?? -1) + 1 },
    select: stageSelect,
  });
  res.status(201).json(stage);
});

router.patch('/stages/:id', requireRole('ADMIN'), async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const body = parse(stageBody.partial(), req.body);
  const stage = await prisma.stage.findFirst({ where: { id, workspaceId: me.workspaceId } });
  if (!stage) throw notFound('Stage');

  const updated = await prisma.$transaction(async (tx) => {
    const s = await tx.stage.update({ where: { id }, data: body, select: stageSelect });
    // Changing whether a stage closes deals updates the deals already in it.
    if (body.kind && body.kind !== stage.kind) {
      await tx.deal.updateMany({
        where: { stageId: id },
        data: { closedAt: body.kind === 'OPEN' ? null : new Date() },
      });
    }
    return s;
  });
  res.json(updated);
});

router.put('/stages/order', requireRole('ADMIN'), async (req, res) => {
  const me = currentUser(req);
  const { ids } = parse(z.object({ ids: z.array(z.string()).min(1).max(50) }), req.body);
  const stages = await prisma.stage.findMany({ where: { workspaceId: me.workspaceId }, select: { id: true } });
  const known = new Set(stages.map((s) => s.id));
  if (ids.length !== known.size || !ids.every((id) => known.has(id))) {
    throw new AppError(422, 'Send every stage id exactly once', 'VALIDATION_ERROR');
  }
  await prisma.$transaction(ids.map((id, position) => prisma.stage.update({ where: { id }, data: { position } })));
  res.status(204).end();
});

router.delete('/stages/:id', requireRole('ADMIN'), async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const { moveTo } = parse(z.object({ moveTo: z.string().optional() }), req.query);
  const stage = await prisma.stage.findFirst({ where: { id, workspaceId: me.workspaceId } });
  if (!stage) throw notFound('Stage');

  const remaining = await prisma.stage.findMany({ where: { workspaceId: me.workspaceId, id: { not: id } } });
  if (!remaining.some((s) => s.kind === 'OPEN')) throw new AppError(422, 'Keep at least one open stage', 'VALIDATION_ERROR');

  const dealCount = await prisma.deal.count({ where: { stageId: id } });
  if (dealCount) {
    const target = remaining.find((s) => s.id === moveTo);
    if (!target) {
      throw new AppError(422, `This stage has ${dealCount} deal(s). Choose a stage to move them to.`, 'STAGE_NOT_EMPTY');
    }
    await prisma.deal.updateMany({
      where: { stageId: id },
      data: { stageId: target.id, closedAt: target.kind === 'OPEN' ? null : new Date() },
    });
  }
  await prisma.stage.delete({ where: { id } });
  res.status(204).end();
});

export default router;
