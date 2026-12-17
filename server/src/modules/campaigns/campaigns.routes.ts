import { Router } from 'express';
import { CampaignStatus, TriggerType, type Campaign } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { idParam, pageMeta, paginate, paginationQuery, parse } from '../../lib/validate.js';
import { badRequest, conflict, notFound } from '../../lib/errors.js';
import { userId } from '../../middleware/auth.js';
import { enqueueCampaign, enqueueSend, enqueueSendPaced, removeCampaignJob } from '../../queues/index.js';
import { resolveSenderId } from '../../services/senders.js';
import { finalizeCampaignIfDone } from '../../services/delivery.js';
import { safeRender, sendTestEmail } from '../templates/templates.routes.js';
import { attachmentRelation, attachmentSelect } from '../../services/attachments.js';

const router = Router();

const optional = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

const campaignBody = z.object({
  name: z.string().trim().min(1).max(150),
  subject: z.string().trim().max(500).default(''),
  previewText: optional(255),
  html: z.string().max(2_000_000).default(''),
  fromName: optional(100),
  fromEmail: z
    .string()
    .trim()
    .toLowerCase()
    .email()
    .nullish()
    .or(z.literal('').transform(() => null)),
  listId: z.string().nullish(),
  templateId: z.string().nullish(),
  senderId: z.string().nullish(),
  /** Pacing: 0 = as fast as allowed, otherwise one email every N seconds (max 1 day). */
  sendIntervalSeconds: z.coerce.number().int().min(0).max(86_400).default(0),
  /** Automatic sending: null = one-time send to a list. */
  triggerType: z.nativeEnum(TriggerType).nullish(),
  triggerValue: z.string().max(50).nullish(),
  /** Automatic campaigns: wait this many minutes after the trigger (max 1 year). */
  delayMinutes: z.coerce.number().int().min(0).max(525_600).default(0),
  /** Uploaded files to send with every email. */
  attachmentIds: z.array(z.string().max(50)).max(10).optional(),
  /** Specific contacts chosen when not sending to a whole list. */
  recipientIds: z.array(z.string().max(50)).max(5000).optional(),
});

/** Partial update: fields without .default() so omitted fields are left untouched. */
const patchBody = campaignBody
  .extend({
    subject: z.string().trim().max(500).optional(),
    html: z.string().max(2_000_000).optional(),
    sendIntervalSeconds: z.coerce.number().int().min(0).max(86_400).optional(),
    delayMinutes: z.coerce.number().int().min(0).max(525_600).optional(),
  })
  .partial();

const EDITABLE: CampaignStatus[] = ['DRAFT', 'SCHEDULED', 'PAUSED'];

export interface CampaignStats {
  total: number;
  queued: number;
  sent: number;
  failed: number;
  opened: number;
  clicked: number;
  openRate: number;
  clickRate: number;
}

const emptyStats = (): CampaignStats => ({
  total: 0,
  queued: 0,
  sent: 0,
  failed: 0,
  opened: 0,
  clicked: 0,
  openRate: 0,
  clickRate: 0,
});

export async function campaignStats(ids: string[]): Promise<Map<string, CampaignStats>> {
  const map = new Map(ids.map((id) => [id, emptyStats()]));
  if (!ids.length) return map;
  const [byStatus, opened, clicked] = await Promise.all([
    prisma.emailMessage.groupBy({ by: ['campaignId', 'status'], where: { campaignId: { in: ids } }, _count: { _all: true } }),
    prisma.emailMessage.groupBy({
      by: ['campaignId'],
      where: { campaignId: { in: ids }, openedAt: { not: null } },
      _count: { _all: true },
    }),
    prisma.emailMessage.groupBy({
      by: ['campaignId'],
      where: { campaignId: { in: ids }, clickedAt: { not: null } },
      _count: { _all: true },
    }),
  ]);
  for (const row of byStatus) {
    const s = map.get(row.campaignId!);
    if (!s) continue;
    s.total += row._count._all;
    if (row.status === 'SENT') s.sent += row._count._all;
    else if (row.status === 'FAILED') s.failed += row._count._all;
    else s.queued += row._count._all;
  }
  for (const row of opened) map.get(row.campaignId!)!.opened = row._count._all;
  for (const row of clicked) map.get(row.campaignId!)!.clicked = row._count._all;
  for (const s of map.values()) {
    s.openRate = s.sent ? s.opened / s.sent : 0;
    s.clickRate = s.sent ? s.clicked / s.sent : 0;
  }
  return map;
}

