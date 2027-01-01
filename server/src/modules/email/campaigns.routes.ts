import { Router } from 'express';
import { EnrollmentStatus, LifecycleStage, LinkedInKind, Prisma, StepChannel, LinkedInStatus } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { idParam, optionalId, optionalText, pageMeta, paginate, parse } from '../../lib/validate.js';
import { AppError, notFound } from '../../lib/errors.js';
import { assertCanEdit, canUseMailbox, forbidden, ownRecords, userSummary } from '../../lib/access.js';
import { currentUser, type AuthUser } from '../../middleware/auth.js';
import { isValidTimeZone } from '../../services/schedule.js';
import { campaignsFedByRules, leadEvent } from '../../services/automations.js';
import { checkStepAttachments, stepAttachmentsSchema } from '../../services/attachments.js';
import { canBeEmailed, inCampaign, joinAt, reopenFinished, schedulePeople, SEND_BY_HAND } from '../../services/campaign-people.js';
import { sendNow } from '../../services/outreach-worker.js';
import { CONNECT_NOTE_LIMIT } from '../../lib/linkedin.js';

/**
 * Campaigns: a first email (one step) and follow-ups, each with its own text and a wait in days, or sent by hand.
 * Contacts are enrolled, and the outreach worker runs each contact's next step when it is due. A reply ends it.
 * (Campaigns made earlier can also have LinkedIn steps.)
 */
const router = Router();

const stepBody = z
  .object({
    channel: z.nativeEnum(StepChannel).default('EMAIL'),
    linkedinKind: z.nativeEnum(LinkedInKind).nullish(),
    /** Days after the email before it, or SEND_BY_HAND. */
    delayDays: z.coerce.number().int().min(SEND_BY_HAND).max(90).default(0),
    subject: optionalText(255),
    body: z.string().trim().min(1, 'Write the message of every email').max(20000),
    attachments: stepAttachmentsSchema,
  })
  .superRefine((s, ctx) => {
    if (s.channel === 'EMAIL' && !s.subject) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['subject'], message: 'Every email needs a subject' });
    }
    if (s.channel === 'LINKEDIN' && s.linkedinKind === 'CONNECT' && s.body.length > CONNECT_NOTE_LIMIT) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['body'], message: `LinkedIn connection notes are limited to ${CONNECT_NOTE_LIMIT} characters` });
    }
  });

const campaignBody = z.object({
  name: z.string().trim().min(1).max(150),
  senderId: optionalId,
  steps: z
    .array(stepBody)
    .max(10)
    // The first email goes out with the campaign, never by hand
    .transform((steps) => steps.map((s, i) => (i === 0 && s.delayDays < 0 ? { ...s, delayDays: 0 } : s)))
    .optional(),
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
  /** noreply: still in the follow-ups or had them all. stopped: also unsubscribed and failed. */
  show: z.enum(['noreply', 'replied', 'stopped']).optional(),
  /** Only people whose next email is this step. */
  next: z.coerce.number().int().min(0).optional(),
});

const SHOW: Record<string, EnrollmentStatus[]> = {
  noreply: ['ACTIVE', 'COMPLETED'],
  replied: ['REPLIED'],
  stopped: ['STOPPED', 'UNSUBSCRIBED', 'FAILED'],
};

