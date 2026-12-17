import { Prisma, type TriggerType } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { logger } from '../lib/logger.js';
import { enqueueAutomationStep, enqueueSend } from '../queues/index.js';
import { resolveSenderId } from './senders.js';
import { triggerCampaigns } from './campaign-triggers.js';

/**
 * Enrol contacts into every ACTIVE automation matching the trigger.
 * A contact runs through a given automation at most once (unique automationId+contactId).
 * Never throws: a trigger failure must not break the API call that caused it.
 */
export async function triggerAutomations(
  userId: string,
  triggerType: TriggerType,
  contactIds: string[],
  triggerValue?: string,
): Promise<void> {
  if (!contactIds.length) return;
  // Automatic campaigns listen to the same triggers.
  await triggerCampaigns(userId, triggerType, contactIds, triggerValue);
  try {
    const automations = await prisma.automation.findMany({
      where: {
        userId,
        status: 'ACTIVE',
        triggerType,
        ...(triggerType === 'CONTACT_CREATED' ? {} : { triggerValue }),
      },
      select: { id: true },
    });
    if (!automations.length) return;

    const contacts = await prisma.contact.findMany({
      where: { id: { in: contactIds }, userId, status: 'SUBSCRIBED' },
      select: { id: true },
    });

    for (const automation of automations) {
      for (const contact of contacts) {
        try {
          const run = await prisma.automationRun.create({
            data: { automationId: automation.id, contactId: contact.id, nextRunAt: new Date() },
          });
          await enqueueAutomationStep(run.id, 0);
        } catch (err) {
          if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') continue;
          throw err;
        }
      }
    }
  } catch (err) {
    logger.error({ err, userId, triggerType, triggerValue }, 'Failed to trigger automations');
  }
}

/** Execute step `stepIndex` of an automation run, then schedule the next one. */
export async function processRunStep(runId: string, stepIndex: number): Promise<void> {
  const run = await prisma.automationRun.findUnique({
    where: { id: runId },
    include: {
      automation: { include: { steps: { orderBy: { position: 'asc' } } } },
      contact: true,
    },
  });
  if (!run || run.status !== 'RUNNING') return;

  // A previous attempt already advanced the run; make sure the follow-up job exists, then stop.
  if (run.currentStep !== stepIndex) {
    if (run.currentStep === stepIndex + 1) {
      const delay = run.nextRunAt ? run.nextRunAt.getTime() - Date.now() : 0;
      await enqueueAutomationStep(run.id, run.currentStep, delay);
    }
    return;
  }

  if (run.automation.status !== 'ACTIVE') {
    await prisma.automationRun.update({ where: { id: runId }, data: { status: 'PAUSED', nextRunAt: null } });
    return;
  }

  if (run.contact.status !== 'SUBSCRIBED') {
    await prisma.automationRun.update({
      where: { id: runId },
      data: { status: 'CANCELLED', nextRunAt: null, completedAt: new Date(), error: 'Contact unsubscribed' },
    });
    return;
  }

  const step = run.automation.steps[stepIndex];
  if (!step) {
    await prisma.automationRun.update({
      where: { id: runId },
      data: { status: 'COMPLETED', nextRunAt: null, completedAt: new Date() },
    });
    return;
  }

  const next = stepIndex + 1;

  if (step.type === 'WAIT') {
    const delayMs = Math.max(0, step.delayMinutes ?? 0) * 60_000;
    await prisma.automationRun.update({
      where: { id: runId },
      data: { currentStep: next, nextRunAt: new Date(Date.now() + delayMs) },
    });
    await enqueueAutomationStep(runId, next, delayMs);
    return;
  }

  // SEND_EMAIL
  const template = step.templateId
    ? await prisma.template.findUnique({ where: { id: step.templateId } })
    : null;
  if (!template) {
    await prisma.automationRun.update({
      where: { id: runId },
      data: { status: 'FAILED', error: `Step ${next}: template is missing`, nextRunAt: null },
    });
    return;
  }

  const senderId = await resolveSenderId(run.automation.userId, run.automation.senderId);
  const [message] = await prisma.$transaction([
    prisma.emailMessage.create({
      data: {
        userId: run.automation.userId,
        contactId: run.contactId,
        automationId: run.automationId,
        templateId: template.id,
        senderId,
        toEmail: run.contact.email,
        subject: step.subject || template.subject,
      },
    }),
    prisma.automationRun.update({
      where: { id: runId },
      data: { currentStep: next, nextRunAt: new Date() },
    }),
  ]);

  await enqueueSend([message.id]);
  await enqueueAutomationStep(runId, next);
}

/** Resume runs that were parked while their automation was paused. */
export async function resumePausedRuns(automationId: string) {
  const runs = await prisma.automationRun.findMany({
    where: { automationId, status: 'PAUSED' },
    select: { id: true, currentStep: true },
  });
  if (!runs.length) return 0;
  await prisma.automationRun.updateMany({
    where: { id: { in: runs.map((r) => r.id) } },
    data: { status: 'RUNNING', nextRunAt: new Date() },
  });
  const suffix = `r${Date.now()}`;
  for (const run of runs) await enqueueAutomationStep(run.id, run.currentStep, 0, suffix);
  return runs.length;
}
