import { Router } from 'express';
import multer from 'multer';
import { LifecycleStage, LinkedInKind, LinkedInStatus, OutreachStatus, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { idParam, optionalText, pageMeta, paginate, parse } from '../../lib/validate.js';
import { AppError, notFound } from '../../lib/errors.js';
import { canEditAll, forbidden, resolveOwner, userSummary } from '../../lib/access.js';
import { currentUser, type AuthUser } from '../../middleware/auth.js';
import { leadEvent } from '../../services/automations.js';
import { readConnections } from '../../services/linkedin-connections.js';
import { mergeFields } from '../../services/render.js';
import { CONNECT_NOTE_LIMIT, aiCredentialsPresent, aiNotConfigured, writeMessage } from '../../services/ai-writer.js';

/**
 * The LinkedIn queue. LinkedIn doesn't allow apps to send messages for you, so the CRM prepares each
 * message (optionally written by AI) and the rep sends it: copy, open the profile, paste, mark sent.
 */
const router = Router();

const include = {
  assignee: userSummary,
  campaign: { select: { id: true, name: true } },
  contact: {
    select: {
      id: true, firstName: true, lastName: true, jobTitle: true, linkedinUrl: true, ownerId: true,
      linkedinStatus: true, doNotContact: true,
      company: { select: { id: true, name: true } },
    },
  },
} satisfies Prisma.LinkedInOutreachInclude;

const listQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  status: z.enum(['open', 'SENT', 'SKIPPED']).default('open'),
  /** "me" (default), "all", "none" or a user id. */
  assigneeId: z.string().max(50).default('me'),
  search: z.string().trim().max(200).optional(),
  kind: z.nativeEnum(LinkedInKind).optional(),
});

function assigneeWhere(me: AuthUser, assigneeId: string): Prisma.LinkedInOutreachWhereInput {
  if (assigneeId === 'all') return {};
  if (assigneeId === 'none') return { assigneeId: null };
  return { assigneeId: assigneeId === 'me' ? me.id : assigneeId };
}

router.get('/', async (req, res) => {
  const me = currentUser(req);
  const q = parse(listQuery, req.query);
  const where: Prisma.LinkedInOutreachWhereInput = {
    workspaceId: me.workspaceId,
    status: q.status === 'open' ? { in: ['READY', 'DRAFTING'] } : q.status,
    ...assigneeWhere(me, q.assigneeId),
    ...(q.kind && { kind: q.kind }),
    ...(q.search && {
      contact: {
        OR: [
          { firstName: { contains: q.search } },
          { lastName: { contains: q.search } },
          { jobTitle: { contains: q.search } },
          { company: { name: { contains: q.search } } },
        ],
      },
    }),
  };
  const [total, rows] = await prisma.$transaction([
    prisma.linkedInOutreach.count({ where }),
    prisma.linkedInOutreach.findMany({
      where,
      include,
      orderBy: q.status === 'open' ? { createdAt: 'asc' } : { updatedAt: 'desc' },
      ...paginate(q.page, q.pageSize),
    }),
  ]);
  res.json({ data: rows, meta: pageMeta(q.page, q.pageSize, total) });
});

/** Counts for the sidebar badge and the page tabs. */
router.get('/summary', async (req, res) => {
  const me = currentUser(req);
  const [mine, drafting, sentToday] = await Promise.all([
    prisma.linkedInOutreach.count({ where: { workspaceId: me.workspaceId, assigneeId: me.id, status: 'READY' } }),
    prisma.linkedInOutreach.count({ where: { workspaceId: me.workspaceId, assigneeId: me.id, status: 'DRAFTING' } }),
    prisma.linkedInOutreach.count({
      where: { workspaceId: me.workspaceId, assigneeId: me.id, status: 'SENT', sentAt: { gte: new Date(new Date().setHours(0, 0, 0, 0)) } },
    }),
  ]);
  res.json({ ready: mine, drafting, sentToday });
});

const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024, files: 1 } });

/**
 * Sync connections from LinkedIn's own data export (Connections.csv): contacts found in the file are marked as
 * connected. People who aren't in the CRM are only counted, unless `addNew` is on.
 */
