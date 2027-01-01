import { Router } from 'express';
import multer from 'multer';
import { importContacts } from './import.js';
import { LifecycleStage, Prisma, LinkedInStatus } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { idParam, optionalId, optionalText, pageMeta, paginate, paginationQuery, parse } from '../../lib/validate.js';
import { normalizeLinkedInUrl } from '../../lib/linkedin.js';
import { lookupLinkedIn } from '../../services/linkedin-lookup.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { assertCanEdit, assertLinks, canEditOwned, moveFollowUps, ownRecords, resolveOwner, userSummary, visibleCompanies } from '../../lib/access.js';
import { leadEvent } from '../../services/automations.js';
import { canBeEmailed, inCampaign } from '../../services/campaign-people.js';
import { scoreLeads } from '../../services/lead-score.js';
import { currentUser, type AuthUser } from '../../middleware/auth.js';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) =>
    cb(null, /csv|text|excel|spreadsheet/i.test(file.mimetype) || /\.(csv|xlsx)$/i.test(file.originalname)),
});

const email = z
  .string()
  .trim()
  .toLowerCase()
  .max(191)
  .nullish()
  .transform((v) => (v === undefined ? undefined : v ? v : null))
  .pipe(z.string().email('Enter a valid email').nullish());

const contactBody = z.object({
  firstName: z.string().trim().min(1, 'First name is required').max(100),
  lastName: optionalText(100),
  email,
  phone: optionalText(50),
  jobTitle: optionalText(120),
  lifecycle: z.nativeEnum(LifecycleStage).optional(),
  source: optionalText(100),
  linkedinUrl: optionalText(500).transform((v, ctx) => {
    if (v == null) return v;
    const url = normalizeLinkedInUrl(v);
    if (!url) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: 'Enter a LinkedIn profile link, e.g. linkedin.com/in/jane-doe' });
      return z.NEVER;
    }
    return url;
  }),
  linkedinStatus: z.nativeEnum(LinkedInStatus).optional(),
  doNotContact: z.boolean().optional(),
  notes: optionalText(10000),
  companyId: optionalId,
  ownerId: optionalId,
});

const listQuery = paginationQuery.extend({
  lifecycle: z.nativeEnum(LifecycleStage).optional(),
  ownerId: z.string().optional(),
  companyId: z.string().optional(),
  source: z.string().max(100).optional(),
  /** Country of the contact's company. */
  country: z.string().max(100).optional(),
  /** NONE / REQUESTED / CONNECTED, or "nolink" for contacts without a LinkedIn profile. */
  linkedin: z.enum(['NONE', 'REQUESTED', 'CONNECTED', 'nolink']).optional(),
  doNotContact: z.enum(['true', 'false']).optional(),
  /** none, noreply, replied or a campaign's id. */
  campaign: z.string().max(50).optional(),
  /** Only people a campaign can email. */
  emailable: z.literal('true').optional(),
  sort: z.enum(['name', 'company', 'stage', 'phone', 'country', 'added']).default('added'),
  /** Left out: newest first for Added, A to Z for the rest. */
  dir: z.enum(['asc', 'desc']).optional(),
});

/** Stages sort in sales order, because MySQL sorts an enum by its position in the list. */
function contactOrder(sort: z.infer<typeof listQuery>['sort'], dir: Prisma.SortOrder): Prisma.ContactOrderByWithRelationInput[] {
  const newest: Prisma.ContactOrderByWithRelationInput = { createdAt: 'desc' };
  // id settles ties: imported contacts share a day, and pages must not repeat or skip anyone
  const last: Prisma.ContactOrderByWithRelationInput = { id: 'desc' };
  switch (sort) {
    case 'name':
      return [{ firstName: dir }, { lastName: dir }, last];
    case 'company':
      return [{ company: { name: dir } }, newest, last];
    case 'stage':
      return [{ lifecycle: dir }, newest, last];
    case 'phone':
      return [{ phone: dir }, newest, last];
    case 'country':
      return [{ company: { country: dir } }, newest, last];
    case 'added':
      return [{ createdAt: dir }, last];
  }
}

/** Columns that can be empty: contacts with a value, and those without. */
const optionalColumns: Partial<Record<z.infer<typeof listQuery>['sort'], { filled: Prisma.ContactWhereInput; blank: Prisma.ContactWhereInput }>> = {
  company: { filled: { companyId: { not: null } }, blank: { companyId: null } },
  phone: { filled: { phone: { not: null } }, blank: { phone: null } },
  country: { filled: { company: { country: { not: null } } }, blank: { OR: [{ companyId: null }, { company: { country: null } }] } },
};

const contactInclude = {
  owner: userSummary,
  company: { select: { id: true, name: true, country: true } },
  _count: { select: { deals: true } },
  // The campaign tags
  enrollments: {
    select: { status: true, stepIndex: true, campaign: { select: { id: true, name: true, status: true, ownerId: true } } },
    orderBy: { createdAt: 'desc' },
  },
} satisfies Prisma.ContactInclude;

