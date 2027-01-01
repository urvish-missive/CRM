import { env, isProd } from './config/env.js';
import { createApp } from './app.js';
import { keepDatabaseConnected } from './lib/keep-alive.js';
import { logger } from './lib/logger.js';
import { migrateDatabase } from './lib/migrate.js';
import { prisma } from './lib/prisma.js';
import { startOutreachWorker } from './services/outreach-worker.js';
import { startReplyReader } from './services/reply-reader.js';

const app = createApp();
let stopWorker = () => {};
let stopReplyReader = () => {};
let stopKeepAlive = () => {};
const server = app.listen(env.PORT, () => {
  logger.info(`API listening on http://localhost:${env.PORT}`);
});

let shuttingDown = false;
async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, 'Shutting down');
  stopWorker();
  stopReplyReader();
  stopKeepAlive();
  server.close();
  try {
    await prisma.$disconnect();
  } finally {
    process.exit(0);
  }
}

process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('unhandledRejection', (err) => logger.error({ err }, 'Unhandled rejection'));

// Listening comes first, so the host sees a running app while a new database gets its tables.
// In development you run the migrations yourself (npm run db:deploy).
// No top-level await here: hosts that load this file with require() can't handle it.
void (isProd ? migrateDatabase() : Promise.resolve(true)).then(() => {
  if (shuttingDown) return;
  stopKeepAlive = keepDatabaseConnected();
  stopWorker = startOutreachWorker();
  stopReplyReader = startReplyReader();
});
