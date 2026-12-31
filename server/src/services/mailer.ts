import nodemailer, { type Transporter } from 'nodemailer';
import type { SenderAccount } from '@prisma/client';
import { decrypt } from '../lib/crypto.js';

type SmtpSettings = Pick<SenderAccount, 'host' | 'port' | 'secure' | 'username' | 'passwordEnc'>;

/** One pooled connection per mailbox, rebuilt when the mailbox's settings change. */
const pool = new Map<string, { version: number; transporter: Transporter }>();

export function createTransport(sender: SmtpSettings, pooled = false): Transporter {
  return nodemailer.createTransport({
    host: sender.host,
    port: sender.port,
    secure: sender.secure,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    ...(pooled ? { pool: true, maxConnections: 2 } : {}),
    auth: sender.username ? { user: sender.username, pass: sender.passwordEnc ? decrypt(sender.passwordEnc) : '' } : undefined,
  });
}

export function transportFor(sender: SenderAccount): Transporter {
  const version = sender.updatedAt.getTime();
  const cached = pool.get(sender.id);
  if (cached?.version === version) return cached.transporter;
  cached?.transporter.close();
  const transporter = createTransport(sender, true);
  pool.set(sender.id, { version, transporter });
  return transporter;
}

/** Sent emails carry their id in the Message-ID, so an answer to them can be recognised (reply-reader.ts). */
const messageIdFor = (id: string, fromEmail: string) => `<crm-${id}@${fromEmail.split('@')[1] ?? 'crm.local'}>`;
export const CRM_MESSAGE_ID = /<crm-([a-z0-9]{20,40})@/gi;

export interface OutgoingEmail {
  /** Id of the EmailMessage record. */
  recordId?: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  unsubscribeUrl?: string;
  attachments?: { filename: string; content: Buffer; contentType: string; cid?: string }[];
}

export async function sendEmail(sender: SenderAccount, mail: OutgoingEmail) {
  return transportFor(sender).sendMail({
    from: { name: sender.fromName, address: sender.fromEmail },
    ...(sender.replyTo ? { replyTo: sender.replyTo } : {}),
    ...(mail.recordId ? { messageId: messageIdFor(mail.recordId, sender.fromEmail) } : {}),
    to: mail.to,
    subject: mail.subject,
    html: mail.html,
    text: mail.text,
    ...(mail.attachments?.length ? { attachments: mail.attachments } : {}),
    ...(mail.unsubscribeUrl
      ? {
          headers: {
            'List-Unsubscribe': `<${mail.unsubscribeUrl}>`,
            'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
          },
        }
      : {}),
  });
}
