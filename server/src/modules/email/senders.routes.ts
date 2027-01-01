import { Router } from 'express';
import type { SenderAccount } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { idParam, optionalText, parse } from '../../lib/validate.js';
import { AppError, notFound } from '../../lib/errors.js';
import { encrypt } from '../../lib/crypto.js';
import { forbidden, resolveOwner, userSummary, visibleMailboxes } from '../../lib/access.js';
import { currentUser, type AuthUser } from '../../middleware/auth.js';
import { createTransport, sendEmail } from '../../services/mailer.js';
import { buildEmail } from '../../services/render.js';
import { checkMailbox, inboxStatus, usualImapHost } from '../../services/reply-reader.js';
import { tablesMissing } from '../../services/notifications.js';

/** Sending accounts: the SMTP mailboxes campaign emails go out from. Passwords are stored encrypted and never returned. */
const router = Router();

const senderBody = z.object({
  label: z.string().trim().min(1).max(100),
  fromName: z.string().trim().min(1).max(100),
  fromEmail: z.string().trim().toLowerCase().email().max(191),
  replyTo: optionalText(191).pipe(z.string().email().nullish()),
  host: z.string().trim().min(1).max(191),
  port: z.coerce.number().int().min(1).max(65535),
  secure: z.boolean().default(false),
  username: optionalText(191),
  /** Leave out to keep the saved password; "" clears it. */
  password: z.string().max(500).optional(),
  dailyLimit: z.coerce.number().int().min(1).max(5000).default(200),
  active: z.boolean().optional(),
  ownerId: z.string().max(50).nullish(),
});

const include = { owner: userSummary } as const;
type Row = SenderAccount & { owner: { id: string; name: string; email: string } | null };

const serialize = ({ passwordEnc, ...s }: Row, sentToday = 0) => ({ ...s, hasPassword: Boolean(passwordEnc), sentToday });

async function sentTodayBySender(ids: string[]) {
  const dayStart = new Date();
  dayStart.setHours(0, 0, 0, 0);
  const rows = await prisma.emailMessage.groupBy({
    by: ['senderId'],
    where: { senderId: { in: ids }, status: 'SENT', sentAt: { gte: dayStart } },
    _count: true,
  });
  return new Map(rows.map((r) => [r.senderId!, r._count]));
}

/** A mailbox this person may see and change. Someone else's looks like it doesn't exist. */
async function load(me: AuthUser, id: string) {
  const sender = await prisma.senderAccount.findFirst({ where: { AND: [{ id }, visibleMailboxes(me)] }, include });
  if (!sender) throw notFound('Sending account');
  return sender;
}

/** Only admins can connect a mailbox for someone else, share it, or hand it over. */
async function mailboxOwner(me: AuthUser, requested: string | null | undefined, current: string | null) {
  if (requested === undefined || requested === current) return current;
  if (me.role !== 'ADMIN') throw forbidden('Only an admin can change who a mailbox belongs to');
  return (await resolveOwner(me, requested)) ?? null;
}

router.get('/', async (req, res) => {
  const me = currentUser(req);
  const rows = await prisma.senderAccount.findMany({ where: visibleMailboxes(me), include, orderBy: { createdAt: 'asc' } });
  const counts = await sentTodayBySender(rows.map((r) => r.id));
  res.json(rows.map((r) => serialize(r, counts.get(r.id))));
});

router.post('/', async (req, res) => {
  const me = currentUser(req);
  const { password, ownerId, ...body } = parse(senderBody, req.body);
  const owner = await mailboxOwner(me, ownerId, me.id);
  const sender = await prisma.senderAccount.create({
    data: { ...body, workspaceId: me.workspaceId, ownerId: owner, passwordEnc: password ? encrypt(password) : null },
    include,
  });
  res.status(201).json(serialize(sender));
});

router.patch('/:id', async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const existing = await load(me, id);
  const { password, ownerId, ...body } = parse(senderBody.partial(), req.body);
  const sender = await prisma.senderAccount.update({
    where: { id },
    data: {
      ...body,
      ...(ownerId !== undefined && { ownerId: await mailboxOwner(me, ownerId, existing.ownerId) }),
      ...(password !== undefined && { passwordEnc: password ? encrypt(password) : null }),
      // New settings need a new test.
      ...((body.host || body.port || body.username || password !== undefined) && { lastTestedAt: null, lastError: null }),
    },
    include,
  });
  res.json(serialize(sender));
});

router.delete('/:id', async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  await load(me, id);
  const running = await prisma.campaign.count({ where: { senderId: id, status: 'ACTIVE' } });
  if (running) throw new AppError(422, 'A running campaign sends from this account. Pause it or pick another account first.', 'IN_USE');
  await prisma.senderAccount.delete({ where: { id } });
  res.status(204).end();
});

/** Check the SMTP login, and optionally send a test email. */
router.post('/:id/test', async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const { to } = parse(z.object({ to: z.string().trim().email().optional() }), req.body ?? {});
  const sender = await load(me, id);
  try {
    const transport = createTransport(sender);
    await transport.verify();
    transport.close();
    if (to) {
      const email = buildEmail(
        `Hi,\n\nThis is a test email from ${sender.label} in your CRM. If you can read this, sending works.\n\n${sender.fromName}`,
        `test-${Date.now()}`,
      );
      await sendEmail(sender, { to, subject: `Test email from ${sender.label}`, html: email.html, text: email.text });
    }
  } catch (err) {
    const message = (err instanceof Error ? err.message : String(err)).slice(0, 480);
    await prisma.senderAccount.update({ where: { id }, data: { lastError: message } });
    throw new AppError(422, `Connection failed: ${message}`, 'SMTP_FAILED');
  }
  const updated = await prisma.senderAccount.update({
    where: { id },
    data: { lastTestedAt: new Date(), lastError: null },
    include,
  });
  res.json(serialize(updated));
});

/** Reading replies: how it stands for every mailbox this person can see. `null` until the database has the tables for it. */
router.get('/replies', async (req, res) => {
  const me = currentUser(req);
  try {
    const rows = await prisma.senderAccount.findMany({ where: visibleMailboxes(me), include: { inbox: true } });
    res.json(Object.fromEntries(rows.map((r) => [r.id, inboxStatus(r)])));
  } catch (err) {
    if (!tablesMissing(err)) throw err;
    res.json(null);
  }
});

router.put('/:id/replies', async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const sender = await load(me, id);
  const { enabled, host, port } = parse(
    z.object({ enabled: z.boolean(), host: z.string().trim().min(1, 'Enter the incoming mail server').max(191), port: z.coerce.number().int().min(1).max(65535) }),
    req.body,
  );
  const data = { enabled, host: host === usualImapHost(sender.host) ? null : host, port, lastError: null };
  const existing = await prisma.mailboxInbox.findUnique({ where: { senderId: id } });
  const moved = existing && (existing.host !== data.host || existing.port !== port);
  await prisma.mailboxInbox.upsert({
    where: { senderId: id },
    create: { senderId: id, ...data },
    // Another server numbers its emails differently.
    update: { ...data, ...(moved && { lastUid: null, uidValidity: null }) },
  });
  res.status(204).end();
});

router.post('/:id/replies/check', async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  await load(me, id);
  try {
    res.json({ saved: await checkMailbox(id) });
  } catch (err) {
    if (tablesMissing(err)) throw err;
    throw new AppError(422, err instanceof Error ? err.message : String(err), 'IMAP_FAILED');
  }
});

export default router;
