import nodemailer, { type SendMailOptions, type Transporter } from 'nodemailer';
import type { SenderAccount } from '@prisma/client';
import { env } from '../config/env.js';
import { decrypt } from '../lib/crypto.js';

let defaultTransporter: Transporter | null = null;
/** One pooled transport per connected sender account, rebuilt when the account is edited. */
const senderTransports = new Map<string, { version: number; transporter: Transporter }>();

function getDefaultTransporter(): Transporter {
  if (!defaultTransporter) {
    defaultTransporter = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      pool: true,
      maxConnections: 5,
      auth: env.SMTP_USER ? { user: env.SMTP_USER, pass: env.SMTP_PASS ?? '' } : undefined,
    });
  }
  return defaultTransporter;
}

type SmtpSettings = Pick<SenderAccount, 'host' | 'port' | 'secure' | 'username' | 'passwordEnc'>;

export function createSenderTransport(sender: SmtpSettings, pooled = true): Transporter {
  const base = {
    host: sender.host,
    port: sender.port,
    secure: sender.secure,
    connectionTimeout: 15_000,
    greetingTimeout: 15_000,
    auth: sender.username
      ? { user: sender.username, pass: sender.passwordEnc ? decrypt(sender.passwordEnc) : '' }
      : undefined,
  };
  return pooled
    ? nodemailer.createTransport({ ...base, pool: true, maxConnections: 3 })
    : nodemailer.createTransport(base);
}

export function getTransporter(sender?: SenderAccount | null): Transporter {
  if (!sender) return getDefaultTransporter();
  const version = sender.updatedAt.getTime();
  const cached = senderTransports.get(sender.id);
  if (cached && cached.version === version) return cached.transporter;
  cached?.transporter.close();
  const transporter = createSenderTransport(sender);
  senderTransports.set(sender.id, { version, transporter });
  return transporter;
}

/** From address for a message: campaign override > connected sender account > env default. */
export function resolveFrom(sender?: SenderAccount | null, overrideName?: string | null, overrideEmail?: string | null) {
  return {
    name: overrideName || sender?.fromName || env.MAIL_FROM_NAME,
    address: overrideEmail || sender?.fromEmail || env.MAIL_FROM_EMAIL,
  };
}

export async function sendMail(options: SendMailOptions, sender?: SenderAccount | null) {
  return getTransporter(sender).sendMail({
    from: resolveFrom(sender),
    ...(sender?.replyTo ? { replyTo: sender.replyTo } : {}),
    ...options,
  });
}
