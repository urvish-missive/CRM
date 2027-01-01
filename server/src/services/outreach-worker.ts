import type { Campaign, CampaignEnrollment, CampaignStep, Contact, Company, SenderAccount } from '@prisma/client';
import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';
import { prisma } from '../lib/prisma.js';
import { sendEmail } from './mailer.js';
import { buildEmail, mergeFields } from './render.js';
import { nextSendTime } from './schedule.js';
import { followUpAt } from './campaign-people.js';
import { campaignsFedByRules, findQuietLeads, leadEvent, runAutomations } from './automations.js';
import { loadForSending, readStepAttachments } from './attachments.js';

/**
 * Runs inside the API process every WORKER_INTERVAL_SECONDS:
 *  1. due campaign steps: sends emails, or puts LinkedIn messages in the rep's LinkedIn queue;
 *  2. automation rules (see automations.ts).
 * Each enrollment is claimed with a short lock first, so a second API process never sends twice.
 */
const LOCK_MS = 5 * 60 * 1000;
const BATCH = 25;

const shortError = (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, 480);

export function startOutreachWorker() {
  if (!env.WORKER_ENABLED) {
    logger.info('Outreach worker disabled (WORKER_ENABLED=false)');
    return () => {};
  }
  let running = false;
  const tick = async () => {
    if (running) return;
    running = true;
    // Each job on its own: a problem in one must not hold up the others.
    for (const job of [findQuietLeads, runAutomations, runCampaignSteps, completeFinishedCampaigns]) {
      try {
        await job();
      } catch (err) {
        logger.error({ err, job: job.name }, 'Outreach worker job failed');
      }
    }
    running = false;
  };
  const timer = setInterval(() => void tick(), env.WORKER_INTERVAL_SECONDS * 1000);
  setTimeout(() => void tick(), 3000);
  logger.info(`Outreach worker running every ${env.WORKER_INTERVAL_SECONDS}s`);
  return () => clearInterval(timer);
}

type Loaded = CampaignEnrollment & {
  campaign: Campaign & { steps: CampaignStep[]; sender: SenderAccount | null; owner: { name: string } | null };
  contact: Contact & { company: Company | null };
};

export async function runCampaignSteps(now = new Date()) {
  const due = await prisma.campaignEnrollment.findMany({
    where: {
      status: 'ACTIVE',
      nextRunAt: { lte: now },
      campaign: { status: 'ACTIVE' },
      OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }],
    },
    select: { id: true },
    orderBy: { nextRunAt: 'asc' },
    take: BATCH,
  });

  for (const { id } of due) {
    const claimed = await prisma.campaignEnrollment.updateMany({
      where: { id, status: 'ACTIVE', OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] },
      data: { lockedUntil: new Date(Date.now() + LOCK_MS) },
    });
    if (claimed.count) await sendClaimed(id);
  }
}

/** Run the next step of an enrollment this process holds the lock of. */
async function sendClaimed(id: string, byHand = false) {
  const enrollment = await prisma.campaignEnrollment.findUnique({
    where: { id },
    include: {
      campaign: { include: { steps: { orderBy: { position: 'asc' } }, sender: true, owner: { select: { name: true } } } },
      contact: { include: { company: true } },
    },
  });
  if (!enrollment) return;
  // They replied, or the campaign was paused, while this one waited its turn
  if (enrollment.status !== 'ACTIVE' || enrollment.campaign.status !== 'ACTIVE') {
    await prisma.campaignEnrollment.updateMany({ where: { id }, data: { lockedUntil: null } });
    return;
  }
  try {
    await runStep(enrollment, byHand);
  } catch (err) {
    logger.error({ err, enrollmentId: id }, 'Campaign step failed');
    await prisma.campaignEnrollment.updateMany({
      where: { id },
      data: { lockedUntil: null, lastError: shortError(err), nextRunAt: new Date(Date.now() + 60 * 60 * 1000) },
    });
  }
}

/**
 * "Send now" on a campaign: claims each person whose next step is still the one shown on screen (so pressing it
 * twice never sends twice), then sends in the background, also outside the campaign's sending hours.
 */
