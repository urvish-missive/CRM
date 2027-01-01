import { createHash } from 'node:crypto';
import { Prisma, type MailboxInbox, type SenderAccount } from '@prisma/client';
import { ImapFlow, type FetchMessageObject } from 'imapflow';
import { simpleParser } from 'mailparser';
import { env } from '../config/env.js';
import { decrypt } from '../lib/crypto.js';
import { logger } from '../lib/logger.js';
import { prisma } from '../lib/prisma.js';
import { leadEvent } from './automations.js';
import { CRM_MESSAGE_ID } from './mailer.js';
import { tablesMissing, whoToNotify } from './notifications.js';
import { htmlToText, kindOfMail, newTextOf, readHeaders } from './reply-text.js';

/**
 * Reads the inboxes of the connected mailboxes (IMAP, read-only) and saves emails from contacts as notes.
 * Only the sender, subject and a few technical headers of new mail are looked at; the text is fetched only for
 * emails that belong to a contact. Nothing in the mailbox is changed, not even the unread mark.
 */
const DAY = 24 * 60 * 60 * 1000;
const CHECK_EVERY_MS = 2 * 60 * 1000;
/** The first check of a mailbox also picks up recent mail. */
const FIRST_LOOK_BACK_DAYS = 14;
const CHUNK = 100;
const MAX_PER_CHECK = 1000;
const MAX_SOURCE = 1024 * 1024;
const MAX_TEXT = 10_000;
const HEADERS = ['references', 'in-reply-to', 'auto-submitted', 'x-autoreply', 'x-autorespond', 'precedence', 'content-type'];

const IMAP_HOSTS: Record<string, string> = {
  'smtp.gmail.com': 'imap.gmail.com',
  'smtp.googlemail.com': 'imap.gmail.com',
  'smtp.hostinger.com': 'imap.hostinger.com',
  'smtp.zoho.com': 'imap.zoho.com',
  'smtp.zoho.in': 'imap.zoho.in',
  'smtp.zoho.eu': 'imap.zoho.eu',
};
export const usualImapHost = (smtpHost: string) => IMAP_HOSTS[smtpHost.toLowerCase()] ?? smtpHost.replace(/^smtp\./i, 'imap.');
const isMicrosoft = (host: string) => /(^|\.)(office365\.com|outlook\.com|hotmail\.com)$/i.test(host);

type Mailbox = SenderAccount & { inbox: MailboxInbox | null };

/** How reading replies stands for a mailbox, as shown on Email setup. */
export function inboxStatus(m: Mailbox) {
  return {
    enabled: m.inbox?.enabled ?? true,
    host: m.inbox?.host || usualImapHost(m.host),
    port: m.inbox?.port ?? 993,
    lastCheckedAt: m.inbox?.lastCheckedAt ?? null,
    lastError: m.inbox?.lastError ?? null,
  };
}

function explain(err: unknown): string {
  const e = err as { authenticationFailed?: boolean; responseText?: string; code?: string; message?: string };
  if (e.authenticationFailed) return `The mail server refused the sign-in${e.responseText ? `: ${e.responseText}` : ''}. Check the password (Gmail needs an app password) and that IMAP is allowed.`;
  if (e.code === 'ENOTFOUND') return 'The incoming mail server was not found. Check its address.';
  return (e.responseText || e.message || String(err)).slice(0, 480);
}

/** One check at a time per mailbox, however it was started. */
const checking = new Map<string, Promise<number>>();

/** Look for new mail in one mailbox. Returns how many emails were saved as notes. */
export function checkMailbox(id: string): Promise<number> {
  const running = checking.get(id);
  if (running) return running;
  const job = check(id).finally(() => checking.delete(id));
  checking.set(id, job);
  return job;
}

