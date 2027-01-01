import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { idParam, optionalId, optionalText, pageMeta, paginate, paginationQuery, parse } from '../../lib/validate.js';
import { notFound } from '../../lib/errors.js';
import { assertCanEdit, ownRecords, resolveOwner, userSummary, visibleCompanies } from '../../lib/access.js';
import { currentUser, type AuthUser } from '../../middleware/auth.js';

const router = Router();

const companyBody = z.object({
  name: z.string().trim().min(1).max(150),
  domain: optionalText(150),
  industry: optionalText(100),
  size: optionalText(30),
  phone: optionalText(50),
  city: optionalText(100),
  country: optionalText(100),
  notes: optionalText(10000),
  ownerId: optionalId,
});

const listQuery = paginationQuery.extend({
  ownerId: z.string().optional(),
  sort: z.enum(['name', 'createdAt']).default('name'),
});

/** Counts only the contacts and deals this person can open. */
const companyInclude = (me: AuthUser) =>
  ({
    owner: userSummary,
    _count: { select: { contacts: { where: ownRecords(me) }, deals: { where: ownRecords(me) } } },
  }) satisfies Prisma.CompanyInclude;

type CompanyRow = Prisma.CompanyGetPayload<{ include: ReturnType<typeof companyInclude> }>;

const serialize = ({ _count, ...c }: CompanyRow, openValue = 0) => ({
  ...c,
  contactCount: _count.contacts,
  dealCount: _count.deals,
  openDealValue: openValue,
});

/** Sum of open deal values per company, for the list and detail views. */
async function openValues(me: AuthUser, ids: string[]) {
  if (!ids.length) return new Map<string, number>();
  const rows = await prisma.deal.groupBy({
    by: ['companyId'],
    where: { ...ownRecords(me), companyId: { in: ids }, stage: { kind: 'OPEN' } },
    _sum: { value: true },
  });
  return new Map(rows.map((r) => [r.companyId!, Number(r._sum.value ?? 0)]));
}

router.get('/', async (req, res) => {
  const me = currentUser(req);
  const q = parse(listQuery, req.query);
  const where: Prisma.CompanyWhereInput = {
    AND: visibleCompanies(me),
    ...(q.ownerId && { ownerId: q.ownerId === 'none' ? null : q.ownerId }),
    ...(q.search && {
      OR: [{ name: { contains: q.search } }, { domain: { contains: q.search } }, { industry: { contains: q.search } }],
    }),
  };
  const [total, rows] = await prisma.$transaction([
    prisma.company.count({ where }),
    prisma.company.findMany({
      where,
      include: companyInclude(me),
      orderBy: q.sort === 'name' ? { name: 'asc' } : { createdAt: 'desc' },
      ...paginate(q.page, q.pageSize),
    }),
  ]);
  const values = await openValues(me, rows.map((r) => r.id));
  res.json({ data: rows.map((r) => serialize(r, values.get(r.id))), meta: pageMeta(q.page, q.pageSize, total) });
});

/** Small list for pickers (company select boxes). */
router.get('/options', async (req, res) => {
  const me = currentUser(req);
  const { search } = parse(z.object({ search: z.string().trim().max(100).optional() }), req.query);
  const rows = await prisma.company.findMany({
    where: { AND: visibleCompanies(me), ...(search && { name: { contains: search } }) },
    orderBy: { name: 'asc' },
    take: 20,
    select: { id: true, name: true },
  });
  res.json(rows);
});

async function getCompany(me: AuthUser, id: string) {
  const company = await prisma.company.findFirst({ where: { id, AND: visibleCompanies(me) }, include: companyInclude(me) });
  if (!company) throw notFound('Company');
  return company;
}

router.get('/:id', async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const company = await getCompany(me, id);
  const values = await openValues(me, [id]);
  res.json(serialize(company, values.get(id)));
});

router.post('/', async (req, res) => {
  const me = currentUser(req);
  const body = parse(companyBody, req.body);
  const ownerId = (await resolveOwner(me, body.ownerId)) ?? me.id;
  const company = await prisma.company.create({
    data: { ...body, ownerId, workspaceId: me.workspaceId },
    include: companyInclude(me),
  });
  res.status(201).json(serialize(company));
});

router.patch('/:id', async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const body = parse(companyBody.partial(), req.body);
  const current = await getCompany(me, id);
  // Nobody's company that one of your contacts works at (e.g. from the website form) is yours to complete.
  if (current.ownerId) assertCanEdit(me, current.ownerId, 'company');
  const ownerId = await resolveOwner(me, body.ownerId);
  const company = await prisma.company.update({ where: { id }, data: { ...body, ownerId }, include: companyInclude(me) });
  const values = await openValues(me, [id]);
  res.json(serialize(company, values.get(id)));
});

/** Deleting a company keeps its contacts and deals; they just lose the link. */
router.delete('/:id', async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const current = await getCompany(me, id);
  assertCanEdit(me, current.ownerId, 'company');
  await prisma.company.delete({ where: { id } });
  res.status(204).end();
});

export default router;
