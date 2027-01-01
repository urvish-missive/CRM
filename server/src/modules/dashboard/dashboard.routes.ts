import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { parse } from '../../lib/validate.js';
import { currentUser } from '../../middleware/auth.js';

/**
 * The dashboard: clients and outreach. How many clients and where they are, what went out by email and
 * LinkedIn, how people responded, and what needs following up.
 */
const router = Router();

const query = z
  .object({
    ownerId: z.string().max(50).optional(),
    period: z.enum(['week', 'month', 'quarter', 'year', 'custom']).default('month'),
    /** First and last day (yyyy-mm-dd, both included) of a custom period. */
    from: z.string().date().optional(),
    to: z.string().date().optional(),
    /** The caller's timezone offset in minutes (from Date#getTimezoneOffset), so periods line up with theirs. */
    tz: z.coerce.number().int().min(-840).max(840).default(0),
  })
  .refine((q) => q.period !== 'custom' || (q.from && q.to && q.from <= q.to), 'Choose a start date and an end date after it');

const DAY = 24 * 60 * 60 * 1000;
const WEEKS = 8;

/** Start of the month `offset` months from the one containing `d`, in the caller's timezone (returned as UTC). */
function monthStart(d: Date, offset: number, tz: number) {
  const local = new Date(d.getTime() - tz * 60 * 1000);
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + offset, 1) + tz * 60 * 1000);
}

/** Monday 00:00 of the week containing `d`, in the caller's timezone. */
function weekStart(d: Date, tz: number) {
  const local = new Date(d.getTime() - tz * 60 * 1000);
  const day = (local.getUTCDay() + 6) % 7;
  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate() - day) + tz * 60 * 1000);
}

/** The period to report on, from `start` up to but not including `end`. */
function periodRange(q: z.infer<typeof query>, now: Date) {
  if (q.period === 'custom') {
    const midnight = (day: string) => new Date(Date.parse(day) + q.tz * 60 * 1000);
    return { start: midnight(q.from!), end: new Date(midnight(q.to!).getTime() + DAY) };
  }
  if (q.period === 'week') {
    const start = weekStart(now, q.tz);
    return { start, end: new Date(start.getTime() + 7 * DAY) };
  }
  const month = new Date(now.getTime() - q.tz * 60 * 1000).getUTCMonth();
  const start = monthStart(now, { month: 0, quarter: -(month % 3), year: -month }[q.period], q.tz);
  return { start, end: monthStart(start, { month: 1, quarter: 3, year: 12 }[q.period], q.tz) };
}

