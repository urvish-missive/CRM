import { Router } from 'express';
import { EnrollmentStatus, LifecycleStage, LinkedInKind, Prisma, StepChannel, LinkedInStatus } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { idParam, optionalId, optionalText, pageMeta, paginate, parse } from '../../lib/validate.js';
import { AppError, notFound } from '../../lib/errors.js';
import { assertCanEdit, canUseMailbox, forbidden, ownRecords, userSummary } from '../../lib/access.js';
import { currentUser, type AuthUser } from '../../middleware/auth.js';
import { mergeFields } from '../../services/render.js';
import { firstRunAt, isValidTimeZone } from '../../services/schedule.js';
import { campaignsFedByRules, leadEvent } from '../../services/automations.js';
import { checkStepAttachments, stepAttachmentsSchema } from '../../services/attachments.js';
import { CONNECT_NOTE_LIMIT, aiCredentialsPresent, aiNotConfigured, writeMessage } from '../../services/ai-writer.js';

/**
 * Campaigns: a one-off email (one step) or a sequence of email and LinkedIn steps with waits between
 * them. Contacts are enrolled, and the outreach worker runs each contact's next step when it is due.
 */
const router = Router();

const stepBody = z
  .object({
    channel: z.nativeEnum(StepChannel).default('EMAIL'),
    linkedinKind: z.nativeEnum(LinkedInKind).nullish(),
    delayDays: z.coerce.number().int().min(0).max(90).default(0),
    subject: optionalText(255),
    body: z.string().trim().min(1, 'Write the message for every step').max(20000),
    aiPersonalize: z.boolean().default(false),
    attachments: stepAttachmentsSchema,
  })
  .superRefine((s, ctx) => {
    if (s.channel === 'EMAIL' && !s.subject && !s.aiPersonalize) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['subject'], message: 'Email steps need a subject (or turn on AI personalisation)' });
    }
    if (s.channel === 'LINKEDIN' && s.linkedinKind === 'CONNECT' && !s.aiPersonalize && s.body.length > CONNECT_NOTE_LIMIT) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['body'], message: `LinkedIn connection notes are limited to ${CONNECT_NOTE_LIMIT} characters` });
    }
  });

const campaignBody = z.object({
  name: z.string().trim().min(1).max(150),
  senderId: optionalId,
  aiBrief: optionalText(5000),
  steps: z.array(stepBody).max(10).optional(),
  sendDays: z.string().regex(/^[1-7](,[1-7]){0,6}$/, 'Pick at least one sending day').optional(),
  sendFrom: z.coerce.number().int().min(0).max(1439).optional(),
  sendTo: z.coerce.number().int().min(1).max(1440).optional(),
  timezone: z.string().trim().max(64).refine(isValidTimeZone, 'Unknown time zone').optional(),
  startAt: z.coerce.date().nullish(),
});

/** Text like [[your offer]] in a ready-made template must be replaced before anything is sent. */
const PLACEHOLDER = /\[\[[^\]]{1,80}\]\]/;

async function checkAttachments(workspaceId: string, steps?: { channel: StepChannel; attachments: z.infer<typeof stepAttachmentsSchema> }[]) {
  for (const [i, s] of (steps ?? []).entries()) {
    if (s.channel !== 'EMAIL' && s.attachments.length) throw new AppError(422, `Step ${i + 1}: only email steps can have files`, 'VALIDATION_ERROR');
    const problem = await checkStepAttachments(workspaceId, s.attachments);
    if (problem) throw new AppError(422, `Step ${i + 1}: ${problem}`, 'VALIDATION_ERROR');
  }
}

function checkWindow(from?: number, to?: number) {
  if (from !== undefined && to !== undefined && to <= from) {
    throw new AppError(422, 'The sending window must end after it starts', 'VALIDATION_ERROR');
  }
}

const enrollmentQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  status: z.nativeEnum(EnrollmentStatus).optional(),
});