async function getOwned(uid: string, id: string) {
  const c = await prisma.campaign.findFirst({
    where: { id, userId: uid },
    include: {
      list: { select: { id: true, name: true } },
      sender: { select: { id: true, label: true, fromName: true, fromEmail: true, status: true } },
      attachments: attachmentSelect,
      recipients: {
        select: {
          contact: { select: { id: true, email: true, firstName: true, lastName: true, company: true, status: true } },
        },
        orderBy: { addedAt: 'asc' },
      },
      _count: { select: { recipients: true } },
    },
  });
  if (!c) throw notFound('Campaign');
  return c;
}

async function respond(uid: string, id: string) {
  const { recipients, ...c } = await getOwned(uid, id);
  const stats = await campaignStats([id]);
  return { ...c, recipients: recipients.map((r) => r.contact), stats: stats.get(id)! };
}

async function recipientRelation(uid: string, ids: string[] | undefined) {
  if (ids === undefined) return undefined;
  const unique = [...new Set(ids)];
  if (!unique.length) return [];
  const found = await prisma.contact.findMany({ where: { id: { in: unique }, userId: uid }, select: { id: true } });
  if (found.length !== unique.length) throw notFound('Contact');
  return unique.map((contactId) => ({ contactId }));
}

async function assertRefsOwned(
  uid: string,
  body: {
    listId?: string | null;
    templateId?: string | null;
    senderId?: string | null;
    triggerType?: TriggerType | null;
    triggerValue?: string | null;
  },
) {
  if (body.triggerValue && body.triggerType === 'LIST_JOINED' && !(await prisma.list.findFirst({ where: { id: body.triggerValue, userId: uid } }))) {
    throw notFound('List');
  }
  if (body.triggerValue && body.triggerType === 'TAG_ADDED' && !(await prisma.tag.findFirst({ where: { id: body.triggerValue, userId: uid } }))) {
    throw notFound('Tag');
  }
  if (body.senderId && !(await prisma.senderAccount.findFirst({ where: { id: body.senderId, userId: uid } }))) {
    throw notFound('Sender');
  }
  if (body.listId && !(await prisma.list.findFirst({ where: { id: body.listId, userId: uid } }))) {
    throw notFound('List');
  }
  if (body.templateId && !(await prisma.template.findFirst({ where: { id: body.templateId, userId: uid } }))) {
    throw notFound('Template');
  }
}

function assertContent(c: Campaign) {
  if (!c.subject.trim()) throw badRequest('The campaign needs a subject line');
  if (!c.html.trim()) throw badRequest('The campaign has no email content');
  safeRender({ subject: c.subject, html: c.html, previewText: c.previewText });
}

function assertSendable(c: Campaign & { _count: { recipients: number } }) {
  if (c.triggerType) throw conflict('This campaign sends automatically. Turn it on instead.');
  if (!c.listId && c._count.recipients === 0) throw badRequest('Choose a recipient list or specific people before sending');
  assertContent(c);
}

function assertActivatable(c: Campaign) {
  if (!c.triggerType) throw conflict('Only automatic campaigns can be turned on');
  if (c.triggerType !== 'CONTACT_CREATED' && !c.triggerValue) {
    throw badRequest(c.triggerType === 'LIST_JOINED' ? 'Choose which list starts this email' : 'Choose which tag starts this email');
  }
  assertContent(c);
}

/** Queue an automatic campaign's waiting emails again (after a pause), keeping each one's planned time. */
async function requeueAutomatic(id: string) {
  const queued = await prisma.emailMessage.findMany({ where: { campaignId: id, status: 'QUEUED' }, select: { id: true, scheduledFor: true } });
  const now = Date.now();
  await enqueueSendPaced(
    queued.map((m) => ({ messageId: m.id, delayMs: m.scheduledFor ? m.scheduledFor.getTime() - now : 0 })),
    `resume${now}`,
  );
}

router.get('/', async (req, res) => {
  const uid = userId(req);
  const q = parse(paginationQuery.extend({
      status: z.nativeEnum(CampaignStatus).optional(),
      kind: z.enum(['once', 'automatic']).optional(),
    }), req.query);
  const where = {
    userId: uid,
    ...(q.status && { status: q.status }),
    ...(q.kind === 'once' && { triggerType: null }),
    ...(q.kind === 'automatic' && { triggerType: { not: null } }),
    ...(q.search && { name: { contains: q.search } }),
  };
  const [total, rows] = await prisma.$transaction([
    prisma.campaign.count({ where }),
    prisma.campaign.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: { list: { select: { id: true, name: true } }, _count: { select: { recipients: true } } },
      omit: { html: true },
      ...paginate(q.page, q.pageSize),
    }),
  ]);
  const stats = await campaignStats(rows.map((r) => r.id));
  res.json({
    data: rows.map((r) => ({ ...r, stats: stats.get(r.id)! })),
    meta: pageMeta(q.page, q.pageSize, total),
  });
});

