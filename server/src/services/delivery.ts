import { prisma } from '../lib/prisma.js';
import { logger } from '../lib/logger.js';
import { enqueueSend } from '../queues/index.js';
import { resolveFrom, sendMail } from './mailer.js';
import { renderEmail } from './render.js';
import { mailAttachments } from './attachments.js';

const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, 2000);

/**
 * Render and send one EmailMessage. Safe to call more than once for the same message:
 * a conditional status update "claims" the message so only one worker ever sends it.
 */
export async function deliverMessage(messageId: string): Promise<void> {
  const message = await prisma.emailMessage.findUnique({
    where: { id: messageId },
    include: {
      contact: true,
      campaign: { include: { attachments: true } },
      template: { include: { attachments: true } },
      sender: true,
    },
  });

  if (!message || message.status === 'SENT') return;
  // Paused campaigns keep their messages QUEUED; resume re-enqueues them.
  if (message.campaign?.status === 'PAUSED') return;

  if (message.contact.status !== 'SUBSCRIBED') {
    await prisma.emailMessage.update({
      where: { id: messageId },
      data: { status: 'FAILED', error: 'Recipient is not subscribed' },
    });
    await finalizeCampaignIfDone(message.campaignId);
    return;
  }

  const claimed = await prisma.emailMessage.updateMany({
    where: { id: messageId, status: { in: ['QUEUED', 'FAILED'] } },
    data: { status: 'SENDING' },
  });
  if (claimed.count === 0) return;

  const html = message.campaign?.html ?? message.template?.html;
  if (!html) {
    await prisma.emailMessage.update({
      where: { id: messageId },
      data: { status: 'FAILED', error: 'Email has no content' },
    });
    await finalizeCampaignIfDone(message.campaignId);
    return;
  }

  try {
    const rendered = renderEmail({
      subject: message.subject,
      html,
      contact: message.contact,
      messageId: message.id,
      previewText: message.campaign?.previewText,
    });

    const info = await sendMail(
      {
      from: resolveFrom(message.sender, message.campaign?.fromName, message.campaign?.fromEmail),
      to: message.toEmail,
      subject: rendered.subject,
      html: rendered.html,
      text: rendered.text,
      // Campaign files for campaign emails; the template's files for automation emails.
      attachments: mailAttachments(message.campaign ? message.campaign.attachments : message.template?.attachments),
      headers: {
        'List-Unsubscribe': `<${rendered.unsubscribeUrl}>`,
        'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
        'X-Message-Ref': message.id,
      },
      },
      message.sender,
    );

    await prisma.emailMessage.update({
      where: { id: messageId },
      data: {
        status: 'SENT',
        sentAt: new Date(),
        subject: rendered.subject.slice(0, 500),
        providerMessageId: info.messageId?.slice(0, 255),
        error: null,
      },
    });
  } catch (err) {
    await prisma.emailMessage.update({
      where: { id: messageId },
      data: { status: 'FAILED', error: errorMessage(err) },
    });
    throw err; // let the MySQL job worker retry with backoff
  } finally {
    await finalizeCampaignIfDone(message.campaignId).catch((e) =>
      logger.warn({ err: e, campaignId: message.campaignId }, 'Failed to finalize campaign'),
    );
  }
}

/** Mark a SENDING campaign as SENT once nothing is left in flight. */
export async function finalizeCampaignIfDone(campaignId: string | null) {
  if (!campaignId) return;
  const pending = await prisma.emailMessage.count({
    where: { campaignId, status: { in: ['QUEUED', 'SENDING'] } },
  });
  if (pending === 0) {
    await prisma.campaign.updateMany({
      where: { id: campaignId, status: 'SENDING' },
      data: { status: 'SENT', completedAt: new Date() },
    });
  }
}

/**
 * Safety net: re-enqueue messages stuck in QUEUED (e.g. an enqueue failed
 * after the DB write). Duplicate jobs are harmless because delivery claims each message.
 */
export async function sweepStaleMessages() {
  const cutoff = new Date(Date.now() - 30 * 60 * 1000);
  const stale = await prisma.emailMessage.findMany({
    where: {
      status: 'QUEUED',
      AND: [
        { OR: [{ campaignId: null }, { campaign: { status: { in: ['SENDING', 'ACTIVE'] } } }] },
        {
          OR: [
            { scheduledFor: null, createdAt: { lt: cutoff } },
            { scheduledFor: { lt: cutoff } },
          ],
        },
      ],
    },
    select: { id: true },
    take: 1000,
  });
  if (stale.length) {
    await enqueueSend(
      stale.map((m) => m.id),
      `sweep${Date.now()}`,
    );
    logger.info({ count: stale.length }, 'Re-enqueued stale messages');
  }
}