const include = {
  owner: userSummary,
  sender: { select: { id: true, label: true, fromName: true, fromEmail: true, active: true, ownerId: true } },
  steps: { orderBy: { position: 'asc' } },
} satisfies Prisma.CampaignInclude;

async function load(me: AuthUser, id: string) {
  const c = await prisma.campaign.findFirst({ where: { id, ...ownRecords(me) }, include });
  if (!c) throw notFound('Campaign');
  return c;
}

async function stats(ids: string[]) {
  const empty = () => ({ enrolled: 0, active: 0, completed: 0, replied: 0, stopped: 0, unsubscribed: 0, failed: 0, sent: 0, opened: 0, clicked: 0, linkedin: 0 });
  const map = new Map(ids.map((id) => [id, empty()]));
  if (!ids.length) return map;
  const [byStatus, sent, opened, clicked, linkedin] = await Promise.all([
    prisma.campaignEnrollment.groupBy({ by: ['campaignId', 'status'], where: { campaignId: { in: ids } }, _count: true }),
    prisma.emailMessage.groupBy({ by: ['campaignId'], where: { campaignId: { in: ids }, status: 'SENT' }, _count: true }),
    prisma.emailMessage.groupBy({ by: ['campaignId'], where: { campaignId: { in: ids }, openedAt: { not: null } }, _count: true }),
    prisma.emailMessage.groupBy({ by: ['campaignId'], where: { campaignId: { in: ids }, clickedAt: { not: null } }, _count: true }),
    prisma.linkedInOutreach.groupBy({ by: ['campaignId'], where: { campaignId: { in: ids } }, _count: true }),
  ]);
  for (const r of byStatus) {
    const s = map.get(r.campaignId)!;
    s.enrolled += r._count;
    const key = r.status.toLowerCase() as keyof ReturnType<typeof empty>;
    s[key] += r._count;
  }
  for (const r of sent) map.get(r.campaignId!)!.sent = r._count;
  for (const r of opened) map.get(r.campaignId!)!.opened = r._count;
  for (const r of clicked) map.get(r.campaignId!)!.clicked = r._count;
  for (const r of linkedin) map.get(r.campaignId!)!.linkedin = r._count;
  return map;
}

/** Nobody but an admin sends from a teammate's mailbox, also not by changing or starting a campaign that uses it. */
function assertMailbox(me: AuthUser, sender: { ownerId: string | null } | null) {
  if (sender && !canUseMailbox(me, sender.ownerId)) {
    throw forbidden("This campaign sends from a teammate's mailbox. Choose your own mailbox first, or ask its owner or an admin.");
  }
}

/** The mailbox chosen for a campaign: your own or a shared one, or any for admins. */
async function checkSender(me: AuthUser, senderId: string | null | undefined) {
  if (!senderId) return;
  const sender = await prisma.senderAccount.findFirst({ where: { id: senderId, workspaceId: me.workspaceId } });
  if (!sender) throw new AppError(422, 'Sending account not found', 'VALIDATION_ERROR');
  assertMailbox(me, sender);
}

router.get('/', async (req, res) => {
  const me = currentUser(req);
  const rows = await prisma.campaign.findMany({ where: ownRecords(me), include, orderBy: { createdAt: 'desc' } });
  const s = await stats(rows.map((r) => r.id));
  res.json(rows.map((r) => ({ ...r, stats: s.get(r.id) })));
});

