import { Router, type Request } from 'express';
import type { EventType } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { logger } from '../../lib/logger.js';
import { verify } from '../../services/tracking.js';
import { cancelRunsForContacts } from '../contacts/contacts.service.js';

/** Public, unauthenticated endpoints hit from inside delivered emails. */
const router = Router();

const PIXEL = Buffer.from('R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7', 'base64');

/**
 * Record an open/click/unsubscribe with single-statement atomic updates (no read-then-write, no
 * multi-statement transaction), so an open pixel and a click arriving together cannot deadlock.
 */
async function recordEvent(messageId: string, type: EventType, req: Request, url?: string) {
  const now = new Date();
  if (type !== 'UNSUBSCRIBE') {
    const counted = await prisma.emailMessage.updateMany({
      where: { id: messageId },
      data: type === 'OPEN' ? { openCount: { increment: 1 } } : { clickCount: { increment: 1 } },
    });
    if (!counted.count) return false;
    // First-touch timestamps are only set once. A click also proves an open (images may be blocked).
    await prisma.emailMessage.updateMany({ where: { id: messageId, openedAt: null }, data: { openedAt: now } });
    if (type === 'CLICK') {
      await prisma.emailMessage.updateMany({ where: { id: messageId, clickedAt: null }, data: { clickedAt: now } });
    }
  }
  await prisma.emailEvent.create({
    data: { messageId, type, url, ip: req.ip?.slice(0, 64), userAgent: req.get('user-agent')?.slice(0, 500) },
  });
  return true;
}

router.get('/o/:file', (req, res) => {
  const messageId = req.params.file.replace(/\.gif$/i, '');
  recordEvent(messageId, 'OPEN', req).catch((err) => logger.warn({ err, messageId }, 'Open tracking failed'));
  res.set({
    'Content-Type': 'image/gif',
    'Content-Length': String(PIXEL.length),
    'Cache-Control': 'no-store, no-cache, must-revalidate, private',
  });
  res.end(PIXEL);
});

router.get('/c/:id', async (req, res) => {
  const { id } = req.params;
  const url = typeof req.query.u === 'string' ? req.query.u : '';
  const sig = typeof req.query.s === 'string' ? req.query.s : undefined;
  if (!url || !/^https?:\/\//i.test(url) || !verify(`c:${id}:${url}`, sig)) {
    res.status(400).type('text/plain').send('Invalid link');
    return;
  }
  recordEvent(id, 'CLICK', req, url).catch((err) => logger.warn({ err, id }, 'Click tracking failed'));
  res.redirect(302, url);
});

const page = (title: string, body: string) => `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title></head>
<body style="margin:0;background:#f1f5f9;font-family:-apple-system,Segoe UI,Roboto,Arial,sans-serif;color:#0f172a;">
<div style="max-width:440px;margin:80px auto;background:#fff;border-radius:16px;padding:40px;box-shadow:0 1px 3px rgba(0,0,0,.08);text-align:center;">
${body}
</div></body></html>`;

function checkUnsub(req: Request) {
  const sig = typeof req.query.s === 'string' ? req.query.s : undefined;
  return verify(`u:${req.params.id}`, sig);
}

router.get('/u/:id', async (req, res) => {
  if (!checkUnsub(req)) {
    res.status(400).send(page('Invalid link', '<h1 style="font-size:20px">This link is invalid or has expired.</h1>'));
    return;
  }
  const message = await prisma.emailMessage.findUnique({
    where: { id: req.params.id },
    select: { toEmail: true, contact: { select: { status: true } } },
  });
  if (!message) {
    res.status(404).send(page('Not found', '<h1 style="font-size:20px">We could not find this subscription.</h1>'));
    return;
  }
  if (message.contact.status === 'UNSUBSCRIBED') {
    res.send(page('Unsubscribed', `<h1 style="font-size:20px">You're already unsubscribed</h1><p style="color:#64748b">${message.toEmail} will not receive further emails.</p>`));
    return;
  }
  // Confirm with a POST so link scanners that prefetch GET URLs can't unsubscribe people.
  res.send(
    page(
      'Unsubscribe',
      `<h1 style="font-size:20px;margin:0 0 8px">Unsubscribe?</h1>
<p style="color:#64748b;margin:0 0 24px">${message.toEmail} will stop receiving our emails.</p>
<form method="post"><button type="submit" style="background:#0f766e;color:#fff;border:0;border-radius:8px;padding:12px 24px;font-size:15px;cursor:pointer">Unsubscribe</button></form>`,
    ),
  );
});

// Handles both the confirmation form and RFC 8058 one-click unsubscribe from mail clients.
router.post('/u/:id', async (req, res) => {
  if (!checkUnsub(req)) {
    res.status(400).send(page('Invalid link', '<h1 style="font-size:20px">This link is invalid or has expired.</h1>'));
    return;
  }
  const message = await prisma.emailMessage.findUnique({
    where: { id: req.params.id },
    select: { id: true, contactId: true, toEmail: true },
  });
  if (message) {
    await prisma.contact.updateMany({
      where: { id: message.contactId, status: 'SUBSCRIBED' },
      data: { status: 'UNSUBSCRIBED', unsubscribedAt: new Date() },
    });
    await cancelRunsForContacts([message.contactId]);
    await recordEvent(message.id, 'UNSUBSCRIBE', req);
  }
  res.send(
    page(
      'Unsubscribed',
      `<h1 style="font-size:20px;margin:0 0 8px">You've been unsubscribed</h1><p style="color:#64748b;margin:0">${message?.toEmail ?? 'This address'} will no longer receive these emails.</p>`,
    ),
  );
});

export default router;
