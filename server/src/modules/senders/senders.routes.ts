import { Router } from 'express';
import type { SenderAccount } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { encrypt } from '../../lib/crypto.js';
import { idParam, parse } from '../../lib/validate.js';
import { AppError, notFound } from '../../lib/errors.js';
import { userId } from '../../middleware/auth.js';
import { createSenderTransport, sendMail } from '../../services/mailer.js';

const router = Router();

const PROVIDERS = ['gmail', 'outlook', 'zoho', 'sendgrid', 'ses', 'mailgun', 'brevo', 'postmark', 'smtp'] as const;

const senderBody = z.object({
  label: z.string().trim().min(1).max(100),
  provider: z.enum(PROVIDERS),
  fromName: z.string().trim().min(1).max(100),
  fromEmail: z.string().trim().toLowerCase().email(),
  replyTo: z
    .string()
    .trim()
    .toLowerCase()
    .email()
    .nullish()
    .or(z.literal('').transform(() => null)),
  host: z.string().trim().min(1).max(191),
  port: z.coerce.number().int().min(1).max(65535),
  secure: z.boolean(),
  username: z
    .string()
    .trim()
    .max(191)
    .nullish()
    .transform((v) => (v ? v : null)),
  /** Omit on update to keep the saved password. */
  password: z.string().max(1000).optional(),
});

/** Never expose the encrypted secret; just say whether one is stored. */
const serialize = ({ passwordEnc, ...s }: SenderAccount) => ({ ...s, hasPassword: Boolean(passwordEnc) });

async function getOwned(uid: string, id: string) {
  const s = await prisma.senderAccount.findFirst({ where: { id, userId: uid } });
  if (!s) throw notFound('Sender');
  return s;
}

/** Friendlier messages for the SMTP errors people actually hit. */
function explainSmtpError(err: unknown): string {
  const e = err as { message?: string; code?: string; responseCode?: number };
  const msg = e.message ?? String(err);
  if (e.code === 'EAUTH' || e.responseCode === 535)
    return `Authentication failed. Check the username and password. For Gmail/Outlook use an app password, not your normal password. (${msg})`;
  if (e.code === 'ESOCKET' || e.code === 'ECONNECTION' || e.code === 'ETIMEDOUT')
    return `Could not connect to the SMTP server. Check host, port and the SSL setting (port 465 = SSL on, 587 = SSL off/STARTTLS). (${msg})`;
  return msg;
}

async function verifySender(sender: SenderAccount) {
  const transport = createSenderTransport(sender, false);
  try {
    await transport.verify();
    return prisma.senderAccount.update({
      where: { id: sender.id },
      data: { status: 'VERIFIED', verifiedAt: new Date(), lastError: null },
    });
  } catch (err) {
    return prisma.senderAccount.update({
      where: { id: sender.id },
      data: { status: 'FAILED', lastError: explainSmtpError(err).slice(0, 2000) },
    });
  } finally {
    transport.close();
  }
}

router.get('/', async (req, res) => {
  const senders = await prisma.senderAccount.findMany({
    where: { userId: userId(req) },
    orderBy: [{ isDefault: 'desc' }, { createdAt: 'asc' }],
  });
  res.json(senders.map(serialize));
});

router.post('/', async (req, res) => {
  const uid = userId(req);
  const { password, ...body } = parse(senderBody, req.body);
  const isFirst = (await prisma.senderAccount.count({ where: { userId: uid } })) === 0;
  const created = await prisma.senderAccount.create({
    data: { ...body, userId: uid, isDefault: isFirst, passwordEnc: password ? encrypt(password) : null },
  });
  // Check the connection straight away so the UI can show the result.
  res.status(201).json(serialize(await verifySender(created)));
});

router.patch('/:id', async (req, res) => {
  const uid = userId(req);
  const { id } = parse(idParam, req.params);
  const { password, ...body } = parse(senderBody.partial(), req.body);
  await getOwned(uid, id);
  const updated = await prisma.senderAccount.update({
    where: { id },
    data: {
      ...body,
      ...(password !== undefined && password !== '' ? { passwordEnc: encrypt(password) } : {}),
      status: 'UNVERIFIED',
    },
  });
  res.json(serialize(await verifySender(updated)));
});

router.post('/:id/verify', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const sender = await getOwned(userId(req), id);
  res.json(serialize(await verifySender(sender)));
});

router.post('/:id/default', async (req, res) => {
  const uid = userId(req);
  const { id } = parse(idParam, req.params);
  await getOwned(uid, id);
  await prisma.$transaction([
    prisma.senderAccount.updateMany({ where: { userId: uid }, data: { isDefault: false } }),
    prisma.senderAccount.update({ where: { id }, data: { isDefault: true } }),
  ]);
  res.json(serialize(await getOwned(uid, id)));
});

router.post('/:id/test', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { to } = parse(z.object({ to: z.string().trim().toLowerCase().email() }), req.body);
  const sender = await getOwned(userId(req), id);
  try {
    await sendMail(
      {
        to,
        subject: `Test email from ${sender.label}`,
        text: `This is a test email sent from your "${sender.label}" sender (${sender.fromEmail}). If you can read this, the connection works.`,
        html: `<p>This is a test email sent from your <strong>${sender.label}</strong> sender (${sender.fromEmail}).</p><p>If you can read this, the connection works. ✅</p>`,
      },
      sender,
    );
  } catch (err) {
    throw new AppError(502, explainSmtpError(err), 'SMTP_ERROR');
  }
  res.json({ ok: true });
});

router.delete('/:id', async (req, res) => {
  const uid = userId(req);
  const { id } = parse(idParam, req.params);
  const sender = await getOwned(uid, id);
  await prisma.senderAccount.delete({ where: { id } });
  if (sender.isDefault) {
    const next = await prisma.senderAccount.findFirst({ where: { userId: uid }, orderBy: { createdAt: 'asc' } });
    if (next) await prisma.senderAccount.update({ where: { id: next.id }, data: { isDefault: true } });
  }
  res.status(204).end();
});

export default router;
