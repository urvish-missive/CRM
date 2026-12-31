import type { LifecycleStage, Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';

/**
 * Lead score, 0-100: how complete and suitable the lead is (up to 35) plus how much they have engaged.
 * Worked out when needed from what is already recorded, so it is always up to date.
 */
export const HOT = 60;
export const WARM = 30;
const DAY = 24 * 60 * 60 * 1000;

export const CLOSED_STAGES: LifecycleStage[] = ['CONVERTED_WON', 'NOT_INTERESTED', 'LOST_NOT_CONVERTED', 'DISQUALIFIED'];
/** Stages that only happen after the lead has answered, however the reply was recorded. */
const ANSWERED: LifecycleStage[] = ['RESPONDED', 'INTERESTED', 'MEETING_SCHEDULED', 'PROPOSAL_SENT', 'NEGOTIATION', 'CONVERTED_WON'];
const SENIOR =
  /\b(founder|co-?founder|owner|partner|president|chief|c[efotmr]o|cpo|cio|vp|vice president|director|head|managing|principal)\b/i;

export interface LeadScore {
  value: number;
  level: 'hot' | 'warm' | 'cold';
  /** What the score is made of, biggest first. */
  reasons: { label: string; points: number }[];
  /** Last email, LinkedIn message, call, meeting or finished follow-up. Notes don't count: imports and website forms write those. */
  lastTouchAt: Date | null;
}

type Scorable = Pick<
  Prisma.ContactGetPayload<object>,
  'id' | 'email' | 'phone' | 'jobTitle' | 'companyId' | 'linkedinUrl' | 'linkedinStatus' | 'lifecycle' | 'unsubscribedAt'
>;

const latest = (...dates: (Date | null | undefined)[]) =>
  dates.reduce<Date | null>((a, d) => (d && (!a || d > a) ? d : a), null);

export async function scoreLeads(workspaceId: string, contacts: Scorable[], now = new Date()): Promise<Map<string, LeadScore>> {
  const out = new Map<string, LeadScore>();
  if (!contacts.length) return out;
  // For a page of contacts look up just those; for the whole workspace a long id list would only slow it down.
  const only = contacts.length <= 200 ? { contactId: { in: contacts.map((c) => c.id) } } : {};
  const [emails, linkedin, replied, activities, replyNotes, forms] = await Promise.all([
    prisma.emailMessage.groupBy({
      by: ['contactId'],
      where: { workspaceId, status: 'SENT', ...only },
      _sum: { openCount: true, clickCount: true },
      _max: { sentAt: true, openedAt: true, clickedAt: true },
    }),
    prisma.linkedInOutreach.groupBy({ by: ['contactId'], where: { workspaceId, status: 'SENT', ...only }, _max: { sentAt: true } }),
    prisma.campaignEnrollment.groupBy({ by: ['contactId'], where: { status: 'REPLIED', campaign: { workspaceId }, ...only }, _max: { updatedAt: true } }),
    prisma.activity.groupBy({ by: ['contactId'], where: { workspaceId, type: { not: 'NOTE' }, completedAt: { not: null }, contactId: { not: null }, ...only }, _max: { completedAt: true } }),
    prisma.activity.groupBy({ by: ['contactId'], where: { workspaceId, subject: { startsWith: 'Replied' }, contactId: { not: null }, ...only }, _max: { completedAt: true } }),
    prisma.activity.groupBy({ by: ['contactId'], where: { workspaceId, type: 'NOTE', authorId: null, subject: { startsWith: 'Website form' }, contactId: { not: null }, ...only }, _max: { createdAt: true } }),
  ]);
  const emailBy = new Map(emails.map((r) => [r.contactId, r]));
  const liBy = new Map(linkedin.map((r) => [r.contactId, r._max.sentAt]));
  const repliedBy = new Map(replied.map((r) => [r.contactId, r._max.updatedAt]));
  const activityBy = new Map(activities.map((r) => [r.contactId, r._max.completedAt]));
  const replyNoteBy = new Map(replyNotes.map((r) => [r.contactId, r._max.completedAt]));
  const formBy = new Map(forms.map((r) => [r.contactId, r._max.createdAt]));

  for (const c of contacts) {
    const e = emailBy.get(c.id);
    const reasons: LeadScore['reasons'] = [];
    const add = (when: unknown, label: string, points: number) => {
      if (when) reasons.push({ label, points });
    };
    add(c.email, 'Has an email address', 10);
    add(c.jobTitle && SENIOR.test(c.jobTitle), 'Senior job title', 10);
    add(c.phone, 'Has a phone number', 5);
    add(c.linkedinUrl, 'Has a LinkedIn profile', 5);
    add(c.companyId, 'Company is known', 5);

    const opens = e?._sum.openCount ?? 0;
    add(repliedBy.has(c.id) || replyNoteBy.has(c.id) || ANSWERED.includes(c.lifecycle), 'Replied or in discussion', 30);
    add(formBy.has(c.id), 'Filled in a website form', 25);
    add(e?._sum.clickCount, 'Clicked a link in an email', 20);
    add(c.linkedinStatus === 'CONNECTED', 'Connected on LinkedIn', 15);
    add(opens, 'Opened an email', 10);
    add(opens >= 3, 'Opened emails 3 times or more', 5);

    // Interest fades: after 60 days without any sign from them, take some off.
    const sign = latest(e?._max.openedAt, e?._max.clickedAt, repliedBy.get(c.id), replyNoteBy.get(c.id), formBy.get(c.id));
    add(sign && now.getTime() - sign.getTime() > 60 * DAY, 'No sign of interest for 60 days', -15);
    add(c.unsubscribedAt, 'Unsubscribed from email', -30);

    const value = Math.max(0, Math.min(100, reasons.reduce((s, r) => s + r.points, 0)));
    out.set(c.id, {
      value,
      level: value >= HOT ? 'hot' : value >= WARM ? 'warm' : 'cold',
      reasons: reasons.sort((a, b) => b.points - a.points),
      lastTouchAt: latest(e?._max.sentAt, liBy.get(c.id), activityBy.get(c.id)),
    });
  }
  return out;
}
