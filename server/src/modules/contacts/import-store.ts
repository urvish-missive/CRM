import { randomBytes } from 'node:crypto';
import { Prisma, type LifecycleStage, type LinkedInStatus } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';

/**
 * What an import works on. The database can be far away (every request costs a round trip), so everything the import
 * may touch is loaded once, rows are matched and changed in memory, and `save` writes only the differences, in batches.
 */
export interface CompanyRow {
  id: string;
  ownerId: string | null;
  name: string;
  domain: string | null;
  industry: string | null;
  size: string | null;
  city: string | null;
  country: string | null;
}
export interface ContactRow {
  id: string;
  ownerId: string | null;
  companyId: string | null;
  firstName: string;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  jobTitle: string | null;
  source: string | null;
  linkedinUrl: string | null;
  linkedinStatus: LinkedInStatus;
  lifecycle: LifecycleStage;
  doNotContact: boolean;
  notes: string | null;
  createdAt: Date;
}
export interface HistoryRow {
  id: string;
  contactId: string;
  subject: string;
  body: string;
}

const BATCH = 250;
/** The app has five database connections; leave one for everybody else. */
const PARALLEL = 4;

/** Text as the database compares it: capitals, accents and trailing spaces make no difference. */
const same = (v: string) => v.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trimEnd();

let counter = 0;
/** An id like the ones Prisma makes (cuid), so new rows can point at each other before they are saved. */
export function newId() {
  counter = (counter + 1) % 36 ** 4;
  const random = BigInt(`0x${randomBytes(10).toString('hex')}`).toString(36).padStart(12, '0').slice(-12);
  return `c${Date.now().toString(36)}${counter.toString(36).padStart(4, '0')}${random}`;
}

/** Rows by id with how they are in the database, to know what to write. */
class Rows<T extends { id: string }> {
  private before = new Map<string, T>();
  private now = new Map<string, T>();
  constructor(existing: T[]) {
    for (const row of existing) {
      this.before.set(row.id, { ...row });
      this.now.set(row.id, row);
    }
  }
  add(row: T) {
    this.now.set(row.id, row);
    return row;
  }
  all() {
    return [...this.now.values()];
  }
  created() {
    return this.all().filter((r) => !this.before.has(r.id));
  }
  /** Changed rows, those with the same change together. */
  changed() {
    const groups = new Map<string, { ids: string[]; data: Partial<T> }>();
    for (const [id, old] of this.before) {
      const row = this.now.get(id)!;
      const keys = (Object.keys(row) as (keyof T)[]).filter((k) => {
        const [a, b] = [old[k], row[k]];
        return a instanceof Date && b instanceof Date ? a.getTime() !== b.getTime() : a !== b;
      });
      if (!keys.length) continue;
      const data = Object.fromEntries(keys.map((k) => [k, row[k]])) as Partial<T>;
      const key = JSON.stringify(data);
      const group = groups.get(key);
      if (group) group.ids.push(id);
      else groups.set(key, { ids: [id], data });
    }
    return [...groups.values()].flatMap((g) => batches(g.ids).map((ids) => ({ ids, data: g.data })));
  }
}

function batches<T>(list: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < list.length; i += BATCH) out.push(list.slice(i, i + BATCH));
  return out;
}

async function inParallel(jobs: (() => Promise<unknown>)[]) {
  let next = 0;
  await Promise.all(
    Array.from({ length: PARALLEL }, async () => {
      while (next < jobs.length) await jobs[next++]!();
    }),
  );
}

export class ImportStore {
  private companyByName = new Map<string, CompanyRow>();
  private byEmail = new Map<string, ContactRow>();
  private byLinkedIn = new Map<string, ContactRow>();
  private byName = new Map<string, ContactRow>();
  private historyOf = new Map<string, HistoryRow[]>();

  private constructor(
    private workspaceId: string,
    private userId: string,
    private companies: Rows<CompanyRow>,
    private contacts: Rows<ContactRow>,
    private history: Rows<HistoryRow>,
  ) {
    for (const c of companies.all()) if (!this.companyByName.has(same(c.name))) this.companyByName.set(same(c.name), c);
    for (const c of contacts.all()) this.index(c);
    for (const h of history.all()) this.indexHistory(h);
  }

  static async load(workspaceId: string, userId: string, historySubjects: string[]) {
    const oldestFirst = [{ createdAt: 'asc' }, { id: 'asc' }] satisfies Prisma.ContactOrderByWithRelationInput[];
    const [companies, contacts, history] = await Promise.all([
      prisma.company.findMany({
        where: { workspaceId },
        select: { id: true, ownerId: true, name: true, domain: true, industry: true, size: true, city: true, country: true },
        orderBy: oldestFirst,
      }),
      prisma.contact.findMany({
        where: { workspaceId },
        select: {
          id: true, ownerId: true, companyId: true, firstName: true, lastName: true, email: true, phone: true, jobTitle: true, source: true,
          linkedinUrl: true, linkedinStatus: true, lifecycle: true, doNotContact: true, notes: true, createdAt: true,
        },
        orderBy: oldestFirst,
      }),
      prisma.activity.findMany({
        where: { workspaceId, type: 'NOTE', subject: { in: historySubjects }, contactId: { not: null } },
        select: { id: true, contactId: true, subject: true, body: true },
      }),
    ]);
    return new ImportStore(
      workspaceId,
      userId,
      new Rows(companies),
      new Rows(contacts),
      new Rows(history.map((h) => ({ ...h, contactId: h.contactId!, body: h.body ?? '' }))),
    );
  }