/** How many of the steps somebody already went through: those can't be taken out any more. */
const stepsReached = async (campaignId: string) =>
  (await prisma.campaignEnrollment.aggregate({ where: { campaignId }, _max: { stepIndex: true } }))._max.stepIndex ?? 0;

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
  const where: Prisma.CampaignEnrollmentWhereInput = {
    campaignId: id,
    ...(q.show && { status: { in: SHOW[q.show]! } }),
    ...(q.next !== undefined && { status: 'ACTIVE', stepIndex: q.next }),
  };
  const [total, enrollments, s, reached, next] = await Promise.all([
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
    stepsReached(id),
    prisma.campaignEnrollment.groupBy({ by: ['stepIndex'], where: { campaignId: id, status: 'ACTIVE' }, _count: true }),
  ]);
  res.json({
    ...campaign,
    stats: s.get(id),
    stepsReached: Math.min(reached, campaign.steps.length),
    /** Number of people whose next email is step 0, 1, 2... */
    waitingFor: campaign.steps.map((_, i) => next.find((n) => n.stepIndex === i)?._count ?? 0),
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
  if (steps && steps.length < Math.min(await stepsReached(id), existing.steps.length)) {
    throw new AppError(422, 'An email that was already sent cannot be taken out', 'STEP_SENT');
  }
  if (steps && existing.status === 'ACTIVE') assertReady({ steps: steps.map((s, position) => ({ ...s, position })) });
  // A changed wait counts again from the email before it
  const moved = (steps ?? []).flatMap((s, i) => (existing.steps[i] && existing.steps[i].delayDays !== s.delayDays ? [i] : []));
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
      if (moved.length) {
        await tx.campaignEnrollment.updateMany({ where: { campaignId: id, status: 'ACTIVE', stepIndex: { in: moved } }, data: { nextRunAt: null } });
      }
    }
  });
  if (steps) {
    const goingOn = await reopenFinished(id, steps.length);
    // A finished campaign waits for "Resume" before it emails anyone again
    if (goingOn && existing.status === 'COMPLETED') await prisma.campaign.update({ where: { id }, data: { status: 'PAUSED' } });
    await schedulePeople(id);
  }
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
      source: z.string().max(100).optional(),
      country: z.string().max(100).optional(),
      campaign: z.string().max(50).optional(),
      emailable: z.boolean().optional(),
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
  const { contactIds, filter } = parse(enrollBody, req.body);
  if (!contactIds?.length && !filter) throw new AppError(422, 'Choose contacts to add', 'VALIDATION_ERROR');

  const where: Prisma.ContactWhereInput = {
    AND: [ownRecords(me), ...(filter?.campaign ? [inCampaign(filter.campaign)] : []), ...(filter?.emailable ? [canBeEmailed] : [])],
    ...(filter?.source && { source: filter.source }),
    ...(filter?.country && { company: { country: filter.country } }),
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
        { phone: { contains: filter.search } },
        { jobTitle: { contains: filter.search } },
        { source: { contains: filter.search } },
        { company: { name: { contains: filter.search } } },
      ],
    }),
  };
  const found = await prisma.contact.findMany({ where, select: { id: true, doNotContact: true, email: true, unsubscribedAt: true }, take: 5000 });
  // People who said no are never added, and nobody gets a campaign's tag without an address to email.
  const willing = found.filter((c) => !c.doNotContact && !c.unsubscribedAt);
  const matched = campaign.steps.some((s) => s.channel === 'LINKEDIN') ? willing : willing.filter((c) => c.email);
  const result = await prisma.campaignEnrollment.createMany({
    data: matched.map((c) => ({
      campaignId: id,
      contactId: c.id,
      nextRunAt: joinAt(campaign),
    })),
    skipDuplicates: true,
  });
  // More people for a finished campaign: it waits for "Resume" before it emails them
  if (result.count && campaign.status === 'COMPLETED') await prisma.campaign.update({ where: { id }, data: { status: 'PAUSED' } });
  res.json({
    matched: found.length,
    doNotContact: found.length - willing.length,
    noEmail: willing.length - matched.length,
    added: result.count,
    alreadyIn: matched.length - result.count,
    notYours: contactIds?.length && !filter ? new Set(contactIds).size - found.length : 0,
  });
});

const peopleBody = z.object({
  action: z.enum(['replied', 'stop', 'resume', 'remove']),
  ids: z.array(z.string().max(50)).min(1).max(1000),
});

