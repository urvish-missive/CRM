import { Router } from 'express';
import { Prisma, type StageKind } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import {
  idParam,
  optionalDate,
  optionalId,
  optionalText,
  pageMeta,
  paginate,
  paginationQuery,
  parse,
} from '../../lib/validate.js';
import { AppError, notFound } from '../../lib/errors.js';
import { assertCanEdit, assertLinks, resolveOwner, userSummary } from '../../lib/access.js';
import { currentUser } from '../../middleware/auth.js';

const router = Router();

const money = z.coerce.number().min(0).max(999_999_999_999);

const dealBody = z.object({
  title: z.string().trim().min(1, 'Title is required').max(150),
  value: money.default(0),
  stageId: z.string().min(1).max(50).optional(),
  expectedCloseDate: optionalDate,
  companyId: optionalId,
  contactId: optionalId,
  ownerId: optionalId,
  lostReason: optionalText(255),
  notes: optionalText(10000),
});

const updateBody = dealBody.partial().extend({ value: money.optional() });

const dealInclude = {
  owner: userSummary,
  stage: { select: { id: true, name: true, kind: true, probability: true, position: true } },
  company: { select: { id: true, name: true } },
  contact: { select: { id: true, firstName: true, lastName: true, email: true } },
} satisfies Prisma.DealInclude;

type DealRow = Prisma.DealGetPayload<{ include: typeof dealInclude }>;
const serialize = (d: DealRow) => ({ ...d, value: Number(d.value) });

const filterQuery = z.object({
  search: z
    .string()
    .trim()
    .max(200)
    .optional()
    .transform((v) => v || undefined),
  ownerId: z.string().optional(),
  companyId: z.string().optional(),
  contactId: z.string().optional(),
  stageId: z.string().optional(),
  status: z.enum(['open', 'won', 'lost', 'all']).default('all'),
});

function dealWhere(workspaceId: string, q: z.infer<typeof filterQuery>): Prisma.DealWhereInput {
  const kind: Record<string, StageKind | undefined> = { open: 'OPEN', won: 'WON', lost: 'LOST', all: undefined };
  return {
    workspaceId,
    ...(q.ownerId && { ownerId: q.ownerId === 'none' ? null : q.ownerId }),
    ...(q.companyId && { companyId: q.companyId }),
    ...(q.contactId && { contactId: q.contactId }),
    ...(q.stageId && { stageId: q.stageId }),
    ...(kind[q.status] && { stage: { kind: kind[q.status] } }),
    ...(q.search && {
      OR: [
        { title: { contains: q.search } },
        { company: { name: { contains: q.search } } },
        { contact: { firstName: { contains: q.search } } },
        { contact: { lastName: { contains: q.search } } },
      ],
    }),
  };
}

/** Table view: paged and sortable. */
router.get('/', async (req, res) => {
  const me = currentUser(req);
  const q = parse(
    paginationQuery.merge(filterQuery).extend({
      sort: z.enum(['createdAt', 'value', 'expectedCloseDate', 'title']).default('createdAt'),
      dir: z.enum(['asc', 'desc']).default('desc'),
    }),
    req.query,
  );
  const where = dealWhere(me.workspaceId, q);
  const [total, rows, sum] = await prisma.$transaction([
    prisma.deal.count({ where }),
    prisma.deal.findMany({
      where,
      include: dealInclude,
      orderBy: { [q.sort]: q.dir },
      ...paginate(q.page, q.pageSize),
    }),
    prisma.deal.aggregate({ where, _sum: { value: true } }),
  ]);
  res.json({
    data: rows.map(serialize),
    meta: { ...pageMeta(q.page, q.pageSize, total), totalValue: Number(sum._sum.value ?? 0) },
  });
});

/**
 * Board view: every stage with its deals. Closed columns only show deals closed in the
 * last 90 days so the board stays fast; the table view has the full history.
 */