router.get('/:id', async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const q = parse(enrollmentQuery, req.query);
  const campaign = await load(me, id);
  const where: Prisma.CampaignEnrollmentWhereInput = { campaignId: id, ...(q.status && { status: q.status }) };
  const [total, enrollments, s] = await Promise.all([
    prisma.campaignEnrollment.count({ where }),
    prisma.campaignEnrollment.findMany({
      where,
      include: {
        contact: {
          select: {
            id: true, ownerId: true, firstName: true, lastName: true, email: true, jobTitle: true, linkedinUrl: true, unsubscribedAt: true,
            company: { select: { id: true, name: true } },
          },
        },
        emails: { select: { id: true, sentAt: true, openedAt: true, clickedAt: true, status: true }, orderBy: { sentAt: 'desc' }, take: 1 },
      },
      orderBy: { createdAt: 'desc' },
      ...paginate(q.page, q.pageSize),
    }),
    stats([id]),
  ]);
  res.json({
    ...campaign,
    stats: s.get(id),
    enrollments: {
      data: enrollments.map(({ emails, lockedUntil: _l, ...e }) => ({ ...e, lastEmail: emails[0] ?? null })),
      meta: pageMeta(q.page, q.pageSize, total),
    },
  });
});

router.post('/', async (req, res) => {
  const me = currentUser(req);
  const { steps, ...body } = parse(campaignBody, req.body);
  checkWindow(body.sendFrom ?? 540, body.sendTo ?? 1020);
  await checkAttachments(me.workspaceId, steps);
  await checkSender(me, body.senderId);
  const campaign = await prisma.campaign.create({
    data: {
      ...body,
      senderId: body.senderId ?? null,
      workspaceId: me.workspaceId,
      ownerId: me.id,
      steps: { create: (steps ?? []).map((s, position) => ({ ...s, linkedinKind: s.channel === 'LINKEDIN' ? (s.linkedinKind ?? 'MESSAGE') : null, position })) },
    },
    include,
  });
  res.status(201).json(campaign);
});

router.patch('/:id', async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const existing = await load(me, id);
  assertCanEdit(me, existing.ownerId, 'campaign');
  const { steps, ...body } = parse(campaignBody.partial(), req.body);
  checkWindow(body.sendFrom ?? existing.sendFrom, body.sendTo ?? existing.sendTo);
  await checkAttachments(me.workspaceId, steps);
  if (body.senderId !== undefined) await checkSender(me, body.senderId);
  else assertMailbox(me, existing.sender);
  if (steps && existing.status === 'ACTIVE') {
    throw new AppError(422, 'Pause the campaign before changing its steps', 'CAMPAIGN_RUNNING');
  }
  await prisma.$transaction(async (tx) => {
    await tx.campaign.update({ where: { id }, data: body });
    if (steps) {
      await tx.campaignStep.deleteMany({ where: { campaignId: id } });
      await tx.campaignStep.createMany({
        data: steps.map((s, position) => ({
          ...s,
          linkedinKind: s.channel === 'LINKEDIN' ? (s.linkedinKind ?? 'MESSAGE') : null,
          campaignId: id,
          position,
        })),
      });
    }
  });
  res.json(await load(me, id));
});

router.delete('/:id', async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const existing = await load(me, id);
  assertCanEdit(me, existing.ownerId, 'campaign');
  if (existing.status === 'ACTIVE') throw new AppError(422, 'Pause the campaign before deleting it', 'CAMPAIGN_RUNNING');
  await prisma.campaign.delete({ where: { id } });
  res.status(204).end();
});

const enrollBody = z.object({
  contactIds: z.array(z.string().max(50)).max(5000).optional(),
  filter: z
    .object({
      search: z.string().trim().max(200).optional(),
      lifecycle: z.nativeEnum(LifecycleStage).optional(),
      ownerId: z.string().max(50).optional(),
      companyId: z.string().max(50).optional(),
      linkedinStatus: z.nativeEnum(LinkedInStatus).optional(),
    })
    .optional(),
});

