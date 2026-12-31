/**
 * Sets "Added" to the date from the spreadsheet for contacts imported before the import did that itself.
 * The sheet's date is read from the "Outreach history from …" note the import left on each contact.
 *
 *   npm run fix:added-dates              shows what would change, changes nothing
 *   npm run fix:added-dates -- --apply   makes the changes
 */
// Settings first: they build DATABASE_URL from DB_* before Prisma reads .env.
import '../config/env.js';
import { dateStyleOf, parseAddedDate } from '../lib/added-date.js';
import { prisma } from '../lib/prisma.js';

const apply = process.argv.includes('--apply');
const notes = await prisma.activity.findMany({
  where: { type: 'NOTE', subject: { startsWith: 'Outreach history from ' }, contactId: { not: null } },
  select: { workspaceId: true, contactId: true, body: true, contact: { select: { createdAt: true } } },
});

const byWorkspace = new Map<string, { contactId: string; createdAt: Date; raw: string }[]>();
for (const n of notes) {
  const raw = /^(?:date|date added|added on): (.+)$/im.exec(n.body ?? '')?.[1]?.trim();
  if (!raw || !n.contactId || !n.contact) continue;
  const list = byWorkspace.get(n.workspaceId) ?? [];
  list.push({ contactId: n.contactId, createdAt: n.contact.createdAt, raw });
  byWorkspace.set(n.workspaceId, list);
}

const changes = new Map<string, Date>();
const summary = new Map<string, number>();
for (const list of byWorkspace.values()) {
  const style = dateStyleOf(list.map((x) => x.raw));
  for (const { contactId, createdAt, raw } of list) {
    const date = parseAddedDate(raw, style);
    const known = changes.get(contactId) ?? createdAt;
    const key = `${raw} -> ${date ? date.toISOString().slice(0, 10) : 'left as it is (not a usable date)'}`;
    summary.set(key, (summary.get(key) ?? 0) + 1);
    // Earliest wins: someone listed twice was added when they were first listed.
    if (date && date < known) changes.set(contactId, date);
  }
}

console.log('Date in the file -> Added date, number of contacts');
for (const [k, n] of [...summary].sort()) console.log(`  ${k}  x${n}`);
console.log(`${changes.size} contacts ${apply ? 'to update' : 'would change'}.`);
if (apply) {
  const byDate = new Map<number, string[]>();
  for (const [id, date] of changes) byDate.set(date.getTime(), [...(byDate.get(date.getTime()) ?? []), id]);
  const done = await prisma.$transaction(
    [...byDate].map(([t, ids]) => prisma.contact.updateMany({ where: { id: { in: ids } }, data: { createdAt: new Date(t) } })),
  );
  console.log(`Updated ${done.reduce((n, r) => n + r.count, 0)} contacts.`);
}
await prisma.$disconnect();
