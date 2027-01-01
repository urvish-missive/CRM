import { LifecycleStage, LinkedInKind, type AutomationTrigger, type Prisma } from '@prisma/client';
import { z } from 'zod';
import { logger } from '../lib/logger.js';
import { moveFollowUps } from '../lib/access.js';
import { prisma } from '../lib/prisma.js';
import { CONNECT_NOTE_LIMIT, aiCredentialsPresent } from './ai-writer.js';
import { CLOSED_STAGES, scoreLeads } from './lead-score.js';
import { mergeFields } from './render.js';
import { firstRunAt } from './schedule.js';

/**
 * Automation rules: "when this happens to a lead, do that".
 *  1. Something happens (a form, a reply, a click...) and the code calls `leadEvent`, which writes one
 *     pending run per matching rule. Nothing is lost if the server stops in between.
 *  2. The outreach worker carries out pending runs, and looks for leads that have gone quiet.
 * Changes made by a rule never set off other rules, so rules can't chase each other in circles.
 */
const DAY = 24 * 60 * 60 * 1000;
const BATCH = 50;
/** So switching on a "gone quiet" rule over an old list doesn't flood the team. */
export const QUIET_PER_DAY = 25;
const MAX_LINKEDIN = 5000;

export const conditionsSchema = z.object({
  /** Only for leads in these stages (for "stage changes": the stage they move to). Empty = any. */
  stages: z.array(z.nativeEnum(LifecycleStage)).max(15).default([]),
  /** Only when the lead's source contains this text. */
  source: z.string().trim().max(100).default(''),
  /** For NO_ACTIVITY: how many days without contact. */
  days: z.coerce.number().int().min(1).max(365).default(14),
});

export const actionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('SET_STAGE'), stage: z.nativeEnum(LifecycleStage) }),
  z.object({
    type: z.literal('FOLLOW_UP'),
    subject: z.string().trim().min(1, 'Write what the follow-up is').max(200),
    days: z.coerce.number().int().min(0).max(90).default(0),
  }),
  z.object({ type: z.literal('ADD_TO_CAMPAIGN'), campaignId: z.string().min(1, 'Choose a campaign').max(50) }),
  z.object({
    type: z.literal('QUEUE_LINKEDIN'),
    kind: z.nativeEnum(LinkedInKind),
    useAi: z.boolean().default(false),
    /** The message, or with AI on: what the message is for. */
    text: z.string().trim().min(1, 'Write the LinkedIn message').max(3000),
  }),
  z.object({ type: z.literal('ASSIGN_OWNER'), ownerId: z.string().min(1, 'Choose a teammate').max(50) }),
  z.object({ type: z.literal('STOP_OUTREACH') }),
]);
export type AutomationAction = z.infer<typeof actionSchema>;
export const actionsSchema = z.array(actionSchema).min(1, 'Add at least one action').max(5);

const readConditions = (v: unknown) => conditionsSchema.parse(v ?? {});
const readActions = (v: unknown) => {
  const r = z.array(actionSchema).safeParse(v);
  return r.success ? r.data : [];
};

/** An admin's rule acts on every lead, a manager's only on their own. */
const withAuthor = { createdBy: { select: { id: true, role: true } } } satisfies Prisma.AutomationInclude;
const onlyOwner = (rule: Prisma.AutomationGetPayload<{ include: typeof withAuthor }>) =>
  rule.createdBy && rule.createdBy.role !== 'ADMIN' ? rule.createdBy.id : null;

/** These can happen again to the same lead; every other trigger runs a rule once per lead. */
const REPEATS: AutomationTrigger[] = ['FORM_SUBMITTED', 'REPLIED', 'STAGE_CHANGED', 'NO_ACTIVITY'];