/** Mark people in a campaign as replied, stop them, let them go on, or take them out. */
router.post('/:id/people', async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const campaign = await load(me, id);
  assertCanEdit(me, campaign.ownerId, 'campaign');
  const { action, ids } = parse(peopleBody, req.body);
  const where = { campaignId: id, id: { in: ids } };
  let changed = 0;
  switch (action) {
    case 'replied': {
      const people = await prisma.campaignEnrollment.findMany({ where: { ...where, status: { not: 'REPLIED' } }, select: { id: true, contactId: true } });
      const r = await prisma.campaignEnrollment.updateMany({ where: { id: { in: people.map((p) => p.id) } }, data: { status: 'REPLIED', nextRunAt: null } });
      changed = r.count;
      await prisma.activity.createMany({
        data: people.map((p) => ({
          workspaceId: me.workspaceId,
          authorId: me.id,
          type: 'EMAIL' as const,
          subject: `Replied to campaign "${campaign.name}"`.slice(0, 200),
          contactId: p.contactId,
          completedAt: new Date(),
        })),
      });
      if (people.length) void leadEvent('REPLIED', me.workspaceId, people.map((p) => p.contactId));
      break;
    }
    case 'stop':
      changed = (await prisma.campaignEnrollment.updateMany({ where: { ...where, status: 'ACTIVE' }, data: { status: 'STOPPED', nextRunAt: null } })).count;
      break;
    case 'resume': {
      assertMailbox(me, campaign.sender);
      const back = { ...where, status: { in: ['REPLIED', 'STOPPED', 'FAILED'] as EnrollmentStatus[] } };
      const done = await prisma.campaignEnrollment.updateMany({
        where: { ...back, stepIndex: { gte: campaign.steps.length } },
        data: { status: 'COMPLETED', nextRunAt: null, lastError: null, lockedUntil: null },
      });
      const going = await prisma.campaignEnrollment.updateMany({ where: back, data: { status: 'ACTIVE', nextRunAt: null, lastError: null, lockedUntil: null } });
      changed = done.count + going.count;
      if (going.count && campaign.status === 'COMPLETED') await prisma.campaign.update({ where: { id }, data: { status: 'PAUSED' } });
      await schedulePeople(id);
      break;
    }
    case 'remove':
      changed = (await prisma.campaignEnrollment.deleteMany({ where })).count;
      break;
  }
  res.json({ changed });
});

/** Send the next email to the chosen people now. Each comes with the step shown on screen, so nobody gets two. */
router.post('/:id/send', async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const campaign = await load(me, id);
  assertCanEdit(me, campaign.ownerId, 'campaign');
  assertMailbox(me, campaign.sender);
  const { people } = parse(
    z.object({ people: z.array(z.object({ id: z.string().max(50), stepIndex: z.coerce.number().int().min(0) })).min(1).max(500) }),
    req.body,
  );
  if (campaign.status !== 'ACTIVE') {
    throw new AppError(422, campaign.status === 'DRAFT' ? 'Start the campaign first' : 'Resume the campaign first', 'CAMPAIGN_NOT_RUNNING');
  }
  if (!campaign.sender?.active) throw new AppError(422, 'The mailbox of this campaign is turned off or missing', 'VALIDATION_ERROR');
  res.json({ sending: await sendNow(id, people) });
});

/** Every email has a subject and nothing left to fill in. */
function assertReady(campaign: { steps: { channel: StepChannel; subject?: string | null; body: string; position: number }[] }) {
  const nameOf = (i: number) => (i === 0 ? 'The first email' : `Follow-up ${i}`);
  for (const s of campaign.steps) {
    if (s.channel === 'EMAIL' && !s.subject?.trim()) throw new AppError(422, `${nameOf(s.position)} has no subject`, 'VALIDATION_ERROR');
    const left = PLACEHOLDER.exec(s.subject ?? '') ?? PLACEHOLDER.exec(s.body);
    if (left) throw new AppError(422, `${nameOf(s.position)} still has ${left[0]} to fill in`, 'VALIDATION_ERROR');
  }
}

router.post('/:id/start', async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const campaign = await load(me, id);
  assertCanEdit(me, campaign.ownerId, 'campaign');
  assertMailbox(me, campaign.sender);
  if (campaign.status === 'COMPLETED') throw new AppError(422, 'This campaign has finished', 'CAMPAIGN_DONE');
  if (!campaign.steps.length) throw new AppError(422, 'Write the first email', 'VALIDATION_ERROR');
  if (campaign.steps.some((s) => s.channel === 'EMAIL')) {
    if (!campaign.sender) throw new AppError(422, 'Choose the mailbox to send from', 'VALIDATION_ERROR');
    if (!campaign.sender.active) throw new AppError(422, 'The mailbox is turned off', 'VALIDATION_ERROR');
  }
  assertReady(campaign);
  const count = await prisma.campaignEnrollment.count({ where: { campaignId: id } });
  // A campaign that an automation adds people to can start empty and wait for them.
  if (!count && !(await campaignsFedByRules(me.workspaceId)).has(id)) throw new AppError(422, 'Add people before starting', 'VALIDATION_ERROR');

  await prisma.campaign.update({ where: { id }, data: { status: 'ACTIVE', startedAt: campaign.startedAt ?? new Date() } });
  await schedulePeople(id);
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

export default router;
