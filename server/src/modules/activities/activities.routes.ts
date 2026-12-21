import { Router } from 'express';
import { ActivityType, Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { idParam, optionalDate, optionalId, optionalText, pageMeta, paginate, parse } from '../../lib/validate.js';
import { AppError, notFound } from '../../lib/errors.js';
import { assertLinks, canEditAll, forbidden, userSummary } from '../../lib/access.js';
import { currentUser, type AuthUser } from '../../middleware/auth.js';

const router = Router();

const activityBody = z.object({
  type: z.nativeEnum(ActivityType),
  subject: z.string().trim().min(1, 'Subject is required').max(200),
  body: optionalText(20000),
  /** Set for something to do (a task, or a call or meeting that is planned). */
  dueAt: optionalDate,
  /** Log as done straight away. Defaults to true for notes, and for anything without a due date. */
  completed: z.boolean().optional(),
  assigneeId: optionalId,
  contactId: optionalId,
  companyId: optionalId,
  dealId: optionalId,
});

const activityInclude = {
  author: userSummary,
  assignee: userSummary,
  contact: { select: { id: true, firstName: true, lastName: true } },
  company: { select: { id: true, name: true } },
  deal: { select: { id: true, title: true } },
} satisfies Prisma.ActivityInclude;

/** Authors and assignees can change an activity; managers and admins can change any. */
const canEditActivity = (me: AuthUser, a: { authorId: string | null; assigneeId: string | null }) =>
  canEditAll(me) || a.authorId === me.id || a.assigneeId === me.id;

async function resolveAssignee(me: AuthUser, assigneeId: string | null | undefined) {
  if (!assigneeId) return assigneeId;
  const user = await prisma.user.findFirst({
    where: { id: assigneeId, workspaceId: me.workspaceId, active: true },
    select: { id: true },
  });
  if (!user) throw new AppError(422, 'That assignee is not an active member of this workspace', 'VALIDATION_ERROR');
  return user.id;
}

const listQuery = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
  contactId: z.string().optional(),
  companyId: z.string().optional(),
  dealId: z.string().optional(),
  assigneeId: z.string().optional(),
  type: z.nativeEnum(ActivityType).optional(),
  /** open: to-dos not done yet. done: completed. all: everything. */
  status: z.enum(['open', 'done', 'all']).default('all'),
  /** Narrow open to-dos by when they're due. */
  due: z.enum(['overdue', 'today', 'upcoming', 'nodate']).optional(),
  /** The caller's local midnight today, so "today" matches their timezone. */
  todayStart: z.coerce.date().optional(),
});

/**
 * Timeline for a contact, company or deal, or the task list. A company's timeline also
 * includes activity logged on its contacts and deals.
 */
router.get('/', async (req, res) => {
  const me = currentUser(req);
  const q = parse(listQuery, req.query);

  const start = q.todayStart ?? new Date(new Date().setHours(0, 0, 0, 0));
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  const dueFilter: Record<string, Prisma.ActivityWhereInput> = {
    overdue: { dueAt: { lt: start } },
    today: { dueAt: { gte: start, lt: end } },
    upcoming: { dueAt: { gte: end } },
    nodate: { dueAt: null },
  };

  const scope: Prisma.ActivityWhereInput[] = [];
  if (q.contactId) scope.push({ contactId: q.contactId });
  if (q.dealId) scope.push({ dealId: q.dealId });
  if (q.companyId)
    scope.push({
      OR: [{ companyId: q.companyId }, { contact: { companyId: q.companyId } }, { deal: { companyId: q.companyId } }],
    });

  const where: Prisma.ActivityWhereInput = {
    workspaceId: me.workspaceId,
    AND: scope,
    ...(q.assigneeId && { assigneeId: q.assigneeId === 'none' ? null : q.assigneeId }),
    ...(q.type && { type: q.type }),
    ...(q.status === 'open' && { completedAt: null }),
    ...(q.status === 'done' && { completedAt: { not: null } }),
    ...(q.due && dueFilter[q.due]),
  };

  const orderBy: Prisma.ActivityOrderByWithRelationInput[] =
    q.status === 'open'
      ? [{ dueAt: { sort: 'asc', nulls: 'last' } }, { createdAt: 'asc' }]
      : [{ completedAt: { sort: 'desc', nulls: 'first' } }, { createdAt: 'desc' }];

  const [total, rows] = await prisma.$transaction([
    prisma.activity.count({ where }),
    prisma.activity.findMany({ where, include: activityInclude, orderBy, ...paginate(q.page, q.pageSize) }),
  ]);
  res.json({ data: rows, meta: pageMeta(q.page, q.pageSize, total) });
});