/** Record that something happened to leads. Never throws: a rule must not break saving a contact or a tracking link. */
export async function leadEvent(trigger: AutomationTrigger, workspaceId: string, contactIds: string | string[]) {
  try {
    const ids = [contactIds].flat();
    if (!ids.length) return;
    const rules = await prisma.automation.findMany({ where: { workspaceId, enabled: true, trigger }, include: withAuthor });
    if (!rules.length) return;
    const contacts = await prisma.contact.findMany({ where: { workspaceId, id: { in: ids } }, select: { id: true, ownerId: true, lifecycle: true, source: true } });
    for (const rule of rules) {
      const cond = readConditions(rule.conditions);
      const owner = onlyOwner(rule);
      let hits = contacts.filter(
        (c) =>
          (!owner || c.ownerId === owner) &&
          (!cond.stages.length || cond.stages.includes(c.lifecycle)) &&
          (!cond.source || (c.source ?? '').toLowerCase().includes(cond.source.toLowerCase())),
      );
      if (!REPEATS.includes(trigger) && hits.length) {
        const before = await prisma.automationRun.findMany({
          where: { automationId: rule.id, contactId: { in: hits.map((c) => c.id) } },
          select: { contactId: true },
        });
        const seen = new Set(before.map((r) => r.contactId));
        hits = hits.filter((c) => !seen.has(c.id));
      }
      if (hits.length) await prisma.automationRun.createMany({ data: hits.map((c) => ({ automationId: rule.id, contactId: c.id })) });
    }
  } catch (err) {
    logger.error({ err, trigger }, 'Could not record a lead event for automations');
  }
}

/** Campaigns that running rules add people to: they stay open while they wait for the next lead. */
export async function campaignsFedByRules(workspaceId?: string) {
  const rules = await prisma.automation.findMany({ where: { enabled: true, ...(workspaceId && { workspaceId }) }, select: { actions: true } });
  return new Set(rules.flatMap((r) => readActions(r.actions).flatMap((a) => (a.type === 'ADD_TO_CAMPAIGN' ? [a.campaignId] : []))));
}

/** How far along a stage is. Rules only move leads forward; paused and silent leads can be picked up again. */
const RANK: Partial<Record<LifecycleStage, number>> = {
  NEW_LEAD: 0,
  NOT_CONTACTED: 1,
  CONTACTED: 2,
  FOLLOW_UP_PENDING: 3,
  NO_RESPONSE: 3.5,
  ON_HOLD: 3.5,
  RESPONDED: 4,
  INTERESTED: 5,
  MEETING_SCHEDULED: 6,
  PROPOSAL_SENT: 7,
  NEGOTIATION: 8,
};
export function canMoveStage(from: LifecycleStage, to: LifecycleStage) {
  if (from === to || CLOSED_STAGES.includes(from)) return false;
  if (CLOSED_STAGES.includes(to) || to === 'ON_HOLD') return true;
  return RANK[to]! > RANK[from]!;
}

type Lead = Prisma.ContactGetPayload<{ include: { company: true } }>;
type Rule = Prisma.AutomationGetPayload<object>;
/** ok: done. Otherwise skipped, with the reason in `text`. */
interface Outcome {
  ok: boolean;
  text: string;
}
const did = (text: string): Outcome => ({ ok: true, text });
const skip = (text: string): Outcome => ({ ok: false, text });

