import { prisma } from '../lib/prisma.js';
import { logger } from '../lib/logger.js';
import { enqueueSend, enqueueSendPaced } from '../queues/index.js';
import { resolveSenderId } from './senders.js';

const BATCH_SIZE = 500;

/**
 * Fan a campaign out to every subscribed member of its list or its selected contacts.
 * Idempotent: the (campaignId, contactId) unique key means a retried dispatch never double-sends.
 */
export async function dispatchCampaign(campaignId: string): Promise<void> {
  const campaign = await prisma.campaign.findUnique({
    where: { id: campaignId },
    include: { _count: { select: { recipients: true } } },
  });
  if (!campaign || !['SCHEDULED', 'SENDING'].includes(campaign.status)) return;

  const listId = campaign.listId;
  if (!listId && campaign._count.recipients === 0) {
    await prisma.campaign.update({ where: { id: campaignId }, data: { status: 'FAILED' } });
    logger.warn({ campaignId }, 'Campaign has no list or recipients; marked FAILED');
    return;
  }

  await prisma.campaign.update({
    where: { id: campaignId },
    data: { status: 'SENDING', startedAt: campaign.startedAt ?? new Date(), scheduledAt: null },
  });

  const senderId = await resolveSenderId(campaign.userId, campaign.senderId);
  const intervalMs = campaign.sendIntervalSeconds * 1000;
  // Paced sends continue after any slots already planned (e.g. a retried dispatch).
  const startAt = Date.now();
  let cursor: string | undefined;
  let total = 0;

  for (;;) {
    const members = listId
      ? await prisma.listMember.findMany({
          where: { listId, contact: { status: 'SUBSCRIBED' } },
          select: { contactId: true, contact: { select: { email: true } } },
          orderBy: { contactId: 'asc' },
          take: BATCH_SIZE,
          ...(cursor ? { cursor: { listId_contactId: { listId, contactId: cursor } }, skip: 1 } : {}),
        })
      : await prisma.campaignRecipient.findMany({
          where: { campaignId, contact: { status: 'SUBSCRIBED' } },
          select: { contactId: true, contact: { select: { email: true } } },
          orderBy: { contactId: 'asc' },
          take: BATCH_SIZE,
          ...(cursor ? { cursor: { campaignId_contactId: { campaignId, contactId: cursor } }, skip: 1 } : {}),
        });
    if (!members.length) break;
    cursor = members[members.length - 1]!.contactId;

    await prisma.emailMessage.createMany({
      data: members.map((m, i) => ({
        userId: campaign.userId,
        contactId: m.contactId,
        campaignId,
        toEmail: m.contact.email,
        subject: campaign.subject,
        senderId,
        scheduledFor: intervalMs ? new Date(startAt + (total + i) * intervalMs) : null,
      })),
      skipDuplicates: true,
    });

    const queued = await prisma.emailMessage.findMany({
      where: { campaignId, contactId: { in: members.map((m) => m.contactId) }, status: 'QUEUED' },
      select: { id: true, scheduledFor: true },
    });
    if (intervalMs) {
      await enqueueSendPaced(
        queued.map((q) => ({ messageId: q.id, delayMs: (q.scheduledFor?.getTime() ?? startAt) - Date.now() })),
      );
    } else {
      await enqueueSend(queued.map((q) => q.id));
    }

    total += members.length;
    if (members.length < BATCH_SIZE) break;
  }

  await prisma.campaign.update({
    where: { id: campaignId },
    data: {
      totalRecipients: total,
      ...(total === 0 ? { status: 'SENT', completedAt: new Date() } : {}),
    },
  });
  logger.info({ campaignId, total }, 'Campaign dispatched');
}
