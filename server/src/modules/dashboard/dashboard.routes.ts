import { Router } from 'express';
import { prisma } from '../../lib/prisma.js';
import { userId } from '../../middleware/auth.js';
import { campaignStats } from '../campaigns/campaigns.routes.js';

const router = Router();
const DAYS = 14;

router.get('/stats', async (req, res) => {
  const uid = userId(req);
  const since = new Date();
  since.setUTCHours(0, 0, 0, 0);
  since.setUTCDate(since.getUTCDate() - (DAYS - 1));

  const [contactsByStatus, campaignsByStatus, activeAutomations, messagesByStatus, opened, clicked, series, recent] =
    await Promise.all([
      prisma.contact.groupBy({ by: ['status'], where: { userId: uid }, _count: { _all: true } }),
      prisma.campaign.groupBy({ by: ['status'], where: { userId: uid }, _count: { _all: true } }),
      Promise.all([
        prisma.campaign.count({ where: { userId: uid, status: 'ACTIVE' } }),
        prisma.automation.count({ where: { userId: uid, status: 'ACTIVE' } }),
      ]).then(([campaigns, legacy]) => campaigns + legacy),
      prisma.emailMessage.groupBy({ by: ['status'], where: { userId: uid }, _count: { _all: true } }),
      prisma.emailMessage.count({ where: { userId: uid, openedAt: { not: null } } }),
      prisma.emailMessage.count({ where: { userId: uid, clickedAt: { not: null } } }),
      prisma.$queryRaw<{ day: Date; sent: bigint; opened: unknown; clicked: unknown }[]>`
        SELECT DATE(sentAt) AS day,
               COUNT(*) AS sent,
               SUM(CASE WHEN openedAt IS NOT NULL THEN 1 ELSE 0 END) AS opened,
               SUM(CASE WHEN clickedAt IS NOT NULL THEN 1 ELSE 0 END) AS clicked
        FROM EmailMessage
        WHERE userId = ${uid} AND status = 'SENT' AND sentAt >= ${since}
        GROUP BY DATE(sentAt)
        ORDER BY day ASC`,
      prisma.campaign.findMany({
        where: { userId: uid },
        orderBy: { updatedAt: 'desc' },
        take: 5,
        omit: { html: true },
        include: { list: { select: { id: true, name: true } } },
      }),
    ]);

  const count = <T extends string>(rows: { status: T; _count: { _all: number } }[], status: T) =>
    rows.find((r) => r.status === status)?._count._all ?? 0;
  const sum = (rows: { _count: { _all: number } }[]) => rows.reduce((a, r) => a + r._count._all, 0);

  const sent = count(messagesByStatus, 'SENT');
  const byDay = new Map(
    series.map((r) => [
      new Date(r.day).toISOString().slice(0, 10),
      { sent: Number(r.sent), opened: Number(r.opened ?? 0), clicked: Number(r.clicked ?? 0) },
    ]),
  );
  const days = Array.from({ length: DAYS }, (_, i) => {
    const d = new Date(since);
    d.setUTCDate(d.getUTCDate() + i);
    const key = d.toISOString().slice(0, 10);
    return { date: key, ...(byDay.get(key) ?? { sent: 0, opened: 0, clicked: 0 }) };
  });

  const stats = await campaignStats(recent.map((c) => c.id));

  res.json({
    contacts: {
      total: sum(contactsByStatus),
      subscribed: count(contactsByStatus, 'SUBSCRIBED'),
      unsubscribed: count(contactsByStatus, 'UNSUBSCRIBED'),
    },
    campaigns: {
      total: sum(campaignsByStatus),
      sent: count(campaignsByStatus, 'SENT'),
      scheduled: count(campaignsByStatus, 'SCHEDULED'),
      sending: count(campaignsByStatus, 'SENDING'),
    },
    automations: { active: activeAutomations },
    emails: {
      sent,
      queued: count(messagesByStatus, 'QUEUED') + count(messagesByStatus, 'SENDING'),
      failed: count(messagesByStatus, 'FAILED'),
      opened,
      clicked,
      openRate: sent ? opened / sent : 0,
      clickRate: sent ? clicked / sent : 0,
    },
    series: days,
    recentCampaigns: recent.map((c) => ({ ...c, stats: stats.get(c.id)! })),
  });
});

export default router;