async function act(a: AutomationAction, rule: Rule, lead: Lead): Promise<Outcome> {
  const ws = rule.workspaceId;
  switch (a.type) {
    case 'SET_STAGE': {
      if (!canMoveStage(lead.lifecycle, a.stage)) return skip('Stage left as it is (the lead is already further along or closed)');
      await prisma.contact.update({ where: { id: lead.id }, data: { lifecycle: a.stage } });
      lead.lifecycle = a.stage;
      return did('Stage changed');
    }
    case 'FOLLOW_UP': {
      const open = await prisma.activity.findFirst({ where: { contactId: lead.id, type: 'TASK', completedAt: null, subject: a.subject }, select: { id: true } });
      if (open) return skip('The same follow-up is already open');
      await prisma.activity.create({
        data: {
          workspaceId: ws,
          type: 'TASK',
          subject: a.subject,
          contactId: lead.id,
          assigneeId: lead.ownerId ?? rule.createdById,
          dueAt: new Date(Date.now() + a.days * DAY),
        },
      });
      return did('Follow-up added');
    }
    case 'ADD_TO_CAMPAIGN': {
      if (lead.doNotContact) return skip('Marked "do not contact"');
      const campaign = await prisma.campaign.findFirst({ where: { id: a.campaignId, workspaceId: ws }, include: { steps: { orderBy: { position: 'asc' }, take: 1 } } });
      if (!campaign) throw new Error('The campaign no longer exists');
      if (campaign.status === 'COMPLETED') throw new Error(`Campaign "${campaign.name}" has finished`);
      const added = await prisma.campaignEnrollment.createMany({
        data: [{ campaignId: campaign.id, contactId: lead.id, nextRunAt: campaign.status === 'ACTIVE' ? firstRunAt(campaign, campaign.steps[0]?.delayDays ?? 0) : null }],
        skipDuplicates: true,
      });
      return added.count ? did(`Added to "${campaign.name}"`) : skip(`Already in "${campaign.name}"`);
    }
    case 'QUEUE_LINKEDIN': {
      if (lead.doNotContact) return skip('Marked "do not contact"');
      if (!lead.linkedinUrl) return skip('No LinkedIn profile');
      if (a.kind === 'CONNECT' && lead.linkedinStatus !== 'NONE') return skip('A connection request was already sent');
      const waiting = await prisma.linkedInOutreach.findFirst({ where: { contactId: lead.id, kind: a.kind, status: { in: ['READY', 'DRAFTING'] } }, select: { id: true } });
      if (waiting) return skip('A LinkedIn message is already waiting');
      if (a.useAi && !aiCredentialsPresent()) throw new Error('AI is not set up (ANTHROPIC_API_KEY is missing)');
      const assigneeId = lead.ownerId ?? rule.createdById;
      const sender = assigneeId ? await prisma.user.findUnique({ where: { id: assigneeId }, select: { name: true } }) : null;
      const message = a.useAi ? '' : mergeFields(a.text, lead, sender?.name ?? '').slice(0, MAX_LINKEDIN);
      await prisma.linkedInOutreach.create({
        data: {
          workspaceId: ws,
          contactId: lead.id,
          assigneeId,
          kind: a.kind,
          status: a.useAi ? 'DRAFTING' : 'READY',
          message,
          aiPrompt: a.useAi ? a.text : null,
          error: a.kind === 'CONNECT' && message.length > CONNECT_NOTE_LIMIT ? `Over ${CONNECT_NOTE_LIMIT} characters: shorten it before sending` : null,
        },
      });
      return did('LinkedIn message put in the queue');
    }
    case 'ASSIGN_OWNER': {
      if (lead.ownerId === a.ownerId) return skip('Already the owner');
      const user = await prisma.user.findFirst({ where: { id: a.ownerId, workspaceId: ws, active: true }, select: { name: true } });
      if (!user) throw new Error('That teammate is no longer active');
      await prisma.contact.update({ where: { id: lead.id }, data: { ownerId: a.ownerId } });
      await moveFollowUps([lead.id], lead.ownerId, a.ownerId);
      lead.ownerId = a.ownerId;
      return did(`Assigned to ${user.name}`);
    }
    case 'STOP_OUTREACH': {
      const [campaigns, queue] = await prisma.$transaction([
        prisma.campaignEnrollment.updateMany({ where: { contactId: lead.id, status: 'ACTIVE' }, data: { status: 'STOPPED', nextRunAt: null } }),
        prisma.linkedInOutreach.updateMany({ where: { contactId: lead.id, status: { in: ['READY', 'DRAFTING'] } }, data: { status: 'SKIPPED' } }),
      ]);
      return campaigns.count + queue.count ? did(`Stopped ${campaigns.count} campaign(s) and ${queue.count} LinkedIn message(s)`) : skip('Nothing was running');
    }
  }
}