router.get('/:id', async (req, res) => {
  const { id } = parse(idParam, req.params);
  res.json(await respond(userId(req), id));
});

router.post('/', async (req, res) => {
  const uid = userId(req);
  const { attachmentIds, recipientIds, ...body } = parse(campaignBody, req.body);
  await assertRefsOwned(uid, body);
  const attachments = await attachmentRelation(uid, attachmentIds);
  const recipients = await recipientRelation(uid, recipientIds);
  const useList = Boolean(body.listId);

  let { subject, html } = body;
  if (body.templateId && (!html || !subject)) {
    const t = await prisma.template.findUniqueOrThrow({ where: { id: body.templateId } });
    html ||= t.html;
    subject ||= t.subject;
  }
  const c = await prisma.campaign.create({
    data: {
      ...body,
      subject,
      html,
      listId: body.listId ?? null,
      templateId: body.templateId ?? null,
      senderId: body.senderId ?? null,
      userId: uid,
      ...(attachments && { attachments: { connect: attachments } }),
      ...(!useList && recipients?.length && { recipients: { create: recipients } }),
    },
  });
  res.status(201).json(await respond(uid, c.id));
});

router.patch('/:id', async (req, res) => {
  const uid = userId(req);
  const { id } = parse(idParam, req.params);
  const { attachmentIds, recipientIds, ...body } = parse(patchBody, req.body);
  const c = await getOwned(uid, id);
  if (!EDITABLE.includes(c.status)) throw conflict(`A ${c.status.toLowerCase()} campaign can't be edited`);
  await assertRefsOwned(uid, body);
  const attachments = await attachmentRelation(uid, attachmentIds);
  const recipients = await recipientRelation(uid, recipientIds);
  const recipientMutation =
    body.listId
      ? { recipients: { deleteMany: {} } }
      : recipients !== undefined
        ? { recipients: { deleteMany: {}, ...(recipients.length ? { create: recipients } : {}) } }
        : {};
  await prisma.campaign.update({
    where: { id },
    data: {
      ...body,
      ...(recipients?.length && body.listId === undefined ? { listId: null } : {}),
      ...(attachments && { attachments: { set: attachments } }),
      ...recipientMutation,
    },
  });
  res.json(await respond(uid, id));
});

router.delete('/:id', async (req, res) => {
  const uid = userId(req);
  const { id } = parse(idParam, req.params);
  const c = await getOwned(uid, id);
  if (c.status === 'SENDING' || c.status === 'ACTIVE') throw conflict('Pause the campaign before deleting it');
  await removeCampaignJob(id);
  await prisma.campaign.delete({ where: { id } });
  res.status(204).end();
});

router.post('/:id/send', async (req, res) => {
  const uid = userId(req);
  const { id } = parse(idParam, req.params);
  const c = await getOwned(uid, id);
  if (!['DRAFT', 'SCHEDULED'].includes(c.status)) throw conflict(`A ${c.status.toLowerCase()} campaign can't be sent`);
  assertSendable(c);
  await prisma.campaign.update({ where: { id }, data: { status: 'SENDING', scheduledAt: null } });
  await enqueueCampaign(id);
  res.json(await respond(uid, id));
});

router.post('/:id/schedule', async (req, res) => {
  const uid = userId(req);
  const { id } = parse(idParam, req.params);
  const { scheduledAt } = parse(z.object({ scheduledAt: z.coerce.date() }), req.body);
  if (scheduledAt.getTime() < Date.now() + 60_000) throw badRequest('Schedule at least one minute in the future');
  const c = await getOwned(uid, id);
  if (!['DRAFT', 'SCHEDULED'].includes(c.status)) throw conflict(`A ${c.status.toLowerCase()} campaign can't be scheduled`);
  assertSendable(c);
  await prisma.campaign.update({ where: { id }, data: { status: 'SCHEDULED', scheduledAt } });
  await enqueueCampaign(id, scheduledAt.getTime() - Date.now());
  res.json(await respond(uid, id));
});

router.post('/:id/unschedule', async (req, res) => {
  const uid = userId(req);
  const { id } = parse(idParam, req.params);
  const c = await getOwned(uid, id);
  if (c.status !== 'SCHEDULED') throw conflict('Campaign is not scheduled');
  await removeCampaignJob(id);
  await prisma.campaign.update({ where: { id }, data: { status: 'DRAFT', scheduledAt: null } });
  res.json(await respond(uid, id));
});

