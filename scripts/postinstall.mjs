// Builds the app right after `npm install` on a host such as Hostinger, which may offer no build command.
// On a development computer (it has server/.env) nothing happens: `npm run dev` needs no build.
import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';

if (existsSync(new URL('../server/.env', import.meta.url))) process.exit(0);
console.log('Building the app (scripts/postinstall.mjs)...');
const { status } = spawnSync('npm run build', { stdio: 'inherit', shell: true });
process.exit(status ?? 1);
