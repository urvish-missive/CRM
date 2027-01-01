import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { idParam, parse } from '../../lib/validate.js';
import { notFound } from '../../lib/errors.js';
import { currentUser } from '../../middleware/auth.js';
import { tablesMissing } from '../../services/notifications.js';

/** The bell shows this many; older ones count in the total. */
const SHOWN = 100;

/** The signed-in person's own notifications. */
const router = Router();

router.get('/', async (req, res) => {
  const me = currentUser(req);
  try {
    const [total, unread, items] = await Promise.all([
      prisma.notification.count({ where: { userId: me.id } }),
      prisma.notification.count({ where: { userId: me.id, readAt: null } }),
      prisma.notification.findMany({
        where: { userId: me.id },
        select: { id: true, contactId: true, title: true, body: true, readAt: true, createdAt: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: SHOWN,
      }),
    ]);
    res.json({ total, unread, items });
  } catch (err) {
    // The bell is on every page: before the database update it is just empty.
    if (!tablesMissing(err)) throw err;
    res.json({ total: 0, unread: 0, items: [] });
  }
});

/** Mark one, those of one contact, or all as read. */
router.post('/read', async (req, res) => {
  const me = currentUser(req);
  const { id, contactId } = parse(z.object({ id: z.string().max(50).optional(), contactId: z.string().max(50).optional() }), req.body ?? {});
  const { count } = await prisma.notification.updateMany({
    where: { userId: me.id, readAt: null, ...(id && { id }), ...(contactId && { contactId }) },
    data: { readAt: new Date() },
  });
  res.json({ count });
});

/** Delete one. The reply itself stays on the contact's timeline. */
router.delete('/:id', async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const { count } = await prisma.notification.deleteMany({ where: { id, userId: me.id } });
  if (!count) throw notFound('Notification');
  res.status(204).end();
});

export default router;