async function check(id: string): Promise<number> {
  const mailbox = await prisma.senderAccount.findUniqueOrThrow({ where: { id }, include: { inbox: true } });
  const save = (data: Partial<Omit<MailboxInbox, 'senderId'>>) =>
    prisma.mailboxInbox.upsert({ where: { senderId: id }, create: { senderId: id, ...data }, update: data });
  const { host, port } = inboxStatus(mailbox);
  let client: ImapFlow | null = null;
  try {
    if (isMicrosoft(host)) throw new Error('Microsoft does not allow reading mail with a password, so replies to this mailbox are not picked up.');
    if (!mailbox.username || !mailbox.passwordEnc) throw new Error('Add the username and password of the mailbox first.');
    const secure = port === 993;
    const local = /^(localhost|127\.0\.0\.1)$/.test(host);
    client = new ImapFlow({
      host,
      port,
      secure,
      // Never send the password over an unencrypted connection.
      ...(!secure && !local ? { doSTARTTLS: true } : {}),
      auth: { user: mailbox.username, pass: decrypt(mailbox.passwordEnc) },
      logger: false,
      disableAutoIdle: true,
      connectionTimeout: 15_000,
      greetingTimeout: 15_000,
      socketTimeout: 60_000,
    });
    client.on('error', (err) => logger.warn({ err: explain(err), mailbox: id }, 'Mailbox connection problem'));
    await client.connect();
    const saved = await readNew(client, mailbox, save);
    await save({ lastCheckedAt: new Date(), lastError: null });
    await client.logout().catch(() => {});
    return saved;
  } catch (err) {
    if (tablesMissing(err)) throw err;
    const message = explain(err);
    await save({ lastCheckedAt: new Date(), lastError: message });
    throw new Error(message);
  } finally {
    client?.close();
  }
}

async function readNew(client: ImapFlow, mailbox: Mailbox, save: (d: Partial<Omit<MailboxInbox, 'senderId'>>) => Promise<unknown>) {
  const box = await client.mailboxOpen('INBOX', { readOnly: true });
  const uidValidity = String(box.uidValidity);
  const last = mailbox.inbox?.uidValidity === uidValidity ? mailbox.inbox.lastUid : null;
  if (last !== null && box.uidNext <= last + 1) return 0;

  const found = await client.search(last === null ? { since: new Date(Date.now() - FIRST_LOOK_BACK_DAYS * DAY) } : { uid: `${last + 1}:*` }, { uid: true });
  // "n:*" also returns the newest message when it is older than n.
  const all = (Array.isArray(found) ? found : []).filter((uid) => last === null || uid > last).sort((a, b) => a - b);
  const uids = all.slice(0, MAX_PER_CHECK);
  let saved = 0;
  for (let i = 0; i < uids.length; i += CHUNK) {
    const chunk = uids.slice(i, i + CHUNK);
    const heads = await client.fetchAll(chunk.join(','), { uid: true, envelope: true, internalDate: true, headers: HEADERS }, { uid: true });
    saved += await saveFromContacts(client, mailbox, heads);
    await save({ uidValidity, lastUid: chunk.at(-1)! });
  }
  if (uids.length === all.length) await save({ uidValidity, lastUid: Math.max(box.uidNext - 1, uids.at(-1) ?? 0) });
  return saved;
}