/** Add contacts, by id or by the same filters as the contacts list. Everyone but an admin can add only their own. */
router.post('/:id/contacts', async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const campaign = await load(me, id);
  assertCanEdit(me, campaign.ownerId, 'campaign');
  assertMailbox(me, campaign.sender);
  if (campaign.status === 'COMPLETED') throw new AppError(422, 'This campaign has finished. Create a new one.', 'CAMPAIGN_DONE');
  const { contactIds, filter } = parse(enrollBody, req.body);
  if (!contactIds?.length && !filter) throw new AppError(422, 'Choose contacts to add', 'VALIDATION_ERROR');

  const where: Prisma.ContactWhereInput = {
    AND: ownRecords(me),
    ...(contactIds?.length && { id: { in: contactIds } }),
    ...(filter?.lifecycle && { lifecycle: filter.lifecycle }),
    ...(filter?.companyId && { companyId: filter.companyId }),
    ...(filter?.linkedinStatus && { linkedinStatus: filter.linkedinStatus }),
    ...(filter?.ownerId && { ownerId: filter.ownerId === 'none' ? null : filter.ownerId }),
    ...(filter?.search && {
      OR: [
        { firstName: { contains: filter.search } },
        { lastName: { contains: filter.search } },
        { email: { contains: filter.search } },
        { source: { contains: filter.search } },
        { company: { name: { contains: filter.search } } },
      ],
    }),
  };
  const found = await prisma.contact.findMany({ where, select: { id: true, doNotContact: true }, take: 5000 });
  // People who said no are never added.
  const matched = found.filter((c) => !c.doNotContact);
  const first = campaign.steps[0];
  const result = await prisma.campaignEnrollment.createMany({
    data: matched.map((c) => ({
      campaignId: id,
      contactId: c.id,
      nextRunAt: campaign.status === 'ACTIVE' ? firstRunAt(campaign, first?.delayDays ?? 0) : null,
    })),
    skipDuplicates: true,
  });
  res.json({
    matched: found.length,
    doNotContact: found.length - matched.length,
    added: result.count,
    alreadyIn: matched.length - result.count,
    notYours: contactIds?.length && !filter ? new Set(contactIds).size - found.length : 0,
  });
});

router.patch('/:id/enrollments/:enrollmentId', async (req, res) => {
  const me = currentUser(req);
  const { id, enrollmentId } = parse(z.object({ id: z.string().max(50), enrollmentId: z.string().max(50) }), req.params);
  const campaign = await load(me, id);
  assertCanEdit(me, campaign.ownerId, 'campaign');
  const { status } = parse(z.object({ status: z.enum(['ACTIVE', 'REPLIED', 'STOPPED']) }), req.body);
  if (status === 'ACTIVE') assertMailbox(me, campaign.sender);
  const enrollment = await prisma.campaignEnrollment.findFirst({ where: { id: enrollmentId, campaignId: id } });
  if (!enrollment) throw notFound('Contact in this campaign');
  const done = enrollment.stepIndex >= campaign.steps.length;
  const updated = await prisma.campaignEnrollment.update({
    where: { id: enrollmentId },
    data:
      status === 'ACTIVE'
        ? { status: done ? 'COMPLETED' : 'ACTIVE', nextRunAt: done ? null : new Date(), lastError: null, lockedUntil: null }
        : { status, nextRunAt: null },
  });
  if (status === 'REPLIED') {
    await prisma.activity.create({
      data: {
        workspaceId: me.workspaceId,
        authorId: me.id,
        type: 'EMAIL',
        subject: `Replied to campaign "${campaign.name}"`.slice(0, 200),
        contactId: enrollment.contactId,
        completedAt: new Date(),
      },
    });
    void leadEvent('REPLIED', me.workspaceId, enrollment.contactId);
  }
  res.json(updated);
});

router.delete('/:id/enrollments/:enrollmentId', async (req, res) => {
  const me = currentUser(req);
  const { id, enrollmentId } = parse(z.object({ id: z.string().max(50), enrollmentId: z.string().max(50) }), req.params);
  const campaign = await load(me, id);
  assertCanEdit(me, campaign.ownerId, 'campaign');
  await prisma.campaignEnrollment.deleteMany({ where: { id: enrollmentId, campaignId: id } });
  res.status(204).end();
});

