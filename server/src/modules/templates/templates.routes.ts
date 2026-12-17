import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { idParam, parse } from '../../lib/validate.js';
import { AppError, notFound } from '../../lib/errors.js';
import { userId } from '../../middleware/auth.js';
import { renderEmail, SAMPLE_CONTACT, type RenderContact } from '../../services/render.js';
import { resolveFrom, sendMail } from '../../services/mailer.js';
import { resolveSenderId } from '../../services/senders.js';
import { DEFAULT_TEMPLATES } from '../../services/default-templates.js';
import { attachmentRelation, attachmentSelect, mailAttachments } from '../../services/attachments.js';

const router = Router();

const templateBody = z.object({
  name: z.string().trim().min(1).max(120),
  subject: z.string().trim().min(1).max(500),
  html: z.string().min(1).max(2_000_000),
  /** Uploaded files sent with every email that uses this template. */
  attachmentIds: z.array(z.string().max(50)).max(10).optional(),
});

const previewBody = z.object({
  subject: z.string().max(500).default(''),
  html: z.string().max(2_000_000).default(''),
  previewText: z.string().max(255).nullish(),
  /** Render with a real contact's data instead of the sample contact. */
  contactId: z.string().nullish(),
  senderId: z.string().nullish(),
});

const testBody = z.object({ to: z.string().trim().toLowerCase().email() });

export function safeRender(
  input: { subject: string; html: string; previewText?: string | null },
  contact: RenderContact = SAMPLE_CONTACT,
) {
  try {
    return renderEmail({ ...input, contact });
  } catch (err) {
    throw new AppError(422, `Template error: ${(err as Error).message}`, 'TEMPLATE_ERROR');
  }
}

export async function sendTestEmail(
  to: string,
  input: { subject: string; html: string; previewText?: string | null },
  senderId?: string | null,
  attachmentIds: string[] = [],
) {
  const rendered = safeRender(input);
  const sender = senderId ? await prisma.senderAccount.findUnique({ where: { id: senderId } }) : null;
  const files = attachmentIds.length ? await prisma.attachment.findMany({ where: { id: { in: attachmentIds } } }) : [];
  try {
    await sendMail(
      {
        to,
        subject: `[TEST] ${rendered.subject}`,
        html: rendered.html,
        text: rendered.text,
        attachments: mailAttachments(files),
      },
      sender,
    );
  } catch (err) {
    throw new AppError(502, `Could not send: ${(err as Error).message}`, 'SMTP_ERROR');
  }
}

async function getOwned(uid: string, id: string) {
  const t = await prisma.template.findFirst({ where: { id, userId: uid }, include: { attachments: attachmentSelect } });
  if (!t) throw notFound('Template');
  return t;
}

router.get('/', async (req, res) => {
  const templates = await prisma.template.findMany({
    where: { userId: userId(req) },
    orderBy: { updatedAt: 'desc' },
    include: { attachments: attachmentSelect },
  });
  res.json(templates);
});

router.post('/preview', async (req, res) => {
  const uid = userId(req);
  const { contactId, senderId, ...body } = parse(previewBody, req.body);
  const contact = contactId ? await prisma.contact.findFirst({ where: { id: contactId, userId: uid } }) : null;
  const resolvedSender = await resolveSenderId(uid, senderId);
  const sender = resolvedSender ? await prisma.senderAccount.findUnique({ where: { id: resolvedSender } }) : null;
  const target = contact ?? SAMPLE_CONTACT;
  const { subject, html } = safeRender(body, target);
  const name = [target.firstName, target.lastName].filter(Boolean).join(' ');
  res.json({
    subject,
    html,
    from: resolveFrom(sender),
    to: { name, email: target.email },
    isSample: !contact,
  });
});

// Built-in starter templates (registered before /:id so "library" is not read as an id).
// Rendered once with the sample contact so the gallery shows real names instead of {{firstName}}.
let libraryCache: (typeof DEFAULT_TEMPLATES[number] & { previewHtml: string; previewSubject: string })[] | null = null;
router.get('/library', (_req, res) => {
  libraryCache ??= DEFAULT_TEMPLATES.map((t) => {
    const r = safeRender({ subject: t.subject, html: t.html, previewText: t.previewText });
    return { ...t, previewHtml: r.html, previewSubject: r.subject };
  });
  res.json(libraryCache);
});

router.post('/library/:key/use', async (req, res) => {
  const tpl = DEFAULT_TEMPLATES.find((t) => t.key === req.params.key);
  if (!tpl) throw notFound('Library template');
  const created = await prisma.template.create({
    data: { userId: userId(req), name: tpl.name, subject: tpl.subject, html: tpl.html },
  });
  res.status(201).json(created);
});

router.get('/:id', async (req, res) => {
  const { id } = parse(idParam, req.params);
  res.json(await getOwned(userId(req), id));
});

router.post('/', async (req, res) => {
  const uid = userId(req);
  const { attachmentIds, ...body } = parse(templateBody, req.body);
  safeRender(body); // reject templates that don't compile
  const attachments = await attachmentRelation(uid, attachmentIds);
  const t = await prisma.template.create({
    data: { ...body, userId: uid, ...(attachments && { attachments: { connect: attachments } }) },
  });
  res.status(201).json(await getOwned(uid, t.id));
});

router.patch('/:id', async (req, res) => {
  const uid = userId(req);
  const { id } = parse(idParam, req.params);
  const { attachmentIds, ...body } = parse(templateBody.partial(), req.body);
  const current = await getOwned(uid, id);
  safeRender({ subject: body.subject ?? current.subject, html: body.html ?? current.html });
  const attachments = await attachmentRelation(uid, attachmentIds);
  await prisma.template.update({ where: { id }, data: { ...body, ...(attachments && { attachments: { set: attachments } }) } });
  res.json(await getOwned(uid, id));
});

router.post('/:id/duplicate', async (req, res) => {
  const uid = userId(req);
  const { id } = parse(idParam, req.params);
  const t = await getOwned(uid, id);
  const copy = await prisma.template.create({
    data: {
      userId: uid,
      name: `${t.name} (copy)`.slice(0, 120),
      subject: t.subject,
      html: t.html,
      attachments: { connect: t.attachments.map((a) => ({ id: a.id })) },
    },
  });
  res.status(201).json(copy);
});

router.delete('/:id', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { count } = await prisma.template.deleteMany({ where: { id, userId: userId(req) } });
  if (!count) throw notFound('Template');
  res.status(204).end();
});

router.post('/:id/test', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { to } = parse(testBody, req.body);
  const uid = userId(req);
  const t = await getOwned(uid, id);
  await sendTestEmail(to, t, await resolveSenderId(uid), t.attachments.map((a) => a.id));
  res.json({ ok: true });
});

export default router;