/** Counts for the task list tabs and the sidebar badge. */
router.get('/summary', async (req, res) => {
  const me = currentUser(req);
  const { assigneeId, todayStart } = parse(
    z.object({ assigneeId: z.string().optional(), todayStart: z.coerce.date().optional() }),
    req.query,
  );
  const start = todayStart ?? new Date(new Date().setHours(0, 0, 0, 0));
  const end = new Date(start.getTime() + 24 * 60 * 60 * 1000);
  const base: Prisma.ActivityWhereInput = {
    workspaceId: me.workspaceId,
    completedAt: null,
    assigneeId: assigneeId === 'none' ? null : (assigneeId ?? me.id),
  };
  const [overdue, today, upcoming, nodate] = await Promise.all([
    prisma.activity.count({ where: { ...base, dueAt: { lt: start } } }),
    prisma.activity.count({ where: { ...base, dueAt: { gte: start, lt: end } } }),
    prisma.activity.count({ where: { ...base, dueAt: { gte: end } } }),
    prisma.activity.count({ where: { ...base, dueAt: null } }),
  ]);
  res.json({ overdue, today, upcoming, nodate });
});

router.post('/', async (req, res) => {
  const me = currentUser(req);
  const body = parse(activityBody, req.body);
  if (!body.contactId && !body.companyId && !body.dealId && !body.dueAt && body.type !== 'TASK') {
    throw new AppError(422, 'Link the activity to a contact, company or deal', 'VALIDATION_ERROR');
  }
  await assertLinks(me.workspaceId, body);
  const { completed, ...data } = body;
  const done = completed ?? (body.type === 'NOTE' || (!body.dueAt && body.type !== 'TASK'));
  const assigneeId = (await resolveAssignee(me, body.assigneeId)) ?? (done ? null : me.id);

  const activity = await prisma.activity.create({
    data: { ...data, assigneeId, workspaceId: me.workspaceId, authorId: me.id, completedAt: done ? new Date() : null },
    include: activityInclude,
  });
  res.status(201).json(activity);
});

router.patch('/:id', async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const body = parse(activityBody.partial(), req.body);
  const current = await prisma.activity.findFirst({ where: { id, workspaceId: me.workspaceId } });
  if (!current) throw notFound('Activity');
  if (!canEditActivity(me, current)) throw forbidden('Only the author, the assignee, a manager or an admin can change this');
  await assertLinks(me.workspaceId, body);
  const { completed, ...data } = body;
  const activity = await prisma.activity.update({
    where: { id },
    data: {
      ...data,
      assigneeId: await resolveAssignee(me, body.assigneeId),
      ...(completed !== undefined && { completedAt: completed ? (current.completedAt ?? new Date()) : null }),
    },
    include: activityInclude,
  });
  res.json(activity);
});

router.delete('/:id', async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const current = await prisma.activity.findFirst({ where: { id, workspaceId: me.workspaceId } });
  if (!current) throw notFound('Activity');
  if (!canEditActivity(me, current)) throw forbidden('Only the author, the assignee, a manager or an admin can delete this');
  await prisma.activity.delete({ where: { id } });
  res.status(204).end();
});

export default router;
