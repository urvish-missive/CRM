import { Router } from 'express';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { notFound } from '../../lib/errors.js';
import { ownRecords, visibleActivities } from '../../lib/access.js';
import { idParam, parse } from '../../lib/validate.js';
import { currentUser } from '../../middleware/auth.js';
import { leadEvent } from '../../services/automations.js';
import { CLOSED_STAGES, scoreLeads } from '../../services/lead-score.js';

/** Views of contacts as leads: who needs attention now, and marking replies. */
const router = Router();
const DAY = 24 * 60 * 60 * 1000;
const QUIET_DAYS = 7;

const card = {
  id: true, firstName: true, lastName: true, email: true, phone: true, jobTitle: true, companyId: true, lifecycle: true, ownerId: true,
  linkedinUrl: true, linkedinStatus: true, unsubscribedAt: true, doNotContact: true, source: true, createdAt: true,
  company: { select: { id: true, name: true } },
  owner: { select: { id: true, name: true } },
} satisfies Prisma.ContactSelect;

const ownerWhere = (ownerId?: string) => (ownerId ? { ownerId: ownerId === 'none' ? null : ownerId } : {});

/** For the dashboard: follow-ups that are due, the hottest leads, and leads that have gone quiet. */
router.get('/attention', async (req, res) => {
  const me = currentUser(req);
  const q = parse(z.object({ ownerId: z.string().max(50).optional(), endOfToday: z.coerce.date().optional() }), req.query);
  const now = new Date();
  // Everyone but an admin sees their own leads and follow-ups, whatever was asked for.
  const ownerId = me.role === 'ADMIN' ? q.ownerId : me.id;
  const due: Prisma.ActivityWhereInput = {
    AND: visibleActivities(me),
    completedAt: null,
    contactId: { not: null },
    dueAt: { lt: q.endOfToday ?? new Date(now.getTime() + DAY) },
    ...(ownerId && { assigneeId: ownerId === 'none' ? null : ownerId }),
  };
  const [rows, followUps, followUpCount] = await Promise.all([
    prisma.contact.findMany({
      where: { workspaceId: me.workspaceId, doNotContact: false, lifecycle: { notIn: CLOSED_STAGES }, ...ownerWhere(ownerId) },
      select: card,
      take: 5000,
    }),
    prisma.activity.findMany({
      where: due,
      select: {
        id: true, subject: true, dueAt: true, authorId: true, assigneeId: true,
        contact: { select: { id: true, firstName: true, lastName: true } },
        assignee: { select: { id: true, name: true } },
      },
      orderBy: { dueAt: 'asc' },
      take: 8,
    }),
    prisma.activity.count({ where: due }),
  ]);
  const scores = await scoreLeads(me.workspaceId, rows, now);
  const leads = rows.map((r) => ({ ...r, score: scores.get(r.id)! }));
  const hot = leads.filter((l) => l.score.level === 'hot').sort((a, b) => b.score.value - a.score.value);
  const quiet = leads
    .filter((l) => l.score.lastTouchAt && now.getTime() - l.score.lastTouchAt.getTime() > QUIET_DAYS * DAY && l.lifecycle !== 'ON_HOLD' && l.lifecycle !== 'NO_RESPONSE')
    .sort((a, b) => b.score.value - a.score.value);
  res.json({
    quietDays: QUIET_DAYS,
    followUps: { total: followUpCount, items: followUps },
    hot: { total: hot.length, items: hot.slice(0, 6) },
    quiet: { total: quiet.length, items: quiet.slice(0, 6) },
  });
});

/** "They replied" (by email, LinkedIn or phone): note it and stop every campaign that is still writing to them. */
router.post('/:id/replied', async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const { channel } = parse(z.object({ channel: z.enum(['EMAIL', 'LINKEDIN']).default('EMAIL') }), req.body ?? {});
  const contact = await prisma.contact.findFirst({ where: { id, ...ownRecords(me) }, select: { id: true } });
  if (!contact) throw notFound('Contact');
  const [stopped] = await prisma.$transaction([
    prisma.campaignEnrollment.updateMany({ where: { contactId: id, status: 'ACTIVE' }, data: { status: 'REPLIED', nextRunAt: null } }),
    prisma.activity.create({
      data: {
        workspaceId: me.workspaceId,
        authorId: me.id,
        type: channel,
        subject: channel === 'LINKEDIN' ? 'Replied on LinkedIn' : 'Replied by email',
        contactId: id,
        completedAt: new Date(),
      },
    }),
  ]);
  void leadEvent('REPLIED', me.workspaceId, id);
  res.json({ campaignsStopped: stopped.count });
});

export default router;
