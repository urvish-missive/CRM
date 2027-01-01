import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { logger } from './logger.js';

const serverRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

/**
 * Brings the database up to date with prisma/migrations: creates the tables in an empty one, does nothing when
 * it is current. Only adds what is missing ("migrate deploy" never resets). Resolves to false if it failed.
 */
export function migrateDatabase(): Promise<boolean> {
  return new Promise((resolve) => {
    let output = '';
    const fail = (err?: Error) => {
      logger.error({ err, output: output.trim().slice(-2000) }, 'Could not update the database tables');
      resolve(false);
    };
    try {
      // config/env.ts has already put the full DATABASE_URL in process.env.
      const cli = createRequire(import.meta.url).resolve('prisma/build/index.js');
      const child = spawn(process.execPath, [cli, 'migrate', 'deploy'], { cwd: serverRoot, env: process.env, stdio: ['ignore', 'pipe', 'pipe'] });
      child.stdout.on('data', (d) => (output += d));
      child.stderr.on('data', (d) => (output += d));
      child.on('error', fail);
      child.on('close', (code) => {
        if (code !== 0) return fail();
        logger.info(output.includes('No pending migrations') ? 'Database tables are up to date' : 'Database tables created or updated');
        resolve(true);
      });
    } catch (err) {
      fail(err as Error);
    }
  });
}
