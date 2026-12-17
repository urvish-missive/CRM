import { Router } from 'express';
import { MessageStatus, type Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { idParam, pageMeta, paginate, paginationQuery, parse } from '../../lib/validate.js';
import { conflict, notFound } from '../../lib/errors.js';
import { userId } from '../../middleware/auth.js';
import { enqueueSend } from '../../queues/index.js';

const router = Router();

const listQuery = paginationQuery.extend({
  status: z.nativeEnum(MessageStatus).optional(),
  campaignId: z.string().optional(),
  automationId: z.string().optional(),
  contactId: z.string().optional(),
  engagement: z.enum(['opened', 'clicked']).optional(),
});

router.get('/', async (req, res) => {
  const uid = userId(req);
  const q = parse(listQuery, req.query);
  const where: Prisma.EmailMessageWhereInput = {
    userId: uid,
    ...(q.status && { status: q.status }),
    ...(q.campaignId && { campaignId: q.campaignId }),
    ...(q.automationId && { automationId: q.automationId }),
    ...(q.contactId && { contactId: q.contactId }),
    ...(q.engagement === 'opened' && { openedAt: { not: null } }),
    ...(q.engagement === 'clicked' && { clickedAt: { not: null } }),
    ...(q.search && { OR: [{ toEmail: { contains: q.search } }, { subject: { contains: q.search } }] }),
  };
  const [total, rows] = await prisma.$transaction([
    prisma.emailMessage.count({ where }),
    prisma.emailMessage.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      include: {
        campaign: { select: { id: true, name: true } },
        automation: { select: { id: true, name: true } },
      },
      ...paginate(q.page, q.pageSize),
    }),
  ]);
  res.json({ data: rows, meta: pageMeta(q.page, q.pageSize, total) });
});

router.get('/:id', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const message = await prisma.emailMessage.findFirst({
    where: { id, userId: userId(req) },
    include: {
      campaign: { select: { id: true, name: true } },
      automation: { select: { id: true, name: true } },
      events: { orderBy: { createdAt: 'desc' }, take: 100 },
    },
  });
  if (!message) throw notFound('Message');
  res.json(message);
});

router.post('/:id/retry', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const message = await prisma.emailMessage.findFirst({ where: { id, userId: userId(req) } });
  if (!message) throw notFound('Message');
  if (message.status !== 'FAILED') throw conflict('Only failed messages can be retried');
  await prisma.emailMessage.update({ where: { id }, data: { status: 'QUEUED', error: null } });
  await enqueueSend([id], `retry${Date.now()}`);
  res.json({ ok: true });
});

export default router;
