import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { idParam, parse } from '../../lib/validate.js';
import { notFound } from '../../lib/errors.js';
import { userId } from '../../middleware/auth.js';

const router = Router();

router.get('/', async (req, res) => {
  const tags = await prisma.tag.findMany({
    where: { userId: userId(req) },
    orderBy: { name: 'asc' },
    include: { _count: { select: { contacts: true } } },
  });
  res.json(tags.map(({ _count, ...t }) => ({ ...t, contactCount: _count.contacts })));
});

router.post('/', async (req, res) => {
  const { name } = parse(z.object({ name: z.string().trim().min(1).max(50) }), req.body);
  const tag = await prisma.tag.create({ data: { userId: userId(req), name } });
  res.status(201).json({ ...tag, contactCount: 0 });
});

router.delete('/:id', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { count } = await prisma.tag.deleteMany({ where: { id, userId: userId(req) } });
  if (!count) throw notFound('Tag');
  res.status(204).end();
});

export default router;