router.post('/connections', upload.single('file'), async (req, res) => {
  const me = currentUser(req);
  if (!req.file) throw new AppError(422, 'Choose the Connections.csv file from LinkedIn', 'VALIDATION_ERROR');
  const { addNew } = parse(z.object({ addNew: z.enum(['true', 'false']).default('false') }), req.body ?? {});
  const people = readConnections(req.file.buffer);

  const contacts = await prisma.contact.findMany({
    where: { workspaceId: me.workspaceId },
    select: { id: true, email: true, linkedinUrl: true, linkedinStatus: true, ownerId: true },
  });
  const byUrl = new Map(contacts.filter((c) => c.linkedinUrl).map((c) => [c.linkedinUrl!, c]));
  const byEmail = new Map(contacts.filter((c) => c.email).map((c) => [c.email!.toLowerCase(), c]));
  const matched = new Set<string>();
  const connect = new Set<string>();
  const fresh: typeof people = [];
  for (const p of people) {
    const c = byUrl.get(p.url) ?? (p.email ? byEmail.get(p.email) : undefined);
    if (!c) {
      fresh.push(p);
      continue;
    }
    matched.add(c.id);
    // Reps update their own and unowned contacts only, as everywhere else.
    if (c.linkedinStatus !== 'CONNECTED' && (canEditAll(me) || !c.ownerId || c.ownerId === me.id)) connect.add(c.id);
  }
  const ids = [...connect];
  await prisma.contact.updateMany({ where: { id: { in: ids } }, data: { linkedinStatus: 'CONNECTED' } });

  let added = 0;
  if (addNew === 'true' && fresh.length) {
    const names = [...new Set(fresh.flatMap((p) => (p.company ? [p.company] : [])))];
    const key = (name: string) => name.toLowerCase();
    const load = async () =>
      new Map((await prisma.company.findMany({ where: { workspaceId: me.workspaceId, name: { in: names } }, select: { id: true, name: true } })).map((c) => [key(c.name), c.id]));
    const have = await load();
    const missing = [...new Map(names.filter((n) => !have.has(key(n))).map((n) => [key(n), n])).values()];
    await prisma.company.createMany({ data: missing.map((name) => ({ workspaceId: me.workspaceId, ownerId: me.id, name })) });
    const companies = missing.length ? await load() : have;
    const made = await prisma.contact.createMany({
      data: fresh.map((p) => ({
        workspaceId: me.workspaceId,
        ownerId: me.id,
        firstName: p.firstName,
        lastName: p.lastName,
        email: p.email,
        jobTitle: p.jobTitle,
        companyId: p.company ? (companies.get(key(p.company)) ?? null) : null,
        linkedinUrl: p.url,
        linkedinStatus: 'CONNECTED' as const,
        source: 'LinkedIn connections',
      })),
    });
    added = made.count;
  }
  // Wait for this one: "newly connected" rules should be queued before the answer says so.
  await leadEvent('LINKEDIN_CONNECTED', me.workspaceId, ids);
  res.json({ inFile: people.length, matched: matched.size, newlyConnected: ids.length, notInCrm: fresh.length, added });
});

const bulkBody = z
  .object({
    contactIds: z.array(z.string().max(50)).max(5000).optional(),
    filter: z
      .object({
        search: z.string().trim().max(200).optional(),
        lifecycle: z.nativeEnum(LifecycleStage).optional(),
        ownerId: z.string().max(50).optional(),
        companyId: z.string().max(50).optional(),
        /** Where they are with us on LinkedIn: not contacted yet, request sent, or connected. */
        linkedinStatus: z.nativeEnum(LinkedInStatus).optional(),
      })
      .optional(),
    kind: z.nativeEnum(LinkedInKind).default('MESSAGE'),
    /** Template text with {{firstName}} fields. With AI on it is the base the AI personalises (may be empty). */
    message: z.string().trim().max(5000).default(''),
    useAi: z.boolean().default(false),
    aiInstructions: optionalText(3000),
    /** Who sends them. Default: each contact's owner, else the person adding them. */
    assigneeId: z.string().max(50).nullish(),
  })
  .superRefine((b, ctx) => {
    if (!b.useAi && !b.message) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['message'], message: 'Write a message or turn on AI' });
    if (b.useAi && !b.message && !b.aiInstructions) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ['aiInstructions'], message: 'Tell the AI what the message is for' });
    }
  });

