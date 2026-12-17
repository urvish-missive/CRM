import { env } from '../config/env.js';
import { logger } from '../lib/logger.js';
import { prisma } from '../lib/prisma.js';
import { QUEUES, registerQueueWakeup, type QueueName } from '../queues/index.js';
import { processRunStep } from '../services/automation-engine.js';
import { dispatchCampaign } from '../services/campaign-dispatch.js';
import { deliverMessage, sweepStaleMessages } from '../services/delivery.js';

interface QueueConfig {
  queue: QueueName;
  concurrency: number;
  baseBackoffMs: number;
  pollMs: number;
  ratePerSecond?: number;
  handler: (payload: Record<string, unknown>) => Promise<void>;
}

const sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));
const errorMessage = (err: unknown) => (err instanceof Error ? err.message : String(err)).slice(0, 2000);

class RateLimiter {
  private timestamps: number[] = [];

  constructor(private readonly maxPerSecond: number) {}

  async waitTurn(): Promise<void> {
    if (this.maxPerSecond <= 0) return;
    for (;;) {
      const now = Date.now();
      this.timestamps = this.timestamps.filter((t) => now - t < 1000);
      if (this.timestamps.length < this.maxPerSecond) {
        this.timestamps.push(now);
        return;
      }
      const waitMs = Math.max(25, 1000 - (now - this.timestamps[0]!));
      await sleep(waitMs);
    }
  }
}

async function claimNextJob(queue: QueueName) {
  for (let i = 0; i < 3; i++) {
    const candidate = await prisma.job.findFirst({
      where: { queue, status: 'PENDING', runAt: { lte: new Date() } },
      orderBy: [{ runAt: 'asc' }, { createdAt: 'asc' }],
      select: { id: true, payload: true, attempts: true, maxAttempts: true },
    });
    if (!candidate) return null;

    const claimed = await prisma.job.updateMany({
      where: { id: candidate.id, status: 'PENDING' },
      data: { status: 'RUNNING', lockedAt: new Date(), attempts: { increment: 1 } },
    });
    if (claimed.count > 0) {
      return { ...candidate, attempts: candidate.attempts + 1 };
    }
  }
  return null;
}

async function runMaintenance() {
  const now = Date.now();
  const staleLockCutoff = new Date(now - 15 * 60 * 1000);
  const completedCutoff = new Date(now - 24 * 60 * 60 * 1000);

  // Recover jobs left RUNNING if the Node process restarted mid-execution.
  const stuck = await prisma.job.findMany({
    where: { status: 'RUNNING', lockedAt: { lt: staleLockCutoff } },
    select: { id: true, attempts: true, maxAttempts: true },
    take: 200,
  });
  for (const job of stuck) {
    await prisma.job.update({
      where: { id: job.id },
      data:
        job.attempts < job.maxAttempts
          ? { status: 'PENDING', lockedAt: null, runAt: new Date() }
          : { status: 'FAILED', lockedAt: null, lastError: 'Job timed out or worker restarted' },
    });
  }

  await prisma.job.deleteMany({
    where: { status: 'COMPLETED', updatedAt: { lt: completedCutoff } },
  });

  await sweepStaleMessages();
}

