import { env } from '../config/env.js';
import { logger } from './logger.js';
import { prisma } from './prisma.js';

/** Well under the 20 seconds after which shared hosts such as Hostinger close an unused connection. */
const PING_EVERY_MS = 8_000;

/**
 * Keeps the database connections open. Shared hosts close them after seconds of rest and allow only so many new
 * ones an hour (Hostinger: 500), so an app that keeps reconnecting is locked out until the hour is over.
 */
export function keepDatabaseConnected() {
  const size = Number(new URLSearchParams(env.DATABASE_URL.split('?').at(-1)).get('connection_limit')) || 1;
  let running = false;
  const ping = async () => {
    if (running) return;
    running = true;
    // At the same time and not instant, so that each takes a connection of its own
    const results = await Promise.allSettled(Array.from({ length: size }, () => prisma.$queryRaw`SELECT SLEEP(0.05)`));
    const failed = results.find((r) => r.status === 'rejected');
    if (failed) logger.warn({ err: failed.reason }, 'Database keep-alive failed');
    running = false;
  };
  const timer = setInterval(() => void ping(), PING_EVERY_MS);
  return () => clearInterval(timer);
}