/** Queue a LinkedIn message for many contacts at once (from the contacts list or a filter). */
router.post('/bulk', async (req, res) => {
  const me = currentUser(req);
  const b = parse(bulkBody, req.body);
  if (!b.contactIds?.length && !b.filter) throw new AppError(422, 'Choose contacts', 'VALIDATION_ERROR');
  if (b.useAi && !aiCredentialsPresent()) throw aiNotConfigured();
  const fixedAssignee = b.assigneeId ? await resolveOwner(me, b.assigneeId) : undefined;

  const f = b.filter;
  const contacts = await prisma.contact.findMany({
    where: {
      workspaceId: me.workspaceId,
      ...(b.contactIds?.length && { id: { in: b.contactIds } }),
      ...(f?.lifecycle && { lifecycle: f.lifecycle }),
      ...(f?.companyId && { companyId: f.companyId }),
      ...(f?.linkedinStatus && { linkedinStatus: f.linkedinStatus }),
      ...(f?.ownerId && { ownerId: f.ownerId === 'none' ? null : f.ownerId }),
      ...(f?.search && {
        OR: [
          { firstName: { contains: f.search } },
          { lastName: { contains: f.search } },
          { email: { contains: f.search } },
          { company: { name: { contains: f.search } } },
        ],
      }),
    },
    include: { company: { select: { name: true } } },
    take: 5000,
  });

  const withUrl = contacts.filter((c) => c.linkedinUrl);
  // Never contact people who said no; never send a second connection request.
  const reachable = withUrl.filter((c) => !c.doNotContact);
  const fresh = b.kind === 'CONNECT' ? reachable.filter((c) => c.linkedinStatus === 'NONE') : reachable;
  // Reps queue messages for their own and unowned contacts only.
  const allowed = fresh.filter((c) => canEditAll(me) || !c.ownerId || c.ownerId === me.id);
  const pending = await prisma.linkedInOutreach.findMany({
    where: { contactId: { in: allowed.map((c) => c.id) }, kind: b.kind, status: { in: ['READY', 'DRAFTING'] } },
    select: { contactId: true },
  });
  const pendingIds = new Set(pending.map((p) => p.contactId));
  const toQueue = allowed.filter((c) => !pendingIds.has(c.id));

  const names = new Map((await prisma.user.findMany({ where: { workspaceId: me.workspaceId }, select: { id: true, name: true } })).map((u) => [u.id, u.name]));
  const data = toQueue.map((c) => {
    const assigneeId = fixedAssignee ?? c.ownerId ?? me.id;
    return {
      workspaceId: me.workspaceId,
      contactId: c.id,
      assigneeId,
      kind: b.kind,
      status: (b.useAi ? 'DRAFTING' : 'READY') as OutreachStatus,
      // With AI, keep the raw template: the worker merges and personalises it.
      message: b.useAi ? b.message : mergeFields(b.message, c, names.get(assigneeId) ?? ''),
      aiPrompt: b.useAi ? (b.aiInstructions ?? null) : null,
    };
  });
  const tooLong = !b.useAi && b.kind === 'CONNECT' ? data.filter((d) => d.message.length > CONNECT_NOTE_LIMIT).length : 0;
  await prisma.linkedInOutreach.createMany({ data });
  res.json({
    matched: contacts.length,
    queued: data.length,
    noLinkedIn: contacts.length - withUrl.length,
    doNotContact: withUrl.length - reachable.length,
    alreadyConnected: reachable.length - fresh.length,
    notYours: fresh.length - allowed.length,
    alreadyQueued: allowed.length - toQueue.length,
    tooLong,
  });
});

async function loadEditable(me: AuthUser, id: string) {
  const item = await prisma.linkedInOutreach.findFirst({ where: { id, workspaceId: me.workspaceId }, include });
  if (!item) throw notFound('LinkedIn message');
  if (!canEditAll(me) && item.assigneeId !== me.id && item.contact.ownerId !== me.id) {
    throw forbidden('Only the assigned rep, the contact owner, a manager or an admin can change this');
  }
  return item;
}

