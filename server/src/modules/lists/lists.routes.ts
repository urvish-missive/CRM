import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { idParam, parse } from '../../lib/validate.js';
import { notFound } from '../../lib/errors.js';
import { userId } from '../../middleware/auth.js';
import { addContactsToList, assertListOwned } from '../contacts/contacts.service.js';

const router = Router();

const listBody = z.object({
  name: z.string().trim().min(1).max(120),
  description: z
    .string()
    .trim()
    .max(2000)
    .nullish()
    .transform((v) => (v ? v : null)),
});

const membersBody = z.object({ contactIds: z.array(z.string().min(1)).min(1).max(1000) });

async function withCounts(uid: string, id?: string) {
  const lists = await prisma.list.findMany({
    where: { userId: uid, ...(id ? { id } : {}) },
    orderBy: { createdAt: 'desc' },
    include: { _count: { select: { members: true } } },
  });
  const subscribed = await prisma.listMember.groupBy({
    by: ['listId'],
    where: { listId: { in: lists.map((l) => l.id) }, contact: { status: 'SUBSCRIBED' } },
    _count: { _all: true },
  });
  const subMap = new Map(subscribed.map((s) => [s.listId, s._count._all]));
  return lists.map(({ _count, ...l }) => ({
    ...l,
    memberCount: _count.members,
    subscribedCount: subMap.get(l.id) ?? 0,
  }));
}

router.get('/', async (req, res) => {
  res.json(await withCounts(userId(req)));
});

router.get('/:id', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const [list] = await withCounts(userId(req), id);
  if (!list) throw notFound('List');
  res.json(list);
});

router.post('/', async (req, res) => {
  const uid = userId(req);
  const body = parse(listBody, req.body);
  const list = await prisma.list.create({ data: { ...body, userId: uid } });
  res.status(201).json({ ...list, memberCount: 0, subscribedCount: 0 });
});

router.patch('/:id', async (req, res) => {
  const uid = userId(req);
  const { id } = parse(idParam, req.params);
  const body = parse(listBody.partial(), req.body);
  await assertListOwned(uid, id);
  await prisma.list.update({ where: { id }, data: body });
  const [list] = await withCounts(uid, id);
  res.json(list);
});

router.delete('/:id', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const { count } = await prisma.list.deleteMany({ where: { id, userId: userId(req) } });
  if (!count) throw notFound('List');
  res.status(204).end();
});

router.post('/:id/members', async (req, res) => {
  const uid = userId(req);
  const { id } = parse(idParam, req.params);
  const { contactIds } = parse(membersBody, req.body);
  const added = await addContactsToList(uid, id, contactIds);
  res.json({ added });
});

router.delete('/:id/members', async (req, res) => {
  const uid = userId(req);
  const { id } = parse(idParam, req.params);
  const { contactIds } = parse(membersBody, req.body);
  await assertListOwned(uid, id);
  const { count } = await prisma.listMember.deleteMany({ where: { listId: id, contactId: { in: contactIds } } });
  res.json({ removed: count });
});

export default router;
