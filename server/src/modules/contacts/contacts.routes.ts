import { Router } from 'express';
import multer from 'multer';
import { parse as parseCsv } from 'csv-parse/sync';
import { ContactStatus, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { idParam, pageMeta, paginate, paginationQuery, parse } from '../../lib/validate.js';
import { badRequest, notFound } from '../../lib/errors.js';
import { userId } from '../../middleware/auth.js';
import { triggerAutomations } from '../../services/automation-engine.js';
import {
  addContactsToList,
  addTagsToContacts,
  assertListOwned,
  cancelRunsForContacts,
  contactInclude,
  serializeContact,
  setContactLists,
  setContactTags,
} from './contacts.service.js';

const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (_req, file, cb) => cb(null, /csv|text|excel/i.test(file.mimetype) || /\.csv$/i.test(file.originalname)),
});

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

const attributesSchema = z.record(z.string().max(50), z.union([z.string().max(500), z.number(), z.boolean()]));

const contactBody = z.object({
  email: z.string().trim().toLowerCase().email(),
  firstName: optionalText(100),
  lastName: optionalText(100),
  company: optionalText(150),
  attributes: attributesSchema.nullish(),
  tags: z.array(z.string().trim().min(1).max(50)).max(50).optional(),
  listIds: z.array(z.string().min(1)).max(100).optional(),
});

const updateBody = contactBody.partial().extend({ status: z.nativeEnum(ContactStatus).optional() });

const listQuery = paginationQuery.extend({
  status: z.nativeEnum(ContactStatus).optional(),
  tagId: z.string().optional(),
  listId: z.string().optional(),
});

const bulkBody = z.discriminatedUnion('action', [
  z.object({ action: z.literal('delete'), ids: z.array(z.string()).min(1).max(1000) }),
  z.object({ action: z.literal('unsubscribe'), ids: z.array(z.string()).min(1).max(1000) }),
  z.object({ action: z.literal('resubscribe'), ids: z.array(z.string()).min(1).max(1000) }),
  z.object({
    action: z.literal('addTags'),
    ids: z.array(z.string()).min(1).max(1000),
    tags: z.array(z.string().trim().min(1).max(50)).min(1).max(20),
  }),
  z.object({ action: z.literal('addToList'), ids: z.array(z.string()).min(1).max(1000), listId: z.string().min(1) }),
  z.object({
    action: z.literal('removeFromList'),
    ids: z.array(z.string()).min(1).max(1000),
    listId: z.string().min(1),
  }),
]);

async function getOwnedContact(uid: string, id: string) {
  const contact = await prisma.contact.findFirst({ where: { id, userId: uid }, include: contactInclude });
  if (!contact) throw notFound('Contact');
  return contact;
}

router.get('/', async (req, res) => {
  const uid = userId(req);
  const q = parse(listQuery, req.query);
  const where: Prisma.ContactWhereInput = {
    userId: uid,
    ...(q.status && { status: q.status }),
    ...(q.tagId && { tags: { some: { tagId: q.tagId } } }),
    ...(q.listId && { lists: { some: { listId: q.listId } } }),
    ...(q.search && {
      OR: [
        { email: { contains: q.search } },
        { firstName: { contains: q.search } },
        { lastName: { contains: q.search } },
        { company: { contains: q.search } },
      ],
    }),
  };
  const [total, rows] = await prisma.$transaction([
    prisma.contact.count({ where }),
    prisma.contact.findMany({
      where,
      include: contactInclude,
      orderBy: { createdAt: 'desc' },
      ...paginate(q.page, q.pageSize),
    }),
  ]);
  res.json({ data: rows.map(serializeContact), meta: pageMeta(q.page, q.pageSize, total) });
});

router.get('/:id', async (req, res) => {
  const uid = userId(req);
  const { id } = parse(idParam, req.params);
  const contact = await getOwnedContact(uid, id);
  const [lists, messages] = await Promise.all([
    prisma.listMember.findMany({ where: { contactId: id }, select: { list: { select: { id: true, name: true } } } }),
    prisma.emailMessage.findMany({
      where: { contactId: id },
      orderBy: { createdAt: 'desc' },
      take: 20,
      select: { id: true, subject: true, status: true, sentAt: true, openedAt: true, clickedAt: true, createdAt: true },
    }),
  ]);
  res.json({ ...serializeContact(contact), lists: lists.map((l) => l.list), messages });
});