router.get('/board', async (req, res) => {
  const me = currentUser(req);
  const q = parse(filterQuery.omit({ status: true, stageId: true }), req.query);
  const recent = new Date(Date.now() - 90 * 24 * 60 * 60 * 1000);
  const [stages, deals] = await Promise.all([
    prisma.stage.findMany({ where: { workspaceId: me.workspaceId }, orderBy: { position: 'asc' } }),
    prisma.deal.findMany({
      where: {
        AND: [
          dealWhere(me.workspaceId, { ...q, status: 'all' }),
          { OR: [{ closedAt: null }, { closedAt: { gte: recent } }] },
        ],
      },
      include: dealInclude,
      orderBy: [{ expectedCloseDate: { sort: 'asc', nulls: 'last' } }, { createdAt: 'desc' }],
      take: 2000,
    }),
  ]);
  res.json(
    stages.map((s) => {
      const items = deals.filter((d) => d.stageId === s.id).map(serialize);
      return {
        id: s.id,
        name: s.name,
        kind: s.kind,
        probability: s.probability,
        position: s.position,
        totalValue: items.reduce((n, d) => n + d.value, 0),
        deals: items,
      };
    }),
  );
});

async function getDeal(workspaceId: string, id: string) {
  const deal = await prisma.deal.findFirst({ where: { id, workspaceId }, include: dealInclude });
  if (!deal) throw notFound('Deal');
  return deal;
}

async function getStage(workspaceId: string, stageId: string) {
  const stage = await prisma.stage.findFirst({ where: { id: stageId, workspaceId } });
  if (!stage) throw new AppError(422, 'Stage not found in this workspace', 'VALIDATION_ERROR');
  return stage;
}

router.get('/:id', async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  res.json(serialize(await getDeal(me.workspaceId, id)));
});

router.post('/', async (req, res) => {
  const me = currentUser(req);
  const body = parse(dealBody, req.body);
  await assertLinks(me.workspaceId, { companyId: body.companyId, contactId: body.contactId });
  const stage = body.stageId
    ? await getStage(me.workspaceId, body.stageId)
    : await prisma.stage.findFirst({ where: { workspaceId: me.workspaceId, kind: 'OPEN' }, orderBy: { position: 'asc' } });
  if (!stage) throw new AppError(422, 'Add a pipeline stage first', 'VALIDATION_ERROR');

  // A deal for a contact at a company is linked to that company too.
  let companyId = body.companyId;
  if (companyId === undefined && body.contactId) {
    companyId = (await prisma.contact.findUnique({ where: { id: body.contactId }, select: { companyId: true } }))?.companyId;
  }

  const ownerId = (await resolveOwner(me, body.ownerId)) ?? me.id;
  const deal = await prisma.deal.create({
    data: {
      ...body,
      companyId,
      stageId: stage.id,
      ownerId,
      workspaceId: me.workspaceId,
      closedAt: stage.kind === 'OPEN' ? null : new Date(),
    },
    include: dealInclude,
  });
  res.status(201).json(serialize(deal));
});

router.patch('/:id', async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const body = parse(updateBody, req.body);
  const current = await getDeal(me.workspaceId, id);
  assertCanEdit(me, current.ownerId, 'deal');
  await assertLinks(me.workspaceId, { companyId: body.companyId, contactId: body.contactId });
  const ownerId = await resolveOwner(me, body.ownerId);

  let closedAt: Date | null | undefined;
  if (body.stageId && body.stageId !== current.stageId) {
    const stage = await getStage(me.workspaceId, body.stageId);
    const wasOpen = current.stage.kind === 'OPEN';
    if (stage.kind === 'OPEN') closedAt = null;
    else if (wasOpen || stage.kind !== current.stage.kind) closedAt = new Date();
  }
  const reopening = closedAt === null;

  const deal = await prisma.deal.update({
    where: { id },
    data: {
      ...body,
      ownerId,
      closedAt,
      ...(reopening && body.lostReason === undefined && { lostReason: null }),
    },
    include: dealInclude,
  });
  res.json(serialize(deal));
});

router.delete('/:id', async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const current = await getDeal(me.workspaceId, id);
  assertCanEdit(me, current.ownerId, 'deal');
  await prisma.deal.delete({ where: { id } });
  res.status(204).end();
});

export default router;
