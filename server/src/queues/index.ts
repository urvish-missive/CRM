import type { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';

export const QUEUES = {
  send: 'email-send',
  campaign: 'campaign-dispatch',
  automation: 'automation-step',
} as const;

export type QueueName = (typeof QUEUES)[keyof typeof QUEUES];

type WakeupHandler = (queue: QueueName) => void;
let wakeupHandler: WakeupHandler | null = null;

/** Registered by startWorkers() so newly enqueued immediate jobs run without waiting for the next poll tick. */
export function registerQueueWakeup(handler: WakeupHandler | null) {
  wakeupHandler = handler;
}

function notify(queue: QueueName, delayMs = 0) {
  if (delayMs <= 0) wakeupHandler?.(queue);
}

const jobTime = (delayMs = 0) => new Date(Date.now() + Math.max(0, delayMs));

async function insertJobs(
  jobs: {
    queue: QueueName;
    jobKey: string;
    payload: Prisma.InputJsonValue;
    maxAttempts: number;
    runAt: Date;
  }[],
) {
  if (!jobs.length) return;
  await prisma.job.createMany({ data: jobs, skipDuplicates: true });
}

/**
 * Queue messages for delivery. Job keys are deterministic so double-enqueues are ignored;
 * pass a suffix to deliberately re-enqueue (resume / sweep / retry).
 */
export async function enqueueSend(messageIds: string[], suffix?: string) {
  if (!messageIds.length) return;
  const now = new Date();
  await insertJobs(
    messageIds.map((messageId) => ({
      queue: QUEUES.send,
      jobKey: suffix ? `msg_${messageId}_${suffix}` : `msg_${messageId}`,
      payload: { messageId },
      maxAttempts: 4,
      runAt: now,
    })),
  );
  notify(QUEUES.send);
}

/** Enqueue messages that each go out after their own delay (paced / one-by-one sending). */
export async function enqueueSendPaced(items: { messageId: string; delayMs: number }[], suffix?: string) {
  if (!items.length) return;
  await insertJobs(
    items.map(({ messageId, delayMs }) => ({
      queue: QUEUES.send,
      jobKey: suffix ? `msg_${messageId}_${suffix}` : `msg_${messageId}`,
      payload: { messageId },
      maxAttempts: 4,
      runAt: jobTime(delayMs),
    })),
  );
  if (items.some((i) => i.delayMs <= 0)) notify(QUEUES.send);
}

const campaignJobKey = (campaignId: string) => `campaign_${campaignId}`;

export async function removeCampaignJob(campaignId: string) {
  await prisma.job.deleteMany({
    where: {
      queue: QUEUES.campaign,
      jobKey: campaignJobKey(campaignId),
      status: { not: 'RUNNING' },
    },
  });
}

export async function enqueueCampaign(campaignId: string, delayMs = 0) {
  await removeCampaignJob(campaignId);
  await insertJobs([
    {
      queue: QUEUES.campaign,
      jobKey: campaignJobKey(campaignId),
      payload: { campaignId },
      maxAttempts: 3,
      runAt: jobTime(delayMs),
    },
  ]);
  notify(QUEUES.campaign, delayMs);
}

export async function enqueueAutomationStep(runId: string, step: number, delayMs = 0, suffix?: string) {
  await insertJobs([
    {
      queue: QUEUES.automation,
      jobKey: `run_${runId}_${step}${suffix ? `_${suffix}` : ''}`,
      payload: { runId, step },
      maxAttempts: 5,
      runAt: jobTime(delayMs),
    },
  ]);
  notify(QUEUES.automation, delayMs);
}

export async function closeQueues() {
  // Queue storage uses Prisma/MySQL; disconnected alongside the database client.
}