router.post('/', async (req, res) => {
  const uid = userId(req);
  const body = parse(contactBody, req.body);
  if (body.listIds) for (const listId of body.listIds) await assertListOwned(uid, listId);

  const contact = await prisma.contact.create({
    data: {
      userId: uid,
      email: body.email,
      firstName: body.firstName,
      lastName: body.lastName,
      company: body.company,
      attributes: body.attributes ?? undefined,
    },
  });

  await triggerAutomations(uid, 'CONTACT_CREATED', [contact.id]);
  if (body.tags?.length) await addTagsToContacts(uid, [contact.id], body.tags);
  for (const listId of body.listIds ?? []) await addContactsToList(uid, listId, [contact.id]);

  res.status(201).json(serializeContact(await getOwnedContact(uid, contact.id)));
});

router.patch('/:id', async (req, res) => {
  const uid = userId(req);
  const { id } = parse(idParam, req.params);
  const body = parse(updateBody, req.body);
  const current = await getOwnedContact(uid, id);

  const unsubscribing = body.status && body.status !== 'SUBSCRIBED' && current.status === 'SUBSCRIBED';
  await prisma.contact.update({
    where: { id },
    data: {
      email: body.email,
      firstName: body.firstName,
      lastName: body.lastName,
      company: body.company,
      attributes: body.attributes === null ? Prisma.DbNull : (body.attributes ?? undefined),
      status: body.status,
      ...(body.status === 'UNSUBSCRIBED' && unsubscribing ? { unsubscribedAt: new Date() } : {}),
      ...(body.status === 'SUBSCRIBED' ? { unsubscribedAt: null } : {}),
    },
  });
  if (unsubscribing) await cancelRunsForContacts([id]);
  if (body.tags) await setContactTags(uid, id, body.tags);
  if (body.listIds) await setContactLists(uid, id, body.listIds);

  res.json(serializeContact(await getOwnedContact(uid, id)));
});

router.delete('/:id', async (req, res) => {
  const uid = userId(req);
  const { id } = parse(idParam, req.params);
  const { count } = await prisma.contact.deleteMany({ where: { id, userId: uid } });
  if (!count) throw notFound('Contact');
  res.status(204).end();
});

router.post('/bulk', async (req, res) => {
  const uid = userId(req);
  const body = parse(bulkBody, req.body);
  const owned = await prisma.contact.findMany({ where: { userId: uid, id: { in: body.ids } }, select: { id: true } });
  const ids = owned.map((c) => c.id);
  let affected = ids.length;

  switch (body.action) {
    case 'delete':
      affected = (await prisma.contact.deleteMany({ where: { id: { in: ids } } })).count;
      break;
    case 'unsubscribe':
      affected = (
        await prisma.contact.updateMany({
          where: { id: { in: ids }, status: 'SUBSCRIBED' },
          data: { status: 'UNSUBSCRIBED', unsubscribedAt: new Date() },
        })
      ).count;
      await cancelRunsForContacts(ids);
      break;
    case 'resubscribe':
      affected = (
        await prisma.contact.updateMany({
          where: { id: { in: ids } },
          data: { status: 'SUBSCRIBED', unsubscribedAt: null },
        })
      ).count;
      break;
    case 'addTags':
      await addTagsToContacts(uid, ids, body.tags);
      break;
    case 'addToList':
      affected = await addContactsToList(uid, body.listId, ids);
      break;
    case 'removeFromList':
      await assertListOwned(uid, body.listId);
      affected = (await prisma.listMember.deleteMany({ where: { listId: body.listId, contactId: { in: ids } } }))
        .count;
      break;
  }
  res.json({ affected });
});

const normalizeHeader = (h: string) => {
  const key = h.toLowerCase().replace(/[^a-z0-9]/g, '');
  const aliases: Record<string, string> = {
    emailaddress: 'email',
    mail: 'email',
    firstname: 'firstName',
    fname: 'firstName',
    givenname: 'firstName',
    lastname: 'lastName',
    lname: 'lastName',
    surname: 'lastName',
    familyname: 'lastName',
    company: 'company',
    organization: 'company',
    organisation: 'company',
    tags: 'tags',
  };
  return aliases[key] ?? (key === 'email' ? 'email' : h.trim());
};

