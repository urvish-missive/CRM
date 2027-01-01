import type { Campaign, CampaignStep, Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { firstRunAt } from './schedule.js';

/** CampaignStep.delayDays of a follow-up that only goes out when someone presses "Send now". */
export const SEND_BY_HAND = -1;

const DAY = 24 * 60 * 60 * 1000;

/** When a follow-up is due, counted from the email before it. Null: it waits to be sent by hand. */
export function followUpAt(step: Pick<CampaignStep, 'delayDays'>, from: Date) {
  return step.delayDays < 0 ? null : new Date(from.getTime() + step.delayDays * DAY);
}

/** When someone who joins the campaign gets the first email. */
export const joinAt = (campaign: Campaign & { steps: Pick<CampaignStep, 'delayDays'>[] }) =>
  campaign.status === 'ACTIVE' ? firstRunAt(campaign, Math.max(0, campaign.steps[0]?.delayDays ?? 0)) : null;

/** After follow-ups were added to a campaign: everyone who had every email so far, and didn't reply, goes on. */
export async function reopenFinished(campaignId: string, steps: number) {
  const r = await prisma.campaignEnrollment.updateMany({
    where: { campaignId, status: 'COMPLETED', stepIndex: { lt: steps } },
    data: { status: 'ACTIVE', nextRunAt: null },
  });
  return r.count;
}

/** Give everyone in a running campaign who has no date yet the date of their next email. */
export async function schedulePeople(campaignId: string) {
  const campaign = await prisma.campaign.findUnique({ where: { id: campaignId }, include: { steps: { orderBy: { position: 'asc' } } } });
  if (!campaign || campaign.status !== 'ACTIVE' || !campaign.steps.length) return;
  const now = new Date();
  // The follow-up they waited for was taken out
  await prisma.campaignEnrollment.updateMany({
    where: { campaignId, status: 'ACTIVE', stepIndex: { gte: campaign.steps.length } },
    data: { status: 'COMPLETED', nextRunAt: null },
  });
  for (const [stepIndex, step] of campaign.steps.entries()) {
    const waiting = { campaignId, status: 'ACTIVE', stepIndex, nextRunAt: null } as const;
    if (stepIndex === 0) {
      await prisma.campaignEnrollment.updateMany({ where: waiting, data: { nextRunAt: joinAt(campaign) } });
      continue;
    }
    if (step.delayDays < 0) continue;
    // Only people emailed less than the wait ago have to wait longer
    const recent = await prisma.campaignEnrollment.findMany({
      where: { ...waiting, emails: { some: { status: 'SENT', sentAt: { gt: new Date(now.getTime() - step.delayDays * DAY) } } } },
      select: { id: true, emails: { where: { status: 'SENT' }, orderBy: { sentAt: 'desc' }, take: 1, select: { sentAt: true } } },
    });
    for (let i = 0; i < recent.length; i += 50) {
      await prisma.$transaction(
        recent.slice(i, i + 50).map((e) =>
          prisma.campaignEnrollment.updateMany({ where: { id: e.id, ...waiting }, data: { nextRunAt: followUpAt(step, e.emails[0]!.sentAt) } }),
        ),
      );
    }
    await prisma.campaignEnrollment.updateMany({ where: waiting, data: { nextRunAt: now } });
  }
}

/** Contacts by campaign: "none" (never in one), "noreply" (emailed), "replied", or the id of a campaign. */
export function inCampaign(value: string): Prisma.ContactWhereInput {
  if (value === 'none') return { enrollments: { none: {} } };
  if (value === 'replied') return { enrollments: { some: { status: 'REPLIED' } } };
  if (value === 'noreply') return { enrollments: { some: { status: { in: ['ACTIVE', 'COMPLETED'] }, stepIndex: { gt: 0 } }, none: { status: 'REPLIED' } } };
  return { enrollments: { some: { campaignId: value } } };
}

/** People a campaign can email. */
export const canBeEmailed: Prisma.ContactWhereInput = { email: { not: null }, doNotContact: false, unsubscribedAt: null };
