import { Router } from 'express';
import { AutomationTrigger, type Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { AppError, notFound } from '../../lib/errors.js';
import { canUseMailbox, ownRecords, requireRole, userSummary } from '../../lib/access.js';
import { idParam, pageMeta, paginate, parse } from '../../lib/validate.js';
import { currentUser, type AuthUser } from '../../middleware/auth.js';
import { CONNECT_NOTE_LIMIT } from '../../services/ai-writer.js';
import { actionsSchema, conditionsSchema, sweepSoon, type AutomationAction } from '../../services/automations.js';

/**
 * Automation rules. An admin's rules act on every lead; a manager's only on the leads that manager owns.
 * Admins see and change every rule, managers their own.
 */
const router = Router();
const canManage = requireRole('ADMIN', 'MANAGER');
const visibleRules = (me: AuthUser): Prisma.AutomationWhereInput => ({ workspaceId: me.workspaceId, ...(me.role !== 'ADMIN' && { createdById: me.id }) });

const body = z.object({
  name: z.string().trim().min(1, 'Give the rule a name').max(120),
  enabled: z.boolean().default(true),
  trigger: z.nativeEnum(AutomationTrigger),
  conditions: conditionsSchema.default({}),
  actions: actionsSchema,
});
type Body = z.infer<typeof body>;

async function check(me: AuthUser, b: Pick<Body, 'trigger' | 'conditions' | 'actions'>) {
  const { workspaceId } = me;
  const bad = (message: string) => new AppError(422, message, 'VALIDATION_ERROR');
  if ((b.trigger === 'STAGE_CHANGED' || b.trigger === 'NO_ACTIVITY') && !b.conditions.stages.length) throw bad('Choose at least one stage');
  for (const a of b.actions as AutomationAction[]) {
    if (a.type === 'ADD_TO_CAMPAIGN') {
      const c = await prisma.campaign.findFirst({ where: { id: a.campaignId, ...ownRecords(me) }, select: { status: true, sender: { select: { ownerId: true } } } });
      if (!c) throw bad('Choose a campaign');
      if (c.status === 'COMPLETED') throw bad('That campaign has finished. Choose another one, or duplicate it.');
      if (c.sender && !canUseMailbox(me, c.sender.ownerId)) throw bad("That campaign sends from a teammate's mailbox. Choose one that uses yours, or ask an admin.");
    }
    if (a.type === 'ASSIGN_OWNER') {
      const u = await prisma.user.findFirst({ where: { id: a.ownerId, workspaceId, active: true }, select: { id: true } });
      if (!u) throw bad('Choose an active teammate');
    }
    if (a.type === 'QUEUE_LINKEDIN' && a.kind === 'CONNECT' && !a.useAi && a.text.length > CONNECT_NOTE_LIMIT) {
      throw bad(`LinkedIn connection notes can be at most ${CONNECT_NOTE_LIMIT} characters`);
    }
  }
}

router.get('/', async (req, res) => {
  const me = currentUser(req);
  const rules = await prisma.automation.findMany({
    where: visibleRules(me),
    include: { createdBy: userSummary },
    orderBy: { createdAt: 'asc' },
  });
  const ids = rules.map((r) => r.id);
  const [counts, last] = await Promise.all([
    prisma.automationRun.groupBy({ by: ['automationId', 'status'], where: { automationId: { in: ids } }, _count: { _all: true } }),
    prisma.automationRun.groupBy({ by: ['automationId'], where: { automationId: { in: ids } }, _max: { createdAt: true } }),
  ]);
  const count = (id: string, status: string) => counts.find((c) => c.automationId === id && c.status === status)?._count._all ?? 0;
  res.json(
    rules.map((r) => ({
      ...r,
      stats: {
        done: count(r.id, 'DONE'),
        skipped: count(r.id, 'SKIPPED'),
        failed: count(r.id, 'FAILED'),
        waiting: count(r.id, 'PENDING') + count(r.id, 'RUNNING'),
        lastRunAt: last.find((l) => l.automationId === r.id)?._max.createdAt ?? null,
      },
    })),
  );
});

/** What the rules did, newest first: for everyone but an admin, what they did with their own leads. */
router.get('/runs', async (req, res) => {
  const me = currentUser(req);
  const q = parse(
    z.object({ page: z.coerce.number().int().min(1).default(1), pageSize: z.coerce.number().int().min(1).max(100).default(20), automationId: z.string().max(50).optional() }),
    req.query,
  );
  const where: Prisma.AutomationRunWhereInput = {
    automation: { workspaceId: me.workspaceId },
    contact: ownRecords(me),
    ...(q.automationId && { automationId: q.automationId }),
  };
  const [total, data] = await prisma.$transaction([
    prisma.automationRun.count({ where }),
    prisma.automationRun.findMany({
      where,
      include: { automation: { select: { id: true, name: true } }, contact: { select: { id: true, firstName: true, lastName: true } } },
      orderBy: { createdAt: 'desc' },
      ...paginate(q.page, q.pageSize),
    }),
  ]);
  res.json({ data, meta: pageMeta(q.page, q.pageSize, total) });
});

router.post('/', canManage, async (req, res) => {
  const me = currentUser(req);
  const b = parse(body, req.body);
  await check(me, b);
  const rule = await prisma.automation.create({ data: { ...b, workspaceId: me.workspaceId, createdById: me.id } });
  sweepSoon();
  res.status(201).json(rule);
});

router.patch('/:id', canManage, async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const current = await prisma.automation.findFirst({ where: { id, ...visibleRules(me) } });
  if (!current) throw notFound('Automation');
  // Switching on or off sends only { enabled }; the editor sends the whole rule.
  const toggle = z.object({ enabled: z.boolean() }).strict().safeParse(req.body);
  const data = toggle.success ? toggle.data : parse(body, req.body);
  const enabling = data.enabled && !current.enabled;
  if (!toggle.success || enabling) {
    await check(me, toggle.success ? parse(body, { ...current, enabled: true }) : (data as Body));
  }
  const rule = await prisma.automation.update({ where: { id }, data });
  sweepSoon();
  res.json(rule);
});

router.delete('/:id', canManage, async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const gone = await prisma.automation.deleteMany({ where: { id, ...visibleRules(me) } });
  if (!gone.count) throw notFound('Automation');
  res.status(204).end();
});

export default router;