router.post('/import', upload.single('file'), async (req, res) => {
  const uid = userId(req);
  if (!req.file) throw badRequest('A CSV file is required');
  const opts = parse(
    z.object({ listId: z.string().optional(), tags: z.string().max(500).optional() }),
    req.body ?? {},
  );
  if (opts.listId) await assertListOwned(uid, opts.listId);
  const extraTags = (opts.tags ?? '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);

  let records: Record<string, string>[];
  try {
    records = parseCsv(req.file.buffer, {
      columns: (header: string[]) => header.map(normalizeHeader),
      skip_empty_lines: true,
      trim: true,
      bom: true,
      relax_column_count: true,
    });
  } catch (err) {
    throw badRequest(`Could not parse CSV: ${(err as Error).message}`);
  }
  if (!records.length) throw badRequest('The CSV file has no rows');
  if (!('email' in records[0]!)) throw badRequest('The CSV needs an "email" column');

  const emailSchema = z.string().trim().toLowerCase().email();
  const errors: { row: number; message: string }[] = [];
  const rows = new Map<string, Record<string, string>>();
  records.forEach((r, i) => {
    const email = emailSchema.safeParse(r.email);
    if (!email.success) errors.push({ row: i + 2, message: `Invalid email "${r.email ?? ''}"` });
    else rows.set(email.data, r);
  });

  const known = new Set(['email', 'firstName', 'lastName', 'company', 'tags']);
  let created = 0;
  let updated = 0;
  const entries = [...rows.entries()];

  for (let i = 0; i < entries.length; i += 500) {
    const chunk = entries.slice(i, i + 500);
    const emails = chunk.map(([email]) => email);
    const existing = await prisma.contact.findMany({
      where: { userId: uid, email: { in: emails } },
      select: { id: true, email: true },
    });
    const existingByEmail = new Map(existing.map((c) => [c.email, c.id]));

    const toCreate = chunk.filter(([email]) => !existingByEmail.has(email));
    const attrsOf = (r: Record<string, string>) => {
      const attrs = Object.fromEntries(Object.entries(r).filter(([k, v]) => !known.has(k) && v !== ''));
      return Object.keys(attrs).length ? attrs : undefined;
    };

    if (toCreate.length) {
      await prisma.contact.createMany({
        data: toCreate.map(([email, r]) => ({
          userId: uid,
          email,
          firstName: r.firstName || null,
          lastName: r.lastName || null,
          company: r.company || null,
          attributes: attrsOf(r),
        })),
        skipDuplicates: true,
      });
      created += toCreate.length;
    }

    const toUpdate = chunk.filter(([email, r]) => existingByEmail.has(email) && (r.firstName || r.lastName || r.company));
    if (toUpdate.length) {
      await prisma.$transaction(
        toUpdate.map(([email, r]) =>
          prisma.contact.update({
            where: { id: existingByEmail.get(email)! },
            data: {
              ...(r.firstName && { firstName: r.firstName }),
              ...(r.lastName && { lastName: r.lastName }),
              ...(r.company && { company: r.company }),
            },
          }),
        ),
      );
    }
    updated += chunk.length - toCreate.length;

    const all = await prisma.contact.findMany({
      where: { userId: uid, email: { in: emails } },
      select: { id: true, email: true },
    });
    const idByEmail = new Map(all.map((c) => [c.email, c.id]));
    const newIds = toCreate.map(([email]) => idByEmail.get(email)).filter((x): x is string => !!x);
    await triggerAutomations(uid, 'CONTACT_CREATED', newIds);

    const allIds = all.map((c) => c.id);
    if (opts.listId) await addContactsToList(uid, opts.listId, allIds);
    if (extraTags.length) await addTagsToContacts(uid, allIds, extraTags);

    // Per-row "tags" column (comma or semicolon separated)
    const rowTags = new Map<string, string[]>();
    for (const [email, r] of chunk) {
      for (const t of (r.tags ?? '').split(/[;,]/).map((s) => s.trim()).filter(Boolean)) {
        const id = idByEmail.get(email);
        if (id) rowTags.set(t, [...(rowTags.get(t) ?? []), id]);
      }
    }
    for (const [tag, ids] of rowTags) await addTagsToContacts(uid, ids, [tag]);
  }

  res.json({
    total: records.length,
    created,
    updated,
    skipped: records.length - rows.size,
    errors: errors.slice(0, 100),
  });
});

export default router;
