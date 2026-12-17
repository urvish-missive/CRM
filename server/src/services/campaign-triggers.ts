import { Prisma, type TriggerType } from '@prisma/client';
import { prisma } from '../lib/prisma.js';
import { logger } from '../lib/logger.js';
import { enqueueSendPaced } from '../queues/index.js';
import { resolveSenderId } from './senders.js';

/**
 * Automatic campaigns: when a trigger fires (contact created, joined a list, tagged), every ACTIVE
 * campaign with that trigger queues its email for those contacts, after the campaign's delay.
 * A contact gets each campaign at most once (unique campaignId + contactId).
 * Never throws: a trigger failure must not break the API call that caused it.
 */
export async function triggerCampaigns(
  userId: string,
  triggerType: TriggerType,
  contactIds: string[],
  triggerValue?: string,
): Promise<void> {
  if (!contactIds.length) return;
  try {
    const campaigns = await prisma.campaign.findMany({
      where: {
        userId,
        status: 'ACTIVE',
        triggerType,
        ...(triggerType === 'CONTACT_CREATED' ? {} : { triggerValue }),
      },
      select: { id: true, subject: true, senderId: true, delayMinutes: true },
    });
    if (!campaigns.length) return;

    const contacts = await prisma.contact.findMany({
      where: { id: { in: contactIds }, userId, status: 'SUBSCRIBED' },
      select: { id: true, email: true },
    });
    if (!contacts.length) return;

    for (const campaign of campaigns) {
      const senderId = await resolveSenderId(userId, campaign.senderId);
      const delayMs = campaign.delayMinutes * 60_000;
      const scheduledFor = delayMs ? new Date(Date.now() + delayMs) : null;
      const queued: { messageId: string; delayMs: number }[] = [];
      for (const contact of contacts) {
        try {
          const message = await prisma.emailMessage.create({
            data: {
              userId,
              contactId: contact.id,
              campaignId: campaign.id,
              senderId,
              toEmail: contact.email,
              subject: campaign.subject.slice(0, 500),
              scheduledFor,
            },
          });
          queued.push({ messageId: message.id, delayMs });
        } catch (err) {
          // Already received this campaign.
          if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') continue;
          throw err;
        }
      }
      await enqueueSendPaced(queued);
      if (queued.length) {
        await prisma.campaign.update({
          where: { id: campaign.id },
          data: { totalRecipients: { increment: queued.length } },
        });
      }
    }
  } catch (err) {
    logger.error({ err, userId, triggerType, triggerValue }, 'Failed to trigger automatic campaigns');
  }
}
