import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { parse } from '../../lib/validate.js';
import { currentUser } from '../../middleware/auth.js';
import { tablesMissing } from '../../services/notifications.js';

/** The signed-in person's own notifications. */
const router = Router();

router.get('/', async (req, res) => {
  const me = currentUser(req);
  try {
    const [unread, items] = await Promise.all([
      prisma.notification.count({ where: { userId: me.id, readAt: null } }),
      prisma.notification.findMany({
        where: { userId: me.id },
        select: { id: true, contactId: true, title: true, body: true, readAt: true, createdAt: true },
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        take: 30,
      }),
    ]);
    res.json({ unread, items });
  } catch (err) {
    // The bell is on every page: before the database update it is just empty.
    if (!tablesMissing(err)) throw err;
    res.json({ unread: 0, items: [] });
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

export default router;
