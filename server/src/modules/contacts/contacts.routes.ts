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
import { assertCanEdit, assertLinks, canEditOwned, resolveOwner, userSummary } from '../../lib/access.js';
import { leadEvent } from '../../services/automations.js';
import { scoreLeads } from '../../services/lead-score.js';
import { currentUser } from '../../middleware/auth.js';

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
  /** NONE / REQUESTED / CONNECTED, or "nolink" for contacts without a LinkedIn profile. */
  linkedin: z.enum(['NONE', 'REQUESTED', 'CONNECTED', 'nolink']).optional(),
  doNotContact: z.enum(['true', 'false']).optional(),
});

const contactInclude = {
  owner: userSummary,
  company: { select: { id: true, name: true } },
  _count: { select: { deals: true } },
} satisfies Prisma.ContactInclude;

type ContactRow = Prisma.ContactGetPayload<{ include: typeof contactInclude }>;
const serialize = ({ _count, ...c }: ContactRow) => ({ ...c, dealCount: _count.deals });

router.get('/', async (req, res) => {
  const me = currentUser(req);
  const q = parse(listQuery, req.query);
  const where: Prisma.ContactWhereInput = {
    workspaceId: me.workspaceId,
    ...(q.lifecycle && { lifecycle: q.lifecycle }),
    ...(q.ownerId && { ownerId: q.ownerId === 'none' ? null : q.ownerId }),
    ...(q.companyId && { companyId: q.companyId }),
    ...(q.source && { source: q.source }),
    ...(q.linkedin === 'nolink' ? { linkedinUrl: null } : q.linkedin ? { linkedinStatus: q.linkedin, linkedinUrl: { not: null } } : {}),
    ...(q.doNotContact && { doNotContact: q.doNotContact === 'true' }),
    ...(q.search && {
      OR: [
        { email: { contains: q.search } },
        { firstName: { contains: q.search } },
        { lastName: { contains: q.search } },
        { phone: { contains: q.search } },
        { source: { contains: q.search } },
        { company: { name: { contains: q.search } } },
      ],
    }),
  };
  const [total, rows] = await prisma.$transaction([
    prisma.contact.count({ where }),
    prisma.contact.findMany({
      where,
      include: contactInclude,
      // id settles ties: imported contacts share a day, and pages must not repeat or skip anyone
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      ...paginate(q.page, q.pageSize),
    }),
  ]);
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
      workspaceId: me.workspaceId,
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
    where: { workspaceId: me.workspaceId, source: { not: null } },
    orderBy: { source: 'asc' },
  });
  res.json(rows.map((r) => r.source).filter(Boolean));
});

async function getContact(workspaceId: string, id: string) {
  const contact = await prisma.contact.findFirst({ where: { id, workspaceId }, include: contactInclude });
  if (!contact) throw notFound('Contact');
  return contact;
}

/** Fill in a new contact from a LinkedIn profile link (see services/linkedin-lookup.ts). */
router.get('/lookup-linkedin', async (req, res) => {
  const me = currentUser(req);
  const { url } = parse(z.object({ url: z.string().trim().min(3).max(500) }), req.query);
  const profile = normalizeLinkedInUrl(url);
  if (!profile) throw badRequest('That is not a LinkedIn profile link. It should look like linkedin.com/in/jane-doe');

  const existing = await prisma.contact.findFirst({
    where: { workspaceId: me.workspaceId, linkedinUrl: profile },
    select: { id: true, firstName: true, lastName: true },
  });
  if (existing) {
    res.json({ linkedinUrl: profile, existing, result: null });
    return;
  }

  const result = await lookupLinkedIn(profile);
  let company: { id: string | null; name: string } | null = null;
  if (result.company) {
    const match = await prisma.company.findFirst({
      where: {
        workspaceId: me.workspaceId,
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
  const contact = await getContact(me.workspaceId, id);
  res.json({ ...serialize(contact), score: (await scoreLeads(me.workspaceId, [contact])).get(id) });
});

router.post('/', async (req, res) => {
  const me = currentUser(req);
  const body = parse(contactBody, req.body);
  await assertLinks(me.workspaceId, { companyId: body.companyId });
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
  const current = await getContact(me.workspaceId, id);
  assertCanEdit(me, current.ownerId, 'contact');
  await assertLinks(me.workspaceId, { companyId: body.companyId });
  const ownerId = await resolveOwner(me, body.ownerId);
  const contact = await prisma.contact.update({ where: { id }, data: { ...body, ownerId }, include: contactInclude });
  if (contact.lifecycle !== current.lifecycle) void leadEvent('STAGE_CHANGED', me.workspaceId, id);
  if (contact.linkedinStatus === 'CONNECTED' && current.linkedinStatus !== 'CONNECTED') void leadEvent('LINKEDIN_CONNECTED', me.workspaceId, id);
  res.json(serialize(contact));
});

router.delete('/:id', async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const current = await getContact(me.workspaceId, id);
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

/** Bulk actions apply only to the selected contacts the caller is allowed to edit. */
router.post('/bulk', async (req, res) => {
  const me = currentUser(req);
  const body = parse(bulkBody, req.body);
  const found = await prisma.contact.findMany({
    where: { workspaceId: me.workspaceId, id: { in: body.ids } },
    select: { id: true, ownerId: true, lifecycle: true },
  });
  const ids = found.filter((c) => canEditOwned(me, c.ownerId)).map((c) => c.id);
  const skipped = found.length - ids.length;
  let affected = 0;

  switch (body.action) {
    case 'delete':
      affected = (await prisma.contact.deleteMany({ where: { id: { in: ids } } })).count;
      break;
    case 'setLifecycle':
      affected = (await prisma.contact.updateMany({ where: { id: { in: ids } }, data: { lifecycle: body.lifecycle } })).count;
      void leadEvent('STAGE_CHANGED', me.workspaceId, found.filter((c) => ids.includes(c.id) && c.lifecycle !== body.lifecycle).map((c) => c.id));
      break;
    case 'setOwner': {
      const ownerId = await resolveOwner(me, body.ownerId);
      affected = (await prisma.contact.updateMany({ where: { id: { in: ids } }, data: { ownerId } })).count;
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
