import express, { Router } from 'express';
import { prisma } from '../../lib/prisma.js';
import { logger } from '../../lib/logger.js';
import { leadEvent } from '../../services/automations.js';
import { verify } from '../../services/tracking.js';

/** Public endpoints reached from inside sent emails: open pixel, click redirect, unsubscribe. */
const router = Router();
const PIXEL = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');
const ID = /^[a-z0-9]{10,40}$/i;

/** Set openedAt or clickedAt if it is still empty. True only for the first one, even when two arrive together. */
async function first(id: string, field: 'openedAt' | 'clickedAt') {
  const set = await prisma.emailMessage.updateMany({ where: { id, [field]: null }, data: { [field]: new Date() } });
  return set.count === 1;
}

router.get('/o/:file', async (req, res) => {
  const id = req.params.file.replace(/\.gif$/, '');
  res.set({ 'Content-Type': 'image/gif', 'Cache-Control': 'no-store, max-age=0' }).end(PIXEL);
  if (!ID.test(id)) return;
  try {
    const msg = await prisma.emailMessage.findUnique({ where: { id }, select: { workspaceId: true, contactId: true } });
    if (!msg) return;
    await prisma.emailMessage.update({ where: { id }, data: { openCount: { increment: 1 } } });
    if (await first(id, 'openedAt')) await leadEvent('EMAIL_OPENED', msg.workspaceId, msg.contactId);
  } catch (err) {
    logger.warn({ err }, 'Open tracking failed');
  }
});

router.get('/c/:id', async (req, res) => {
  const { id } = req.params;
  const url = typeof req.query.u === 'string' ? req.query.u : '';
  if (!ID.test(id) || !/^https?:\/\//i.test(url) || !verify(`c:${id}:${url}`, req.query.s)) {
    res.status(400).send('Invalid link');
    return;
  }
  res.redirect(302, url);
  try {
    const msg = await prisma.emailMessage.findUnique({ where: { id }, select: { workspaceId: true, contactId: true } });
    if (!msg) return;
    await prisma.emailMessage.update({ where: { id }, data: { clickCount: { increment: 1 } } });
    // A click proves the email was opened, even when images were blocked.
    if (await first(id, 'openedAt')) await leadEvent('EMAIL_OPENED', msg.workspaceId, msg.contactId);
    if (await first(id, 'clickedAt')) await leadEvent('EMAIL_CLICKED', msg.workspaceId, msg.contactId);
  } catch (err) {
    logger.warn({ err }, 'Click tracking failed');
  }
});

const page = (title: string, body: string) => `<!doctype html><html><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head>
<body style="font-family:Arial,Helvetica,sans-serif;max-width:480px;margin:80px auto;padding:0 20px;color:#1f2937;text-align:center">${body}</body></html>`;

async function unsubscribe(id: string) {
  const msg = await prisma.emailMessage.findUnique({ where: { id }, select: { contactId: true } });
  if (!msg) return false;
  await prisma.$transaction([
    prisma.contact.update({ where: { id: msg.contactId }, data: { unsubscribedAt: new Date() } }),
    prisma.campaignEnrollment.updateMany({
      where: { contactId: msg.contactId, status: 'ACTIVE' },
      data: { status: 'UNSUBSCRIBED', nextRunAt: null },
    }),
  ]);
  return true;
}

/** Shows a confirm button: link scanners in mail servers open GET links, so only the POST unsubscribes. */
router.get('/u/:id', (req, res) => {
  const { id } = req.params;
  if (!ID.test(id) || !verify(`u:${id}`, req.query.s)) {
    res.status(400).send(page('Invalid link', '<p>This unsubscribe link is not valid.</p>'));
    return;
  }
  res.send(
    page(
      'Unsubscribe',
      `<h2 style="font-weight:600">Unsubscribe?</h2><p>You won't receive any more emails from us.</p>
<form method="post"><button style="background:#0f766e;color:#fff;border:0;border-radius:8px;padding:10px 20px;font-size:15px;cursor:pointer">Unsubscribe</button></form>`,
    ),
  );
});

/** The form button, and one-click unsubscribe from mail apps (List-Unsubscribe-Post). */
router.post('/u/:id', express.urlencoded({ extended: false }), async (req, res) => {
  const { id } = req.params;
  if (!ID.test(id) || !verify(`u:${id}`, req.query.s)) {
    res.status(400).send(page('Invalid link', '<p>This unsubscribe link is not valid.</p>'));
    return;
  }
  await unsubscribe(id);
  res.send(page('Unsubscribed', '<h2 style="font-weight:600">You are unsubscribed</h2><p>You won\'t receive any more emails from us.</p>'));
});

export default router;