export function startWorkers() {
  let stopped = false;
  const active = new Set<Promise<void>>();
  const timers = new Map<QueueName, NodeJS.Timeout>();
  const running = new Map<QueueName, number>();

  const configs: QueueConfig[] = [
    {
      queue: QUEUES.send,
      concurrency: 5,
      baseBackoffMs: 15_000,
      pollMs: 1000,
      ratePerSecond: env.SEND_RATE_PER_SECOND,
      handler: (p) => deliverMessage(String(p.messageId)),
    },
    {
      queue: QUEUES.campaign,
      concurrency: 2,
      baseBackoffMs: 30_000,
      pollMs: 2000,
      handler: (p) => dispatchCampaign(String(p.campaignId)),
    },
    {
      queue: QUEUES.automation,
      concurrency: 10,
      baseBackoffMs: 30_000,
      pollMs: 2000,
      handler: (p) => processRunStep(String(p.runId), Number(p.step)),
    },
  ];

  const byQueue = new Map(configs.map((c) => [c.queue, c]));
  const limiters = new Map(configs.map((c) => [c.queue, c.ratePerSecond ? new RateLimiter(c.ratePerSecond) : null]));

  async function processOne(cfg: QueueConfig): Promise<boolean> {
    if (stopped) return false;
    const limiter = limiters.get(cfg.queue);
    if (limiter) await limiter.waitTurn();
    if (stopped) return false;

    const job = await claimNextJob(cfg.queue);
    if (!job) return false;

    try {
      await cfg.handler((job.payload ?? {}) as Record<string, unknown>);
      await prisma.job.update({
        where: { id: job.id },
        data: { status: 'COMPLETED', lockedAt: null, lastError: null },
      });
    } catch (err) {
      const msg = errorMessage(err);
      logger.warn(
        { queue: cfg.queue, jobId: job.id, attempts: job.attempts, maxAttempts: job.maxAttempts, err: msg },
        'Job failed',
      );
      const canRetry = job.attempts < job.maxAttempts;
      const delayMs = cfg.baseBackoffMs * Math.pow(2, Math.max(0, job.attempts - 1));
      await prisma.job.update({
        where: { id: job.id },
        data: canRetry
          ? { status: 'PENDING', lockedAt: null, runAt: new Date(Date.now() + delayMs), lastError: msg }
          : { status: 'FAILED', lockedAt: null, lastError: msg },
      });
    }
    return true;
  }

  const backoffUntil = new Map<QueueName, number>();

  function spawnWorker(cfg: QueueConfig) {
    running.set(cfg.queue, (running.get(cfg.queue) ?? 0) + 1);
    const task = (async () => {
      try {
        let first = true;
        while (!stopped) {
          const didWork = await processOne(cfg);
          if (!didWork) break;
          // On the first job found during a poll, fan out remaining concurrency slots.
          if (first) {
            first = false;
            const current = running.get(cfg.queue) ?? 0;
            for (let i = current; i < cfg.concurrency; i++) {
              spawnWorker(cfg);
            }
          }
        }
      } catch (err) {
        const nextTry = Date.now() + 15_000;
        const prevBackoff = backoffUntil.get(cfg.queue) ?? 0;
        backoffUntil.set(cfg.queue, nextTry);
        if (Date.now() >= prevBackoff) {
          logger.error({ queue: cfg.queue, err: errorMessage(err) }, 'Worker poll failed; backing off 15s');
        }
      } finally {
        running.set(cfg.queue, Math.max(0, (running.get(cfg.queue) ?? 1) - 1));
      }
    })().finally(() => {
      active.delete(task);
    });
    active.add(task);
  }

  function scheduleDrain(queue: QueueName, eager = false) {
    if (stopped) return;
    if (!eager && Date.now() < (backoffUntil.get(queue) ?? 0)) return;
    const cfg = byQueue.get(queue);
    if (!cfg) return;

    const current = running.get(queue) ?? 0;
    if (current >= cfg.concurrency) return;

    // On idle poll ticks, probe with a single worker first to avoid redundant DB queries.
    const slots = eager ? cfg.concurrency - current : current === 0 ? 1 : 0;
    for (let i = 0; i < slots; i++) {
      spawnWorker(cfg);
    }
  }

  for (const cfg of configs) {
    const interval = setInterval(() => scheduleDrain(cfg.queue), cfg.pollMs);
    timers.set(cfg.queue, interval);
    scheduleDrain(cfg.queue);
  }

  registerQueueWakeup((queue) => scheduleDrain(queue, true));

  const maintenanceStartup = setTimeout(() => {
    if (!stopped) void runMaintenance().catch((err) => logger.error({ err }, 'Maintenance sweep failed'));
  }, 15_000);
  const maintenanceTimer = setInterval(() => {
    if (!stopped) void runMaintenance().catch((err) => logger.error({ err }, 'Maintenance sweep failed'));
  }, 5 * 60 * 1000);

  logger.info({ queues: Object.values(QUEUES) }, 'MySQL queue workers started');

  return {
    close: async () => {
      stopped = true;
      registerQueueWakeup(null);
      clearTimeout(maintenanceStartup);
      clearInterval(maintenanceTimer);
      for (const timer of timers.values()) clearInterval(timer);
      timers.clear();
      await Promise.allSettled([...active]);
    },
  };
}