/** Which of these emails belong to a contact? Those are read and saved. */
async function saveFromContacts(client: ImapFlow, mailbox: Mailbox, heads: FetchMessageObject[]) {
  const { workspaceId } = mailbox;
  const mails = heads
    .map((m) => {
      const headers = readHeaders(m.headers);
      const from = m.envelope?.from?.[0]?.address?.toLowerCase() ?? '';
      const subject = m.envelope?.subject ?? '';
      const thread = `${headers.references ?? ''} ${headers['in-reply-to'] ?? ''}`;
      return { uid: m.uid, m, from, subject, kind: kindOfMail(headers, from, subject), isAnswer: Boolean(thread.trim()), sentIds: [...thread.matchAll(CRM_MESSAGE_ID)].map((x) => x[1]!) };
    })
    .filter((x) => x.from && x.kind !== 'bounce');
  if (!mails.length) return 0;

  const own = new Set((await prisma.senderAccount.findMany({ where: { workspaceId }, select: { fromEmail: true } })).map((s) => s.fromEmail.toLowerCase()));
  const [sent, contacts] = await Promise.all([
    prisma.emailMessage.findMany({ where: { workspaceId, id: { in: mails.flatMap((x) => x.sentIds) } }, select: { id: true, contactId: true, campaignId: true } }),
    prisma.contact.findMany({
      where: { workspaceId, email: { in: [...new Set(mails.map((x) => x.from))] } },
      select: { id: true, email: true, emails: { where: { status: 'SENT' }, select: { sentAt: true }, orderBy: { sentAt: 'desc' }, take: 1 } },
    }),
  ]);
  const sentById = new Map(sent.map((s) => [s.id, s]));

  let saved = 0;
  for (const x of mails.sort((a, b) => a.uid - b.uid)) {
    if (own.has(x.from)) continue;
    const answered = x.sentIds.map((id) => sentById.get(id)).filter((s) => s !== undefined);
    // Several contacts can share an address: take the one we wrote to last.
    const byAddress = contacts
      .filter((c) => c.email?.toLowerCase() === x.from)
      .sort((a, b) => (b.emails[0]?.sentAt.getTime() ?? 0) - (a.emails[0]?.sentAt.getTime() ?? 0))[0];
    const contactId = answered.at(-1)?.contactId ?? byAddress?.id;
    if (!contactId) continue;
    const receivedAt = new Date(x.m.internalDate ?? x.m.envelope?.date ?? Date.now());
    const wroteBefore = byAddress?.emails[0] ? byAddress.emails[0].sentAt < receivedAt : false;
    const ok = await saveOne(client, mailbox, {
      uid: x.uid,
      contactId,
      from: x.from,
      subject: x.subject,
      receivedAt,
      messageId: x.m.envelope?.messageId ?? `${mailbox.id}:${x.uid}:${receivedAt.getTime()}`,
      kind: x.kind === 'auto' ? 'auto' : answered.length || x.isAnswer || wroteBefore ? 'reply' : 'email',
      campaignIds: answered.flatMap((s) => (s.campaignId ? [s.campaignId] : [])),
    });
    if (ok) saved++;
  }
  return saved;
}

interface Incoming {
  uid: number;
  contactId: string;
  from: string;
  subject: string;
  receivedAt: Date;
  messageId: string;
  kind: 'reply' | 'email' | 'auto';
  campaignIds: string[];
}

const TITLES = { reply: 'Replied by email', email: 'New email from them', auto: 'Automatic reply (out of office)' } as const;