export async function sendNow(campaignId: string, people: { id: string; stepIndex: number }[]) {
  const now = new Date();
  const until = new Date(now.getTime() + LOCK_MS + people.length * 20_000);
  const claimed: string[] = [];
  for (const { id, stepIndex } of people) {
    const r = await prisma.campaignEnrollment.updateMany({
      where: { id, campaignId, stepIndex, status: 'ACTIVE', OR: [{ lockedUntil: null }, { lockedUntil: { lt: now } }] },
      data: { lockedUntil: until },
    });
    if (r.count) claimed.push(id);
  }
  void (async () => {
    for (const id of claimed) await sendClaimed(id, true);
  })().catch((err) => logger.error({ err, campaignId }, 'Sending by hand failed'));
  return claimed.length;
}

/** Move to the next step, or finish. `extra` records why a step was skipped. */
async function advance(e: Loaded, lastError: string | null = null) {
  const nextIndex = e.stepIndex + 1;
  const next = e.campaign.steps[nextIndex];
  await prisma.campaignEnrollment.update({
    where: { id: e.id },
    data: next
      ? { stepIndex: nextIndex, nextRunAt: followUpAt(next, new Date()), lockedUntil: null, lastError }
      : { stepIndex: nextIndex, status: 'COMPLETED', nextRunAt: null, lockedUntil: null, lastError },
  });
}

/** The step's text with the contact's details filled in. */
function personalised(e: Loaded, step: CampaignStep) {
  const senderName = e.campaign.sender?.fromName ?? e.campaign.owner?.name ?? '';
  return { subject: mergeFields(step.subject ?? '', e.contact, senderName), body: mergeFields(step.body, e.contact, senderName) };
}

/** Write the campaign email on the contact's timeline: what went out, or why it didn't. */
async function noteCampaignEmail(e: Loaded, email: { subject: string; body: string; files: string[]; error?: string }) {
  const { campaign, contact } = e;
  const details = [
    `Campaign: ${campaign.name} (email ${campaign.steps.slice(0, e.stepIndex + 1).filter((s) => s.channel === 'EMAIL').length} of ${campaign.steps.filter((s) => s.channel === 'EMAIL').length})`,
    `From: ${campaign.sender?.fromEmail ?? ''}`,
    `To: ${contact.email ?? ''}`,
    email.files.length > 0 && `Attachments: ${email.files.join(', ')}`,
    email.error && `Problem: ${email.error}`,
  ].filter(Boolean);
  await prisma.activity.create({
    data: {
      workspaceId: campaign.workspaceId,
      authorId: campaign.ownerId,
      // An email that never arrived is not a touch, so it doesn't count as one in the lead score
      type: email.error ? 'NOTE' : 'EMAIL',
      subject: `${email.error ? 'Campaign email not sent' : 'Campaign email sent'}: ${email.subject}`.slice(0, 200),
      body: `${details.join('\n')}\n\n${email.body}`,
      contactId: e.contactId,
      completedAt: new Date(),
    },
  });
}