type ContactRow = Prisma.ContactGetPayload<{ include: typeof contactInclude }>;
const serialize = ({ _count, enrollments, ...c }: ContactRow) => ({
  ...c,
  dealCount: _count.deals,
  campaigns: enrollments.map((e) => ({ ...e.campaign, campaignStatus: e.campaign.status, status: e.status, emailed: e.stepIndex > 0 })),
});

router.get('/', async (req, res) => {
  const me = currentUser(req);
  const q = parse(listQuery, req.query);
  const where: Prisma.ContactWhereInput = {
    AND: [ownRecords(me), ...(q.campaign ? [inCampaign(q.campaign)] : []), ...(q.emailable ? [canBeEmailed] : [])],
    ...(q.lifecycle && { lifecycle: q.lifecycle }),
    ...(q.ownerId && { ownerId: q.ownerId === 'none' ? null : q.ownerId }),
    ...(q.companyId && { companyId: q.companyId }),
    ...(q.source && { source: q.source }),
    ...(q.country && { company: { country: q.country } }),
    ...(q.linkedin === 'nolink' ? { linkedinUrl: null } : q.linkedin ? { linkedinStatus: q.linkedin, linkedinUrl: { not: null } } : {}),
    ...(q.doNotContact && { doNotContact: q.doNotContact === 'true' }),
    ...(q.search && {
      OR: [
        { email: { contains: q.search } },
        { firstName: { contains: q.search } },
        { lastName: { contains: q.search } },
        { phone: { contains: q.search } },
        { jobTitle: { contains: q.search } },
        { source: { contains: q.search } },
        { company: { name: { contains: q.search } } },
      ],
    }),
  };
  const orderBy = contactOrder(q.sort, q.dir ?? (q.sort === 'added' ? 'desc' : 'asc'));
  const { skip, take } = paginate(q.page, q.pageSize);
  const find = (part: Prisma.ContactWhereInput, skip: number, take: number) =>
    take > 0 ? prisma.contact.findMany({ where: { AND: [where, part] }, include: contactInclude, orderBy, skip, take }) : [];
  const total = await prisma.contact.count({ where });
  let rows: ContactRow[];
  const column = optionalColumns[q.sort];
  if (column) {
    // Contacts without a company, phone or country come last in both directions; MySQL would put them first for A to Z.
    const filled = await prisma.contact.count({ where: { AND: [where, column.filled] } });
    const first = await find(column.filled, skip, Math.min(take, Math.max(0, filled - skip)));
    rows = [...first, ...(await find(column.blank, Math.max(0, skip - filled), take - first.length))];
  } else {
    rows = await find({}, skip, take);
  }
  const scores = await scoreLeads(me.workspaceId, rows);
  res.json({ data: rows.map((r) => ({ ...serialize(r), score: scores.get(r.id) })), meta: pageMeta(q.page, q.pageSize, total) });
});

/** Small list for pickers. */
router.get('/options', async (req, res) => {
  const me = currentUser(req);
  const { search, companyId } = parse(
    z.object({ search: z.string().trim().max(100).optional(), companyId: z.string().optional() }),
    req.query,
  );
  const rows = await prisma.contact.findMany({
    where: {
      ...ownRecords(me),
      ...(companyId && { companyId }),
      ...(search && {
        OR: [{ firstName: { contains: search } }, { lastName: { contains: search } }, { email: { contains: search } }],
      }),
    },
    orderBy: { firstName: 'asc' },
    take: 20,
    select: { id: true, firstName: true, lastName: true, email: true, companyId: true },
  });
  res.json(rows);
});

/** Every source in use, for the filter on the contacts page. */
router.get('/sources', async (req, res) => {
  const me = currentUser(req);
  const rows = await prisma.contact.groupBy({
    by: ['source'],
    where: { ...ownRecords(me), source: { not: null } },
    orderBy: { source: 'asc' },
  });
  res.json(rows.map((r) => r.source).filter(Boolean));
});

/** Every country that has contacts, for the filter on the contacts page. */
router.get('/countries', async (req, res) => {
  const me = currentUser(req);
  const rows = await prisma.company.groupBy({
    by: ['country'],
    where: { workspaceId: me.workspaceId, country: { not: null }, contacts: { some: ownRecords(me) } },
    orderBy: { country: 'asc' },
  });
  res.json(rows.map((r) => r.country).filter(Boolean));
});

async function getContact(me: AuthUser, id: string) {
  const contact = await prisma.contact.findFirst({ where: { id, ...ownRecords(me) }, include: contactInclude });
  if (!contact) throw notFound('Contact');
  return contact;
}