router.get('/', async (req, res) => {
  const me = currentUser(req);
  const q = parse(query, req.query);
  // Everyone but an admin sees their own numbers, whatever was asked for.
  if (me.role !== 'ADMIN') q.ownerId = me.id;
  const ws = me.workspaceId;
  const now = new Date();

  const local = new Date(now.getTime() - q.tz * 60 * 1000);
  const { start, end } = periodRange(q, now);
  const inPeriod = { gte: start, lt: end };

  const contactWhere = { workspaceId: ws, ...(q.ownerId && { ownerId: q.ownerId === 'none' ? null : q.ownerId }) };
  // Outreach counts follow the contact's owner, so a rep sees what went to their clients.
  const contactOf = q.ownerId ? { contact: { ownerId: q.ownerId === 'none' ? null : q.ownerId } } : {};

  const todayStart = new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth(), local.getUTCDate()) + q.tz * 60 * 1000);
  const chartStart = new Date(weekStart(now, q.tz).getTime() - (WEEKS - 1) * 7 * DAY);

  const [
    totalContacts,
    newContacts,
    byLifecycle,
    byLinkedIn,
    doNotContact,
    bySource,
    emailsSent,
    emailsOpened,
    emailsClicked,
    emailsFailed,
    campaignReplies,
    notedReplies,
    unsubscribed,
    liReady,
    liSentConnect,
    liSentMessage,
    activeCampaigns,
    followOverdue,
    followToday,
    emailTimes,
    liTimes,
    users,
    ownedCounts,
    emailsByOwner,
    liByAssignee,
    activitiesByAuthor,
  ] = await Promise.all([
    prisma.contact.count({ where: contactWhere }),
    prisma.contact.count({ where: { ...contactWhere, createdAt: inPeriod } }),
    prisma.contact.groupBy({ by: ['lifecycle'], where: contactWhere, _count: { _all: true } }),
    prisma.contact.groupBy({ by: ['linkedinStatus'], where: { ...contactWhere, linkedinUrl: { not: null } }, _count: { _all: true } }),
    prisma.contact.count({ where: { ...contactWhere, doNotContact: true } }),
    prisma.contact.groupBy({
      by: ['source'],
      where: { ...contactWhere, source: { not: null } },
      _count: { _all: true },
      orderBy: { _count: { source: 'desc' } },
      take: 6,
    }),
    prisma.emailMessage.count({ where: { workspaceId: ws, status: 'SENT', sentAt: inPeriod, ...contactOf } }),
    prisma.emailMessage.count({ where: { workspaceId: ws, status: 'SENT', sentAt: inPeriod, openedAt: { not: null }, ...contactOf } }),
    prisma.emailMessage.count({ where: { workspaceId: ws, status: 'SENT', sentAt: inPeriod, clickedAt: { not: null }, ...contactOf } }),
    prisma.emailMessage.count({ where: { workspaceId: ws, status: 'FAILED', sentAt: inPeriod, ...contactOf } }),
    prisma.campaignEnrollment.findMany({ where: { campaign: { workspaceId: ws }, status: 'REPLIED', updatedAt: inPeriod, ...contactOf }, select: { contactId: true } }),
    // Written by the "They replied" buttons (leads.routes.ts)
    prisma.activity.findMany({
      where: { workspaceId: ws, subject: { in: ['Replied by email', 'Replied on LinkedIn'] }, contactId: { not: null }, createdAt: inPeriod, ...contactOf },
      select: { contactId: true },
    }),
    prisma.contact.count({ where: { ...contactWhere, unsubscribedAt: inPeriod } }),
    prisma.linkedInOutreach.count({ where: { workspaceId: ws, status: 'READY', ...contactOf } }),
    prisma.linkedInOutreach.count({ where: { workspaceId: ws, status: 'SENT', kind: 'CONNECT', sentAt: inPeriod, ...contactOf } }),
    prisma.linkedInOutreach.count({ where: { workspaceId: ws, status: 'SENT', kind: 'MESSAGE', sentAt: inPeriod, ...contactOf } }),
    prisma.campaign.findMany({
      where: { workspaceId: ws, status: 'ACTIVE', ...(q.ownerId && { ownerId: q.ownerId }) },
      select: { id: true, name: true, _count: { select: { enrollments: true } } },
      orderBy: { startedAt: 'desc' },
      take: 6,
    }),
    prisma.activity.count({ where: { workspaceId: ws, type: 'TASK', completedAt: null, dueAt: { lt: todayStart }, ...(q.ownerId && { assigneeId: q.ownerId }) } }),
    prisma.activity.count({
      where: { workspaceId: ws, type: 'TASK', completedAt: null, dueAt: { gte: todayStart, lt: new Date(todayStart.getTime() + DAY) }, ...(q.ownerId && { assigneeId: q.ownerId }) },
    }),
    prisma.emailMessage.findMany({ where: { workspaceId: ws, status: 'SENT', sentAt: { gte: chartStart }, ...contactOf }, select: { sentAt: true } }),
    prisma.linkedInOutreach.findMany({ where: { workspaceId: ws, status: 'SENT', sentAt: { gte: chartStart }, ...contactOf }, select: { sentAt: true } }),
    prisma.user.findMany({ where: { workspaceId: ws }, select: { id: true, name: true, active: true }, orderBy: { name: 'asc' } }),
    prisma.contact.groupBy({ by: ['ownerId'], where: { workspaceId: ws }, _count: { _all: true } }),
    prisma.emailMessage.findMany({ where: { workspaceId: ws, status: 'SENT', sentAt: inPeriod }, select: { contact: { select: { ownerId: true } }, campaign: { select: { ownerId: true } } } }),
    prisma.linkedInOutreach.groupBy({ by: ['assigneeId'], where: { workspaceId: ws, status: 'SENT', sentAt: inPeriod }, _count: { _all: true } }),
    prisma.activity.groupBy({ by: ['authorId'], where: { workspaceId: ws, createdAt: inPeriod }, _count: { _all: true } }),
  ]);

  // People, not messages: someone who replied twice counts once
  const replied = new Set([...campaignReplies, ...notedReplies].map((r) => r.contactId)).size;

  // Campaign results for the running campaigns
  const campaignIds = activeCampaigns.map((c) => c.id);
  const [campSent, campReplied] = await Promise.all([
    prisma.emailMessage.groupBy({ by: ['campaignId'], where: { campaignId: { in: campaignIds }, status: 'SENT' }, _count: { _all: true } }),
    prisma.campaignEnrollment.groupBy({ by: ['campaignId'], where: { campaignId: { in: campaignIds }, status: 'REPLIED' }, _count: { _all: true } }),
  ]);
  const sentBy = new Map(campSent.map((r) => [r.campaignId, r._count._all]));
  const repliedBy = new Map(campReplied.map((r) => [r.campaignId, r._count._all]));

  // Outreach per week
  const weeks = Array.from({ length: WEEKS }, (_, i) => {
    const s = new Date(chartStart.getTime() + i * 7 * DAY);
    return { week: s.toISOString(), email: 0, linkedin: 0 };
  });
  const bucket = (d: Date | null) => (d ? Math.floor((d.getTime() - chartStart.getTime()) / (7 * DAY)) : -1);
  for (const e of emailTimes) {
    const i = bucket(e.sentAt);
    if (weeks[i]) weeks[i].email++;
  }
  for (const l of liTimes) {
    const i = bucket(l.sentAt);
    if (weeks[i]) weeks[i].linkedin++;
  }

  // Team activity in the period
  const owned = new Map(ownedCounts.map((r) => [r.ownerId, r._count._all]));
  const emailCount = new Map<string, number>();
  for (const e of emailsByOwner) {
    const who = e.campaign?.ownerId ?? e.contact?.ownerId;
    if (who) emailCount.set(who, (emailCount.get(who) ?? 0) + 1);
  }
  const liCount = new Map(liByAssignee.map((r) => [r.assigneeId, r._count._all]));
  const actCount = new Map(activitiesByAuthor.map((r) => [r.authorId, r._count._all]));
  const team = users
    .filter((u) => !q.ownerId || u.id === q.ownerId)
    .map((u) => ({
      userId: u.id,
      name: u.name,
      active: u.active,
      contacts: owned.get(u.id) ?? 0,
      emails: emailCount.get(u.id) ?? 0,
      linkedin: liCount.get(u.id) ?? 0,
      activities: actCount.get(u.id) ?? 0,
    }))
    .filter((r) => r.active || r.contacts || r.emails || r.linkedin)
    .sort((a, b) => b.emails + b.linkedin - (a.emails + a.linkedin) || b.contacts - a.contacts);

  const li = Object.fromEntries(byLinkedIn.map((r) => [r.linkedinStatus, r._count._all]));

  res.json({
    period: { name: q.period, start, end },
    clients: {
      total: totalContacts,
      new: newContacts,
      doNotContact,
      byLifecycle: byLifecycle.map((r) => ({ stage: r.lifecycle, count: r._count._all })),
      bySource: bySource.map((r) => ({ source: r.source ?? '', count: r._count._all })),
    },
    email: { sent: emailsSent, opened: emailsOpened, clicked: emailsClicked, failed: emailsFailed, replied, unsubscribed },
    linkedin: {
      ready: liReady,
      connectSent: liSentConnect,
      messagesSent: liSentMessage,
      notContacted: li.NONE ?? 0,
      requested: li.REQUESTED ?? 0,
      connected: li.CONNECTED ?? 0,
    },
    followUps: { overdue: followOverdue, today: followToday },
    campaigns: activeCampaigns.map((c) => ({
      id: c.id,
      name: c.name,
      contacts: c._count.enrollments,
      sent: sentBy.get(c.id) ?? 0,
      replied: repliedBy.get(c.id) ?? 0,
    })),
    weeks,
    team,
  });
});

export default router;