  private nameKey = (first: string, last: string | null, companyId: string) => JSON.stringify([same(first), last === null ? null : same(last), companyId]);

  private index(c: ContactRow) {
    const put = (map: Map<string, ContactRow>, key: string) => void (map.has(key) || map.set(key, c));
    if (c.email) put(this.byEmail, same(c.email));
    if (c.linkedinUrl) put(this.byLinkedIn, same(c.linkedinUrl));
    if (c.companyId) put(this.byName, this.nameKey(c.firstName, c.lastName, c.companyId));
  }
  private indexHistory(h: HistoryRow) {
    const list = this.historyOf.get(h.contactId);
    if (list) list.push(h);
    else this.historyOf.set(h.contactId, [h]);
  }

  company(name: string) {
    return this.companyByName.get(same(name));
  }
  addCompany(data: Omit<CompanyRow, 'id'>) {
    const row = this.companies.add({ id: newId(), ...data });
    this.companyByName.set(same(row.name), row);
    return row;
  }

  // An entry can be out of date when the row it points at was changed by an earlier line of the file.
  contactByEmail(email: string) {
    const c = this.byEmail.get(same(email));
    return c?.email && same(c.email) === same(email) ? c : undefined;
  }
  contactByLinkedIn(url: string) {
    const c = this.byLinkedIn.get(same(url));
    return c?.linkedinUrl && same(c.linkedinUrl) === same(url) ? c : undefined;
  }
  contactByName(first: string, last: string | null, companyId: string) {
    const key = this.nameKey(first, last, companyId);
    const c = this.byName.get(key);
    return c?.companyId && this.nameKey(c.firstName, c.lastName, c.companyId) === key ? c : undefined;
  }
  addContact(data: Omit<ContactRow, 'id'>) {
    const row = this.contacts.add({ id: newId(), ...data });
    this.reindex(row);
    return row;
  }
  /** Undefined means: leave as it is. */
  updateContact(row: ContactRow, data: Partial<ContactRow>) {
    Object.assign(row, Object.fromEntries(Object.entries(data).filter(([, v]) => v !== undefined)));
    this.reindex(row);
  }
  private reindex(row: ContactRow) {
    // Drop entries that no longer hold, so this row can take their place
    if (row.email && !this.contactByEmail(row.email)) this.byEmail.delete(same(row.email));
    if (row.linkedinUrl && !this.contactByLinkedIn(row.linkedinUrl)) this.byLinkedIn.delete(same(row.linkedinUrl));
    if (row.companyId && !this.contactByName(row.firstName, row.lastName, row.companyId)) this.byName.delete(this.nameKey(row.firstName, row.lastName, row.companyId));
    this.index(row);
  }

  historyFor(contactId: string, subject: string) {
    return (this.historyOf.get(contactId) ?? []).filter((h) => same(h.subject) === same(subject));
  }
  addHistory(data: Omit<HistoryRow, 'id'>) {
    this.indexHistory(this.history.add({ id: newId(), ...data }));
  }

  /**
   * New companies first, then new contacts, then the rest, because each points at the one before. If the connection
   * drops halfway, importing the file again adds what is missing.
   */
  async save() {
    const { workspaceId, userId } = this;
    await inParallel(
      batches(this.companies.created()).map((rows) => () => prisma.company.createMany({ data: rows.map((r) => ({ ...r, workspaceId, ownerId: userId })) })),
    );
    await inParallel(batches(this.contacts.created()).map((rows) => () => prisma.contact.createMany({ data: rows.map((r) => ({ ...r, workspaceId })) })));
    const completedAt = new Date();
    await inParallel([
      ...batches(this.history.created()).map(
        (rows) => () => prisma.activity.createMany({ data: rows.map((r) => ({ ...r, workspaceId, authorId: userId, type: 'NOTE' as const, completedAt })) }),
      ),
      ...this.companies.changed().map((g) => () => prisma.company.updateMany({ where: { workspaceId, id: { in: g.ids } }, data: g.data })),
      ...this.contacts.changed().map((g) => () => prisma.contact.updateMany({ where: { workspaceId, id: { in: g.ids } }, data: g.data })),
      ...this.history.changed().map((g) => () => prisma.activity.updateMany({ where: { workspaceId, id: { in: g.ids } }, data: g.data })),
    ]);
  }
}