/** Fill in a new contact from a LinkedIn profile link (see services/linkedin-lookup.ts). */
router.get('/lookup-linkedin', async (req, res) => {
  const me = currentUser(req);
  const { url } = parse(z.object({ url: z.string().trim().min(3).max(500) }), req.query);
  const profile = normalizeLinkedInUrl(url);
  if (!profile) throw badRequest('That is not a LinkedIn profile link. It should look like linkedin.com/in/jane-doe');

  const matches = await prisma.contact.findMany({
    where: { workspaceId: me.workspaceId, linkedinUrl: profile },
    select: { id: true, firstName: true, lastName: true, ownerId: true },
    orderBy: { createdAt: 'asc' },
  });
  const mine = matches.find((c) => canEditOwned(me, c.ownerId));
  if (matches.length) {
    // Someone else's contact: say that it exists, not who it is.
    res.json({ linkedinUrl: profile, existing: mine ? { id: mine.id, firstName: mine.firstName, lastName: mine.lastName } : null, taken: !mine, result: null });
    return;
  }

  const result = await lookupLinkedIn(profile);
  let company: { id: string | null; name: string } | null = null;
  if (result.company) {
    const match = await prisma.company.findFirst({
      where: {
        AND: visibleCompanies(me),
        OR: [{ name: result.company.name }, ...(result.company.domain ? [{ domain: result.company.domain }] : [])],
      },
      select: { id: true, name: true },
    });
    company = match ?? { id: null, name: result.company.name };
  }
  res.json({ linkedinUrl: profile, existing: null, result, company });
});

router.get('/:id', async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const contact = await getContact(me, id);
  res.json({ ...serialize(contact), score: (await scoreLeads(me.workspaceId, [contact])).get(id) });
});

router.post('/', async (req, res) => {
  const me = currentUser(req);
  const body = parse(contactBody, req.body);
  await assertLinks(me, { companyId: body.companyId });
  const ownerId = (await resolveOwner(me, body.ownerId)) ?? me.id;
  const contact = await prisma.contact.create({
    data: { ...body, ownerId, workspaceId: me.workspaceId },
    include: contactInclude,
  });
  void leadEvent('LEAD_CREATED', me.workspaceId, contact.id);
  res.status(201).json(serialize(contact));
});

router.patch('/:id', async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const body = parse(contactBody.partial(), req.body);
  const current = await getContact(me, id);
  assertCanEdit(me, current.ownerId, 'contact');
  await assertLinks(me, { companyId: body.companyId });
  const ownerId = await resolveOwner(me, body.ownerId);
  const contact = await prisma.contact.update({ where: { id }, data: { ...body, ownerId }, include: contactInclude });
  await moveFollowUps([id], current.ownerId, ownerId);
  if (contact.lifecycle !== current.lifecycle) void leadEvent('STAGE_CHANGED', me.workspaceId, id);
  if (contact.linkedinStatus === 'CONNECTED' && current.linkedinStatus !== 'CONNECTED') void leadEvent('LINKEDIN_CONNECTED', me.workspaceId, id);
  res.json(serialize(contact));
});

router.delete('/:id', async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const current = await getContact(me, id);
  assertCanEdit(me, current.ownerId, 'contact');
  await prisma.contact.delete({ where: { id } });
  res.status(204).end();
});

const bulkBody = z.discriminatedUnion('action', [
  z.object({ action: z.literal('delete'), ids: z.array(z.string()).min(1).max(1000) }),
  z.object({
    action: z.literal('setLifecycle'),
    ids: z.array(z.string()).min(1).max(1000),
    lifecycle: z.nativeEnum(LifecycleStage),
  }),
  z.object({ action: z.literal('setOwner'), ids: z.array(z.string()).min(1).max(1000), ownerId: z.string().nullable() }),
]);

/** Bulk actions apply only to the selected contacts that are the caller's own (admins: any). */
router.post('/bulk', async (req, res) => {
  const me = currentUser(req);
  const body = parse(bulkBody, req.body);
  const found = await prisma.contact.findMany({
    where: { ...ownRecords(me), id: { in: body.ids } },
    select: { id: true, ownerId: true, lifecycle: true },
  });
  const ids = found.map((c) => c.id);
  const skipped = body.ids.length - ids.length;
  let affected = 0;

  switch (body.action) {
    case 'delete':
      affected = (await prisma.contact.deleteMany({ where: { id: { in: ids } } })).count;
      break;
    case 'setLifecycle':
      affected = (await prisma.contact.updateMany({ where: { id: { in: ids } }, data: { lifecycle: body.lifecycle } })).count;
      void leadEvent('STAGE_CHANGED', me.workspaceId, found.filter((c) => c.lifecycle !== body.lifecycle).map((c) => c.id));
      break;
    case 'setOwner': {
      const ownerId = await resolveOwner(me, body.ownerId);
      affected = (await prisma.contact.updateMany({ where: { id: { in: ids } }, data: { ownerId } })).count;
      for (const from of new Set(found.map((c) => c.ownerId))) await moveFollowUps(found.filter((c) => c.ownerId === from).map((c) => c.id), from, ownerId);
      break;
    }
  }
  res.json({ affected, skipped });
});

/**
 * Import contacts from a CSV or Excel file (every sheet). See ./import.ts for how columns are recognised and matched.
 * Imported contacts are owned by the importer.
 */
router.post('/import', upload.single('file'), async (req, res) => {
  const me = currentUser(req);
  if (!req.file) throw badRequest('Choose a CSV or Excel (.xlsx) file');
  res.json(await importContacts(me, req.file));
});

export default router;