async function runStep(e: Loaded, byHand = false) {
  const step = e.campaign.steps[e.stepIndex];
  if (!step) {
    await prisma.campaignEnrollment.update({ where: { id: e.id }, data: { status: 'COMPLETED', nextRunAt: null, lockedUntil: null } });
    return;
  }

  // Someone marked as not interested gets nothing more from this campaign.
  if (e.contact.doNotContact) {
    await prisma.campaignEnrollment.update({
      where: { id: e.id },
      data: { status: 'STOPPED', nextRunAt: null, lockedUntil: null, lastError: 'Contact is marked "do not contact"' },
    });
    return;
  }

  if (step.channel === 'LINKEDIN') {
    if (!e.contact.linkedinUrl) return advance(e, `Step ${step.position + 1} skipped: no LinkedIn profile`);
    if (step.linkedinKind === 'CONNECT' && e.contact.linkedinStatus !== 'NONE') {
      return advance(e, `Step ${step.position + 1} skipped: connection request already sent`);
    }
    await prisma.linkedInOutreach.create({
      data: {
        workspaceId: e.campaign.workspaceId,
        contactId: e.contactId,
        campaignId: e.campaignId,
        assigneeId: e.contact.ownerId ?? e.campaign.ownerId,
        kind: step.linkedinKind ?? 'MESSAGE',
        status: 'READY',
        message: personalised(e, step).body,
      },
    });
    return advance(e);
  }

  // Email step: only inside the campaign's sending days and hours, unless someone pressed "Send now".
  const sendAt = byHand ? new Date() : nextSendTime(new Date(), e.campaign);
  if (sendAt.getTime() > Date.now() + 1000) {
    await prisma.campaignEnrollment.update({ where: { id: e.id }, data: { nextRunAt: sendAt, lockedUntil: null } });
    return;
  }
  if (e.contact.unsubscribedAt) {
    await prisma.campaignEnrollment.update({ where: { id: e.id }, data: { status: 'UNSUBSCRIBED', nextRunAt: null, lockedUntil: null } });
    return;
  }
  if (!e.contact.email) return advance(e, `Step ${step.position + 1} skipped: no email address`);
  const sender = e.campaign.sender;
  if (!sender || !sender.active) {
    await prisma.campaignEnrollment.update({
      where: { id: e.id },
      data: { lockedUntil: null, lastError: 'The campaign has no active sending account', nextRunAt: new Date(Date.now() + 60 * 60 * 1000) },
    });
    return;
  }
  const dayStart = new Date();
  dayStart.setHours(0, 0, 0, 0);
  const sentToday = await prisma.emailMessage.count({ where: { senderId: sender.id, status: 'SENT', sentAt: { gte: dayStart } } });
  if (sentToday >= sender.dailyLimit) {
    // Daily limit reached: try again in an hour (it resets at midnight server time).
    await prisma.campaignEnrollment.update({
      where: { id: e.id },
      data: { lockedUntil: null, nextRunAt: new Date(Date.now() + 60 * 60 * 1000) },
    });
    return;
  }

  const msg = personalised(e, step);
  const record = await prisma.emailMessage.create({
    data: {
      workspaceId: e.campaign.workspaceId,
      campaignId: e.campaignId,
      enrollmentId: e.id,
      contactId: e.contactId,
      senderId: sender.id,
      stepPosition: step.position,
      toEmail: e.contact.email,
      subject: msg.subject || '(no subject)',
      body: msg.body,
      status: 'SENT',
    },
  });
  let fileNames: string[] = [];
  try {
    const { files, inlineCids } = await loadForSending(readStepAttachments(step.attachments));
    fileNames = files.map((f) => String(f.filename ?? 'file'));
    const email = buildEmail(msg.body, record.id, inlineCids);
    await sendEmail(sender, { recordId: record.id, to: e.contact.email, subject: record.subject, ...email, attachments: files });
  } catch (err) {
    await prisma.emailMessage.update({ where: { id: record.id }, data: { status: 'FAILED', error: shortError(err) } });
    await prisma.campaignEnrollment.update({
      where: { id: e.id },
      data: { status: 'FAILED', nextRunAt: null, lockedUntil: null, lastError: `Sending failed: ${shortError(err)}` },
    });
    await noteCampaignEmail(e, { subject: record.subject, body: msg.body, files: fileNames, error: shortError(err) });
    return;
  }
  await noteCampaignEmail(e, { subject: record.subject, body: msg.body, files: fileNames });
  void leadEvent('OUTREACH_SENT', e.campaign.workspaceId, e.contactId);
  await advance(e);
}

/** A running campaign with nobody left in progress is finished, unless an automation keeps adding people to it. */
async function completeFinishedCampaigns() {
  const active = await prisma.campaign.findMany({
    where: { status: 'ACTIVE', enrollments: { some: {} } },
    select: { id: true, _count: { select: { enrollments: { where: { status: 'ACTIVE' } } } } },
  });
  const idle = active.filter((c) => c._count.enrollments === 0).map((c) => c.id);
  if (!idle.length) return;
  const fed = await campaignsFedByRules();
  const done = idle.filter((id) => !fed.has(id));
  if (done.length) await prisma.campaign.updateMany({ where: { id: { in: done } }, data: { status: 'COMPLETED' } });
}