/** Carry out pending runs, oldest first. Actions run once and are not retried, so nothing is ever sent or added twice. */
export async function runAutomations() {
  await prisma.automationRun.updateMany({
    where: { status: 'RUNNING', updatedAt: { lt: new Date(Date.now() - 10 * 60 * 1000) } },
    data: { status: 'FAILED', result: 'Interrupted: the server stopped while this was running', finishedAt: new Date() },
  });
  const pending = await prisma.automationRun.findMany({ where: { status: 'PENDING' }, orderBy: { createdAt: 'asc' }, take: BATCH, select: { id: true } });
  for (const { id } of pending) {
    const claimed = await prisma.automationRun.updateMany({ where: { id, status: 'PENDING' }, data: { status: 'RUNNING' } });
    if (!claimed.count) continue;
    const run = await prisma.automationRun.findUnique({ where: { id }, include: { automation: { include: withAuthor }, contact: { include: { company: true } } } });
    if (!run) continue;
    const finish = (status: 'DONE' | 'SKIPPED' | 'FAILED', result: string) =>
      prisma.automationRun.update({ where: { id }, data: { status, result: result.slice(0, 1000), finishedAt: new Date() } });
    if (!run.automation.enabled) {
      await finish('SKIPPED', 'The rule was turned off');
      continue;
    }
    const owner = onlyOwner(run.automation);
    if (owner && run.contact.ownerId !== owner) {
      await finish('SKIPPED', 'The lead now belongs to someone else');
      continue;
    }
    const results: string[] = [];
    let done = false;
    let failed = false;
    for (const action of readActions(run.automation.actions)) {
      try {
        const r = await act(action, run.automation, run.contact);
        done ||= r.ok;
        results.push(r.text);
      } catch (err) {
        failed = true;
        results.push(`Failed: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
    await finish(failed ? 'FAILED' : done ? 'DONE' : 'SKIPPED', results.join('. ') || 'The rule has no actions');
  }
}

let lastSweep = 0;
/** Look for quiet leads again on the next tick (after a rule is added or changed). */
export const sweepSoon = () => {
  lastSweep = 0;
};

/** Leads nobody has been in touch with for a while. Checked once an hour. */
export async function findQuietLeads(now = new Date()) {
  if (now.getTime() - lastSweep < 60 * 60 * 1000) return;
  lastSweep = now.getTime();
  const rules = await prisma.automation.findMany({ where: { enabled: true, trigger: 'NO_ACTIVITY' }, include: withAuthor });
  for (const rule of rules) {
    const cond = readConditions(rule.conditions);
    const today = await prisma.automationRun.count({ where: { automationId: rule.id, createdAt: { gte: new Date(now.getTime() - DAY) } } });
    const room = QUIET_PER_DAY - today;
    if (room <= 0) continue;
    const owner = onlyOwner(rule);
    const leads = await prisma.contact.findMany({
      where: {
        workspaceId: rule.workspaceId,
        doNotContact: false,
        ...(owner && { ownerId: owner }),
        createdAt: { lt: new Date(now.getTime() - cond.days * DAY) },
        lifecycle: cond.stages.length ? { in: cond.stages } : { notIn: CLOSED_STAGES },
        ...(cond.source && { source: { contains: cond.source } }),
      },
      orderBy: { createdAt: 'asc' },
      take: 5000,
    });
    const [scores, runs] = await Promise.all([
      scoreLeads(rule.workspaceId, leads, now),
      prisma.automationRun.groupBy({ by: ['contactId'], where: { automationId: rule.id }, _max: { createdAt: true } }),
    ]);
    const lastRun = new Map(runs.map((r) => [r.contactId, r._max.createdAt]));
    const quiet = leads.filter((c) => {
      const touched = scores.get(c.id)?.lastTouchAt ?? c.createdAt;
      const ran = lastRun.get(c.id);
      // Again only after someone has been in touch since the last time.
      return now.getTime() - touched.getTime() > cond.days * DAY && (!ran || ran < touched);
    });
    if (quiet.length) await prisma.automationRun.createMany({ data: quiet.slice(0, room).map((c) => ({ automationId: rule.id, contactId: c.id })) });
  }
}
