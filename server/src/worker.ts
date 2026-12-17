// Standalone queue worker process. Run with RUN_WORKERS_IN_API=false on the API in production
// so sending can scale independently of HTTP traffic.
import './config/env.js';
import { logger } from './lib/logger.js';
import { prisma } from './lib/prisma.js';
import { closeQueues } from './queues/index.js';
import { startWorkers } from './workers/index.js';

const workers = startWorkers();

async function shutdown(signal: string) {
  logger.info({ signal }, 'Worker shutting down');
  try {
    await workers.close();
    await closeQueues();
    await prisma.$disconnect();
  } finally {
    process.exit(0);
  }
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