router.patch('/:id', async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const item = await loadEditable(me, id);
  const body = parse(
    z.object({
      message: z.string().trim().min(1).max(5000).optional(),
      status: z.enum(['READY', 'SENT', 'SKIPPED']).optional(),
      assigneeId: z.string().max(50).nullish(),
      /** They accepted the connection request. */
      connected: z.literal(true).optional(),
    }),
    req.body,
  );
  if (body.connected) {
    await prisma.contact.update({ where: { id: item.contactId }, data: { linkedinStatus: 'CONNECTED' } });
    if (item.contact.linkedinStatus !== 'CONNECTED') void leadEvent('LINKEDIN_CONNECTED', me.workspaceId, item.contactId);
  }
  const sending = body.status === 'SENT' && item.status !== 'SENT';
  const updated = await prisma.linkedInOutreach.update({
    where: { id },
    data: {
      ...(body.message !== undefined && { message: body.message, error: null }),
      ...(body.status && { status: body.status, sentAt: body.status === 'SENT' ? new Date() : null }),
      ...(body.assigneeId !== undefined && { assigneeId: await resolveOwner(me, body.assigneeId) }),
    },
    include,
  });
  if (sending && updated.kind === 'CONNECT' && item.contact.linkedinStatus === 'NONE') {
    await prisma.contact.update({ where: { id: item.contactId }, data: { linkedinStatus: 'REQUESTED' } });
  }
  if (sending) {
    await prisma.activity.create({
      data: {
        workspaceId: me.workspaceId,
        authorId: me.id,
        type: 'LINKEDIN',
        subject: updated.kind === 'CONNECT' ? 'LinkedIn connection request' : 'LinkedIn message',
        body: updated.message,
        contactId: updated.contactId,
        completedAt: new Date(),
      },
    });
    void leadEvent('OUTREACH_SENT', me.workspaceId, updated.contactId);
  }
  res.json(updated);
});

/** Rewrite one message with AI, right now (the rep waits a few seconds). */
router.post('/:id/regenerate', async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const item = await loadEditable(me, id);
  const { instructions } = parse(z.object({ instructions: optionalText(3000) }), req.body ?? {});
  const written = await writeMessage({
    workspaceId: me.workspaceId,
    contactId: item.contactId,
    channel: 'LINKEDIN',
    linkedinKind: item.kind,
    baseText: item.message,
    instructions: instructions ?? item.aiPrompt,
    senderName: item.assignee?.name ?? me.name,
  });
  res.json(
    await prisma.linkedInOutreach.update({
      where: { id },
      data: { message: written.body, status: 'READY', error: null, ...(instructions && { aiPrompt: instructions }) },
      include,
    }),
  );
});

router.delete('/:id', async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  await loadEditable(me, id);
  await prisma.linkedInOutreach.delete({ where: { id } });
  res.status(204).end();
});

/** Add one message for one contact (from the contact page's AI writer). */
router.post('/', async (req, res) => {
  const me = currentUser(req);
  const body = parse(
    z.object({ contactId: z.string().max(50), kind: z.nativeEnum(LinkedInKind).default('MESSAGE'), message: z.string().trim().min(1).max(5000) }),
    req.body,
  );
  const contact = await prisma.contact.findFirst({ where: { id: body.contactId, workspaceId: me.workspaceId } });
  if (!contact) throw notFound('Contact');
  if (!contact.linkedinUrl) throw new AppError(422, 'Add a LinkedIn profile link to this contact first', 'VALIDATION_ERROR');
  if (body.kind === 'CONNECT' && body.message.length > CONNECT_NOTE_LIMIT) {
    throw new AppError(422, `LinkedIn connection notes can be at most ${CONNECT_NOTE_LIMIT} characters`, 'VALIDATION_ERROR');
  }
  res.status(201).json(
    await prisma.linkedInOutreach.create({
      data: { workspaceId: me.workspaceId, contactId: contact.id, assigneeId: me.id, kind: body.kind, message: body.message },
      include,
    }),
  );
});

export default router;