async function saveOne(client: ImapFlow, mailbox: Mailbox, mail: Incoming): Promise<boolean> {
  const { workspaceId } = mailbox;
  const messageKey = createHash('sha256').update(mail.messageId).digest('hex');
  if (await prisma.inboundEmail.findUnique({ where: { workspaceId_messageKey: { workspaceId, messageKey } }, select: { id: true } })) return false;

  const full = await client.fetchOne(String(mail.uid), { source: { maxLength: MAX_SOURCE } }, { uid: true });
  let text = '';
  let files: string[] = [];
  try {
    const parsed = full && full.source ? await simpleParser(full.source) : null;
    text = newTextOf(parsed?.text?.trim() || htmlToText(parsed?.html || '')).slice(0, MAX_TEXT);
    files = (parsed?.attachments ?? []).filter((a) => a.contentDisposition === 'attachment').map((a) => a.filename ?? 'file');
  } catch (err) {
    logger.warn({ err, mailbox: mailbox.id }, 'Could not read the text of an email');
  }

  const contact = await prisma.contact.findUnique({ where: { id: mail.contactId }, select: { firstName: true, lastName: true, email: true, ownerId: true } });
  if (!contact) return false;
  // Which campaign they answered, or was still emailing them
  const campaigns =
    mail.kind === 'auto'
      ? []
      : await prisma.campaign.findMany({
          where: mail.campaignIds.length ? { id: { in: mail.campaignIds } } : { enrollments: { some: { contactId: mail.contactId, status: 'ACTIVE' } } },
          select: { name: true },
        });
  const body = [
    campaigns.length > 0 && `Campaign: ${campaigns.map((c) => c.name).join(', ')} (no more emails from it)`,
    mail.subject && `Subject: ${mail.subject}`,
    contact.email?.toLowerCase() !== mail.from && `Sent from: ${mail.from}`,
    text || '(No text. Open your mailbox to see this email.)',
    files.length > 0 && `Attachments (in your mailbox): ${files.join(', ')}`,
  ]
    .filter(Boolean)
    .join('\n');
  const notify = mail.kind === 'auto' ? [] : await whoToNotify(workspaceId, contact.ownerId, [mailbox.ownerId]);
  const name = [contact.firstName, contact.lastName].filter(Boolean).join(' ');

  try {
    await prisma.$transaction([
      // First, so a second server reading the same mailbox stops here.
      prisma.inboundEmail.create({ data: { workspaceId, senderId: mailbox.id, contactId: mail.contactId, messageKey, receivedAt: mail.receivedAt } }),
      prisma.activity.create({
        data: { workspaceId, type: 'EMAIL', subject: TITLES[mail.kind], body, contactId: mail.contactId, completedAt: mail.receivedAt },
      }),
      ...(notify.length
        ? [
            prisma.notification.createMany({
              data: notify.map((userId) => ({
                workspaceId,
                userId,
                contactId: mail.contactId,
                title: `${name} ${mail.kind === 'reply' ? 'replied to your email' : 'sent you an email'}`.slice(0, 200),
                body: (text || mail.subject).replace(/\s+/g, ' ').slice(0, 200),
              })),
            }),
          ]
        : []),
      // They wrote back: no more automatic emails, and the campaign they answered counts the reply.
      ...(mail.kind === 'auto'
        ? []
        : [
            prisma.campaignEnrollment.updateMany({
              where: {
                contactId: mail.contactId,
                OR: [{ status: 'ACTIVE' }, { status: 'COMPLETED', campaignId: { in: mail.campaignIds } }],
              },
              data: { status: 'REPLIED', nextRunAt: null },
            }),
          ]),
    ]);
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') return false;
    throw err;
  }
  if (mail.kind === 'reply') await leadEvent('REPLIED', workspaceId, mail.contactId);
  return true;
}

/** Check every mailbox that has reading replies switched on, every two minutes. */
export function startReplyReader() {
  if (!env.WORKER_ENABLED) return () => {};
  let running = false;
  let timer: NodeJS.Timeout | undefined;
  const tick = async () => {
    if (running) return;
    running = true;
    try {
      const boxes = await prisma.senderAccount.findMany({
        where: { active: true, passwordEnc: { not: null }, OR: [{ inbox: null }, { inbox: { enabled: true } }] },
        select: { id: true, host: true, inbox: { select: { host: true } } },
      });
      await Promise.all(
        boxes
          .filter((b) => !isMicrosoft(b.inbox?.host || b.host))
          .map((b) => checkMailbox(b.id).catch((err) => logger.warn({ mailbox: b.id, err: explain(err) }, 'Could not check a mailbox for replies'))),
      );
    } catch (err) {
      if (tablesMissing(err)) {
        logger.warn('Email replies are off until the database is updated: npm run db:deploy, then restart');
        clearInterval(timer);
      } else logger.error({ err }, 'Checking mailboxes failed');
    } finally {
      running = false;
    }
  };
  timer = setInterval(() => void tick(), CHECK_EVERY_MS);
  const first = setTimeout(() => void tick(), 5000);
  return () => {
    clearInterval(timer);
    clearTimeout(first);
  };
}