router.post('/:id/pause', async (req, res) => {
  const uid = userId(req);
  const { id } = parse(idParam, req.params);
  const c = await getOwned(uid, id);
  if (c.status !== 'SENDING' && c.status !== 'ACTIVE') throw conflict('Only a sending or active campaign can be paused');
  await prisma.campaign.update({ where: { id }, data: { status: 'PAUSED' } });
  res.json(await respond(uid, id));
});

router.post('/:id/resume', async (req, res) => {
  const uid = userId(req);
  const { id } = parse(idParam, req.params);
  const c = await getOwned(uid, id);
  if (c.status !== 'PAUSED') throw conflict('Campaign is not paused');
  if (c.triggerType) {
    assertActivatable(c);
    await prisma.campaign.update({ where: { id }, data: { status: 'ACTIVE' } });
    await requeueAutomatic(id);
    res.json(await respond(uid, id));
    return;
  }
  await prisma.campaign.update({ where: { id }, data: { status: 'SENDING' } });
  const queued = await prisma.emailMessage.findMany({
    where: { campaignId: id, status: 'QUEUED' },
    select: { id: true },
    orderBy: [{ scheduledFor: 'asc' }, { createdAt: 'asc' }],
  });
  const suffix = `resume${Date.now()}`;
  if (c.sendIntervalSeconds > 0) {
    // Re-space the remaining emails from now so pacing is kept after a pause.
    const start = Date.now();
    const plan = queued.map((m, i) => ({ messageId: m.id, at: new Date(start + i * c.sendIntervalSeconds * 1000) }));
    await prisma.$transaction(
      plan.map((p) => prisma.emailMessage.update({ where: { id: p.messageId }, data: { scheduledFor: p.at } })),
    );
    await enqueueSendPaced(
      plan.map((p) => ({ messageId: p.messageId, delayMs: p.at.getTime() - Date.now() })),
      suffix,
    );
  } else {
    await enqueueSend(
      queued.map((m) => m.id),
      suffix,
    );
  }
  // Dispatch again in case it was paused before every recipient was queued (idempotent).
  await enqueueCampaign(id);
  await finalizeCampaignIfDone(id);
  res.json(await respond(uid, id));
});

router.post('/:id/activate', async (req, res) => {
  const uid = userId(req);
  const { id } = parse(idParam, req.params);
  const c = await getOwned(uid, id);
  if (c.status !== 'DRAFT' && c.status !== 'PAUSED') throw conflict(`A ${c.status.toLowerCase()} campaign can't be turned on`);
  assertActivatable(c);
  await prisma.campaign.update({ where: { id }, data: { status: 'ACTIVE', startedAt: c.startedAt ?? new Date() } });
  if (c.status === 'PAUSED') await requeueAutomatic(id);
  res.json(await respond(uid, id));
});

router.post('/:id/duplicate', async (req, res) => {
  const uid = userId(req);
  const { id } = parse(idParam, req.params);
  const c = await getOwned(uid, id);
  const copy = await prisma.campaign.create({
    data: {
      userId: uid,
      name: `${c.name} (copy)`.slice(0, 150),
      subject: c.subject,
      previewText: c.previewText,
      html: c.html,
      fromName: c.fromName,
      fromEmail: c.fromEmail,
      listId: c.listId,
      templateId: c.templateId,
      senderId: c.senderId,
      sendIntervalSeconds: c.sendIntervalSeconds,
      triggerType: c.triggerType,
      triggerValue: c.triggerValue,
      delayMinutes: c.delayMinutes,
      attachments: { connect: c.attachments.map((a) => ({ id: a.id })) },
      ...(c.recipients.length ? { recipients: { create: c.recipients.map((r) => ({ contactId: r.contact.id })) } } : {}),
    },
  });
  res.status(201).json(await respond(uid, copy.id));
});

router.post('/:id/test', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { to } = parse(z.object({ to: z.string().trim().toLowerCase().email() }), req.body);
  const c = await getOwned(userId(req), id);
  if (!c.html.trim()) throw badRequest('The campaign has no email content');
  const senderId = await resolveSenderId(c.userId, c.senderId);
  await sendTestEmail(
    to,
    { subject: c.subject || '(no subject)', html: c.html, previewText: c.previewText },
    senderId,
    c.attachments.map((a) => a.id),
  );
  res.json({ ok: true });
});

export default router;