router.post('/:id/start', async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const campaign = await load(me, id);
  assertCanEdit(me, campaign.ownerId, 'campaign');
  assertMailbox(me, campaign.sender);
  if (campaign.status === 'COMPLETED') throw new AppError(422, 'This campaign has finished', 'CAMPAIGN_DONE');
  if (!campaign.steps.length) throw new AppError(422, 'Add at least one step', 'VALIDATION_ERROR');
  if (campaign.steps.some((s) => s.channel === 'EMAIL')) {
    if (!campaign.sender) throw new AppError(422, 'Choose a sending account for the email steps', 'VALIDATION_ERROR');
    if (!campaign.sender.active) throw new AppError(422, 'The sending account is turned off', 'VALIDATION_ERROR');
  }
  if (campaign.steps.some((s) => s.aiPersonalize) && !aiCredentialsPresent()) throw aiNotConfigured();
  const unfilled = campaign.steps.find((s) => PLACEHOLDER.test(s.body) || PLACEHOLDER.test(s.subject ?? ''));
  if (unfilled) {
    const what = (PLACEHOLDER.exec(unfilled.body) ?? PLACEHOLDER.exec(unfilled.subject ?? ''))![0];
    throw new AppError(422, `Step ${unfilled.position + 1} still has ${what} to fill in`, 'VALIDATION_ERROR');
  }
  const count = await prisma.campaignEnrollment.count({ where: { campaignId: id } });
  // A campaign that an automation adds people to can start empty and wait for them.
  if (!count && !(await campaignsFedByRules(me.workspaceId)).has(id)) throw new AppError(422, 'Add contacts before starting', 'VALIDATION_ERROR');

  const first = campaign.steps[0]!;
  await prisma.$transaction([
    // Contacts that haven't started yet run their first step after its wait; paused ones carry on now.
    prisma.campaignEnrollment.updateMany({
      where: { campaignId: id, status: 'ACTIVE', stepIndex: 0, nextRunAt: null },
      data: { nextRunAt: firstRunAt(campaign, first.delayDays) },
    }),
    prisma.campaignEnrollment.updateMany({
      where: { campaignId: id, status: 'ACTIVE', nextRunAt: null },
      data: { nextRunAt: new Date() },
    }),
    prisma.campaign.update({ where: { id }, data: { status: 'ACTIVE', startedAt: campaign.startedAt ?? new Date() } }),
  ]);
  res.json(await load(me, id));
});

router.post('/:id/pause', async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const campaign = await load(me, id);
  assertCanEdit(me, campaign.ownerId, 'campaign');
  if (campaign.status !== 'ACTIVE') throw new AppError(422, 'The campaign is not running', 'VALIDATION_ERROR');
  await prisma.campaign.update({ where: { id }, data: { status: 'PAUSED' } });
  res.json(await load(me, id));
});

/** What a step will look like for one contact (with AI when the step uses it). */
router.post('/:id/preview', async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const body = parse(
    z.object({ contactId: z.string().max(50), stepIndex: z.coerce.number().int().min(0), step: stepBody.optional() }),
    req.body,
  );
  const campaign = await load(me, id);
  const step = body.step ?? campaign.steps[body.stepIndex];
  if (!step) throw notFound('Step');
  const contact = await prisma.contact.findFirst({ where: { id: body.contactId, ...ownRecords(me) }, include: { company: true } });
  if (!contact) throw notFound('Contact');
  const senderName = campaign.sender?.fromName ?? campaign.owner?.name ?? me.name;
  const merged = { subject: mergeFields(step.subject ?? '', contact, senderName), body: mergeFields(step.body, contact, senderName) };
  if (!step.aiPersonalize) return void res.json({ ...merged, ai: false });
  if (!aiCredentialsPresent()) throw aiNotConfigured();
  const written = await writeMessage({
    workspaceId: me.workspaceId,
    contactId: contact.id,
    channel: step.channel,
    linkedinKind: step.linkedinKind,
    baseSubject: merged.subject || null,
    baseText: merged.body,
    brief: campaign.aiBrief,
    senderName,
  });
  res.json({ subject: written.subject || merged.subject, body: written.body, ai: true });
});

export default router;
