import ExcelJS from 'exceljs';
import { parse as parseCsv } from 'csv-parse/sync';
import { LifecycleStage, LinkedInStatus } from '@prisma/client';
import { z } from 'zod';
import { canEditOwned } from '../../lib/access.js';
import { dateStyleOf, parseAddedDate } from '../../lib/added-date.js';
import { guessCountry } from '../../lib/country.js';
import type { AuthUser } from '../../middleware/auth.js';
import { badRequest } from '../../lib/errors.js';
import { normalizeLinkedInUrl } from '../../lib/linkedin.js';
import { prisma } from '../../lib/prisma.js';

/**
 * Contact import from CSV or Excel (.xlsx, every sheet). Built for real prospect lists: it recognises common column
 * names, ignores placeholders like "NA" or "Not found", reads mailto: and hyperlinked cells, turns bare LinkedIn ids
 * into profile links, keeps rows that only name a company as companies, and records outreach history columns
 * (email sent, LinkedIn connection status, lead status) on the contact. A "Date added" column becomes the Added date.
 */

type Field =
  | 'firstName' | 'lastName' | 'fullName' | 'email' | 'phone' | 'company' | 'jobTitle' | 'source' | 'lifecycle'
  | 'notes' | 'linkedinUrl' | 'website' | 'industry' | 'companySize' | 'city' | 'state' | 'country' | 'seniority'
  | 'interests' | 'linkedinStatus' | 'leadStatus' | 'emailSent' | 'dateAdded' | 'followUp' | 'whatsapp';

const ALIASES: Record<string, Field> = {
  email: 'email', emailaddress: 'email', mail: 'email', workemail: 'email', businessemail: 'email',
  firstname: 'firstName', fname: 'firstName', givenname: 'firstName',
  lastname: 'lastName', lname: 'lastName', surname: 'lastName', familyname: 'lastName',
  name: 'fullName', fullname: 'fullName', personname: 'fullName', contactname: 'fullName', prospectname: 'fullName', leadname: 'fullName',
  company: 'company', companyname: 'company', organization: 'company', organisation: 'company', account: 'company', accountname: 'company',
  phone: 'phone', phonenumber: 'phone', mobile: 'phone', mobilephone: 'phone', telephone: 'phone', landline: 'phone',
  landlinephone: 'phone', workphone: 'phone', directphone: 'phone', cellphone: 'phone', contactnumber: 'phone',
  title: 'jobTitle', jobtitle: 'jobTitle', position: 'jobTitle', role: 'jobTitle', designation: 'jobTitle',
  source: 'source', leadsource: 'source',
  stage: 'lifecycle', lifecycle: 'lifecycle', lifecyclestage: 'lifecycle', status: 'lifecycle',
  notes: 'notes', note: 'notes', comments: 'notes', remarks: 'notes',
  linkedin: 'linkedinUrl', linkedinurl: 'linkedinUrl', linkedinprofile: 'linkedinUrl', linkedinprofileurl: 'linkedinUrl',
  linkedinlink: 'linkedinUrl', profileurl: 'linkedinUrl', profilelink: 'linkedinUrl', personlinkedinurl: 'linkedinUrl', linkedinid: 'linkedinUrl',
  website: 'website', companywebsite: 'website', companyurl: 'website', domain: 'website', companydomain: 'website', url: 'website',
  industry: 'industry', category: 'industry', companyindustry: 'industry', companyindustrytype: 'industry', sector: 'industry',
  companysize: 'companySize', employees: 'companySize', employeecount: 'companySize', size: 'companySize', headcount: 'companySize',
  city: 'city', state: 'state', region: 'state', province: 'state', country: 'country',
  seniority: 'seniority', technologyinterest: 'interests', interests: 'interests', interest: 'interests',
  linkedinconnectionstatus: 'linkedinStatus', linkedinstatus: 'linkedinStatus', connectionstatus: 'linkedinStatus',
  leadstatus: 'leadStatus', prospectstatus: 'leadStatus', outcome: 'leadStatus', response: 'leadStatus',
  emailsent: 'emailSent', emailsentdate: 'emailSent',
  whatsapp: 'whatsapp', whatsappmessage: 'whatsapp', whatsappstatus: 'whatsapp',
  date: 'dateAdded', dateadded: 'dateAdded', addedon: 'dateAdded',
};

const headerKey = (h: string) =>
  h.toLowerCase().replace(/\(.*?\)/g, '').replace(/[^a-z0-9]/g, '').replace(/^(followup|finalfollowup)\d*$/, 'followup');
const fieldFor = (h: string): Field | undefined => (headerKey(h) === 'followup' ? 'followUp' : ALIASES[headerKey(h)]);

/** One spreadsheet cell: its text, plus the link behind it when it is a hyperlink. */
interface Cell {
  text: string;
  link?: string;
}
interface Table {
  sheet: string | null;
  header: string[];
  /** Spreadsheet row number of each data row, for messages. */
  rows: { line: number; cells: Cell[] }[];
}

const PLACEHOLDER = /^(n\/?a|na|none|nil|null|not ?found|not available|unknown|tbd|#n\/a|-+|—|\?|0)$/i;
const clean = (v: string | undefined) => {
  const t = v?.replace(/\s+/g, ' ').trim() ?? '';
  return PLACEHOLDER.test(t) ? '' : t;
};

function cellOf(value: ExcelJS.CellValue): Cell {
  if (value == null) return { text: '' };
  if (typeof value === 'string') return { text: value };
  if (typeof value === 'number') return { text: Number.isInteger(value) ? value.toFixed(0) : String(value) };
  if (typeof value === 'boolean') return { text: value ? 'Yes' : 'No' };
  if (value instanceof Date) return { text: value.toISOString().slice(0, 10) };
  if ('richText' in value) return { text: value.richText.map((r) => r.text).join('') };
  if ('hyperlink' in value) {
    const inner = typeof value.text === 'object' ? cellOf(value.text as ExcelJS.CellValue).text : String(value.text ?? '');
    return { text: inner, link: value.hyperlink };
  }
  if ('formula' in value || 'sharedFormula' in value) return cellOf((value as ExcelJS.CellFormulaValue).result as ExcelJS.CellValue);
  return { text: '' };
}

async function readTables(file: { buffer: Buffer; originalname: string; mimetype: string }): Promise<Table[]> {
  const isExcel = /\.xlsx$/i.test(file.originalname) || /spreadsheetml/i.test(file.mimetype);
  if (/\.xls$/i.test(file.originalname)) throw badRequest('Old .xls files are not supported. Save it as .xlsx or .csv and try again.');

  const grids: { sheet: string | null; lines: { line: number; cells: Cell[] }[] }[] = [];
  if (isExcel) {
    const wb = new ExcelJS.Workbook();
    try {
      await wb.xlsx.load(file.buffer as unknown as ArrayBuffer);
    } catch (err) {
      throw badRequest(`Could not read the Excel file: ${(err as Error).message}`);
    }
    for (const ws of wb.worksheets) {
      if (ws.state && ws.state !== 'visible') continue;
      const lines: { line: number; cells: Cell[] }[] = [];
      ws.eachRow({ includeEmpty: false }, (row, line) => {
        const cells: Cell[] = [];
        row.eachCell({ includeEmpty: true }, (cell, col) => {
          cells[col - 1] = cellOf(cell.value);
        });
        lines.push({ line, cells });
      });
      grids.push({ sheet: ws.name, lines });
    }
  } else {
    let records: string[][];
    try {
      records = parseCsv(file.buffer, { skip_empty_lines: true, bom: true, relax_column_count: true });
    } catch (err) {
      throw badRequest(`Could not read the CSV file: ${(err as Error).message}`);
    }
    grids.push({ sheet: null, lines: records.map((r, i) => ({ line: i + 1, cells: r.map((text) => ({ text })) })) });
  }

  const tables: Table[] = [];
  for (const g of grids) {
    // The header is the first of the top rows that names at least two columns we know.
    const top = g.lines.slice(0, 10);
    const hi = top.findIndex((l) => l.cells.filter((c) => c && fieldFor(c.text ?? '')).length >= 2);
    if (hi < 0) continue;
    const header = g.lines[hi]!.cells.map((c) => c?.text.trim() ?? '');
    const rows = g.lines.slice(hi + 1).filter((l) => l.cells.some((c) => c && clean(c.link ?? c.text)));
    if (rows.length) tables.push({ sheet: g.sheet, header, rows });
  }
  return tables;
}

/** Excel stores dates as day numbers (46065 = 12 Feb 2026); show them as dates. */
function readableDate(v: string) {
  const n = Number(v);
  if (Number.isFinite(n) && n > 30000 && n < 80000) return new Date(Math.round((n - 25569) * 86400000)).toISOString().slice(0, 10);
  return v;
}

const emailSchema = z.string().email();
function cleanEmail(raw: string) {
  const candidates = raw.replace(/^mailto:/i, '').split(/[\s;,/|]+/).map((s) => s.replace(/^mailto:/i, '').trim().toLowerCase());
  return candidates.find((c) => c.includes('@') && emailSchema.safeParse(c).success) ?? null;
}
function domainOf(raw: string) {
  try {
    const host = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`).hostname.replace(/^www\./i, '');
    return host.includes('.') ? host.slice(0, 150) : null;
  } catch {
    return null;
  }
}
const statusRank: Record<LinkedInStatus, number> = { NONE: 0, REQUESTED: 1, CONNECTED: 2 };
export function parseLinkedInStatus(raw: string): LinkedInStatus | null {
  if (/accept|connected|connection made/i.test(raw)) return 'CONNECTED';
  if (/sent|inmail|pending|request|invited/i.test(raw)) return 'REQUESTED';
  return null;
}
export const NOT_INTERESTED = /not\s*int|not looking|no interest|unsubscrib|do not contact|don'?t contact|\bdnc\b|remove me|wrong person/i;
const INTERESTED = /interest|meeting|demo|call (booked|scheduled)/i;

/** Stage names used before the lead statuses, so older spreadsheets still import. */
const OLD_STAGES: Record<string, LifecycleStage> = {
  LEAD: 'NEW_LEAD', QUALIFIED: 'INTERESTED', OPPORTUNITY: 'NEGOTIATION', CUSTOMER: 'CONVERTED_WON', CHURNED: 'LOST_NOT_CONVERTED',
  WON: 'CONVERTED_WON', CONVERTED: 'CONVERTED_WON', LOST: 'LOST_NOT_CONVERTED',
};

/** "Follow-up Pending", "converted - won", "NEW_LEAD" → the stage; null when it isn't one. */
export function parseStage(value: string | undefined): LifecycleStage | null {
  const key = (value ?? '').toUpperCase().replace(/[^A-Z]+/g, '_').replace(/^_|_$/g, '');
  return key in LifecycleStage ? (key as LifecycleStage) : (OLD_STAGES[key] ?? null);
}

export interface ImportResult {
  total: number;
  created: number;
  updated: number;
  companiesOnly: number;
  skipped: number;
  sheets: { name: string | null; rows: number }[];
  errors: { row: string; message: string }[];
  warnings: { row: string; message: string }[];
}

export async function importContacts(
  me: AuthUser,
  file: { buffer: Buffer; originalname: string; mimetype: string },
): Promise<ImportResult> {
  const tables = await readTables(file);
  if (!tables.length) throw badRequest('No rows found. The first row of each sheet should hold column names such as Name, Email or LinkedIn.');
  const total = tables.reduce((n, t) => n + t.rows.length, 0);
  if (total > 20000) throw badRequest('Import at most 20,000 rows at a time');

  const errors: ImportResult['errors'] = [];
  const warnings: ImportResult['warnings'] = [];
  const companyIds = new Map<string, string>();
  let created = 0;
  let updated = 0;
  let companiesOnly = 0;

  type CompanyInfo = { website?: string; industry?: string; size?: string; city?: string; country?: string };
  async function companyIdFor(name: string, info: CompanyInfo) {
    const clean = name.slice(0, 150);
    const key = clean.toLowerCase();
    const domain = info.website ? domainOf(info.website) : null;
    const details = {
      domain,
      industry: info.industry?.slice(0, 100) || null,
      size: info.size?.replace(/\s*(people|employees)\b/gi, '').split(';')[0]!.trim().slice(0, 30) || null,
      city: info.city?.slice(0, 100) || null,
      country: info.country?.slice(0, 100) || null,
    };
    const existing = companyIds.has(key)
      ? await prisma.company.findUnique({ where: { id: companyIds.get(key)! } })
      : await prisma.company.findFirst({ where: { workspaceId: me.workspaceId, name: clean } });
    if (existing) {
      // Only fill in what the company is missing.
      const fill = Object.fromEntries(Object.entries(details).filter(([k, v]) => v && !existing[k as keyof typeof existing]));
      if (Object.keys(fill).length) await prisma.company.update({ where: { id: existing.id }, data: fill });
      companyIds.set(key, existing.id);
      return existing.id;
    }
    const createdCompany = await prisma.company.create({
      data: { workspaceId: me.workspaceId, name: clean, ownerId: me.id, ...details },
      select: { id: true },
    });
    companyIds.set(key, createdCompany.id);
    return createdCompany.id;
  }

  // Judged over the whole file: a sheet can hold only ambiguous dates
  const dateStyle = dateStyleOf(
    tables.flatMap((t) => {
      const at = t.header.flatMap((h, i) => (fieldFor(h) === 'dateAdded' ? [i] : []));
      return t.rows.flatMap((row) => at.map((i) => readableDate(clean(row.cells[i]?.text))));
    }),
  );

  for (const table of tables) {
    const fields = table.header.map(fieldFor);
    for (const { line, cells } of table.rows) {
      const where = table.sheet ? `${table.sheet}, row ${line}` : `Row ${line}`;
      const r: Partial<Record<Field, string>> = {};
      const history: string[] = [];
      const loose: string[] = [];
      let section = '';
      let rowLinkedIn: string | null = null;

      // Cells can go on past the last heading
      for (let i = 0; i < Math.max(fields.length, cells.length); i++) {
        const field = fields[i];
        const cell = cells[i];
        const header = table.header[i] || `Column ${i + 1}`;
        // Links hidden behind cell text (a "LinkedIn" label, a hyperlinked name) still count.
        if (cell?.link && !rowLinkedIn) rowLinkedIn = normalizeLinkedInUrl(cell.link);
        if (!table.header[i] && cell) {
          // A sentence typed under a column without a heading is a note
          const text = clean(cell.text);
          if (text.length >= 15 && /\p{L} \p{L}/u.test(text)) loose.push(text);
        }
        if (!field || !cell) continue;
        const useLink = field === 'linkedinUrl' || field === 'email' || field === 'website';
        const value = clean(useLink && cell.link ? cell.link : cell.text);
        if (field === 'emailSent') section = 'Email';
        if (field === 'linkedinStatus') section = 'LinkedIn';
        if (!value) continue;
        if (field === 'emailSent' || field === 'followUp' || field === 'linkedinStatus' || field === 'leadStatus' || field === 'whatsapp' || field === 'dateAdded') {
          const label = field === 'followUp' && section ? `${section} ${header.toLowerCase()}` : header;
          history.push(`${label}: ${readableDate(value)}`);
        }
        if (field === 'followUp') continue;
        // Several columns can mean the same thing (mobile and landline phone): the first filled one wins.
        if (!r[field]) r[field] = value;
      }

      let firstName = r.firstName;
      let lastName = r.lastName;
      if (!firstName && r.fullName) {
        const [first, ...rest] = r.fullName.split(' ');
        firstName = first;
        lastName ||= rest.join(' ');
      }

      let mail: string | null = null;
      if (r.email) {
        mail = cleanEmail(r.email);
        if (!mail) warnings.push({ row: where, message: `"${r.email.slice(0, 80)}" is not an email address; imported without email` });
      }

      let linkedinUrl = r.linkedinUrl ? normalizeLinkedInUrl(r.linkedinUrl) : null;
      const badLinkedIn = Boolean(r.linkedinUrl && !linkedinUrl);
      linkedinUrl ??= rowLinkedIn;

      const companyName = r.company?.slice(0, 150);
      const companyInfo: CompanyInfo = {
        website: r.website,
        industry: r.industry,
        size: r.companySize,
        city: [r.city, r.state].filter(Boolean).join(', ') || undefined,
        country: r.country ?? guessCountry([r.city, r.state].filter(Boolean).join(', '), table.sheet),
      };

      const hasPerson = Boolean(firstName || mail || linkedinUrl);
      if (!hasPerson) {
        if (companyName) {
          await companyIdFor(companyName, companyInfo);
          companiesOnly++;
        } else {
          errors.push({ row: where, message: 'No name, email, LinkedIn profile or company' });
        }
        continue;
      }

      // Only worth mentioning for a person (company rows often hold a LinkedIn search link).
      if (badLinkedIn) warnings.push({ row: where, message: `LinkedIn "${r.linkedinUrl!.slice(0, 60)}" is not a person's profile link; left out` });

      firstName ||= mail?.split('@')[0];
      // Name from the LinkedIn profile id ("jane-doe-1a2b" -> "Jane Doe") when the row has none.
      if (!firstName && linkedinUrl) {
        const slug = linkedinUrl.split('/').filter(Boolean).pop() ?? '';
        const words = slug
          .split('-')
          .filter((p) => /^\p{L}+$/u.test(p))
          .slice(0, 2)
          .map((w) => w[0]!.toUpperCase() + w.slice(1).toLowerCase());
        firstName = words[0];
        lastName ||= words[1];
      }
      if (!firstName) {
        errors.push({ row: where, message: 'No usable name' });
        continue;
      }

      const leadStatus = r.leadStatus ?? '';
      const doNotContact = NOT_INTERESTED.test(leadStatus);
      const interested = !doNotContact && INTERESTED.test(leadStatus);
      const liStatus = r.linkedinStatus ? parseLinkedInStatus(r.linkedinStatus) : null;
      const stageGiven = parseStage(r.lifecycle) ?? parseStage(leadStatus);
      const lifecycle = stageGiven ?? (interested ? 'INTERESTED' : undefined);
      const noteText =
        [r.notes, ...loose, r.seniority && `Seniority: ${r.seniority}`, r.interests && `Interests: ${r.interests}`].filter(Boolean).join('\n') ||
        undefined;

      const addedAt = r.dateAdded ? parseAddedDate(readableDate(r.dateAdded), dateStyle) : null;
      if (r.dateAdded && !addedAt) {
        warnings.push({ row: where, message: `"${r.dateAdded.slice(0, 40)}" is not a usable date added (unreadable or in the future); the import date is used` });
      }

      const data = {
        firstName: firstName.slice(0, 100),
        lastName: lastName?.slice(0, 100) || null,
        phone: r.phone?.slice(0, 50) || undefined,
        jobTitle: r.jobTitle?.slice(0, 120) || undefined,
        source: (r.source || table.sheet || '').slice(0, 100) || undefined,
        linkedinUrl: linkedinUrl ?? undefined,
        companyId: companyName ? await companyIdFor(companyName, companyInfo) : undefined,
      };

      // Same person: same email, else same LinkedIn profile, else same name at the same company.
      const select = { id: true, ownerId: true, email: true, notes: true, lifecycle: true, linkedinStatus: true, createdAt: true } as const;
      const existing =
        (mail ? await prisma.contact.findFirst({ where: { workspaceId: me.workspaceId, email: mail }, select }) : null) ??
        (linkedinUrl ? await prisma.contact.findFirst({ where: { workspaceId: me.workspaceId, linkedinUrl }, select }) : null) ??
        (!mail && !linkedinUrl && data.companyId
          ? await prisma.contact.findFirst({
              where: { workspaceId: me.workspaceId, firstName: data.firstName, lastName: data.lastName, companyId: data.companyId },
              select,
            })
          : null);

      let contactId: string;
      if (existing) {
        if (!canEditOwned(me, existing.ownerId)) {
          errors.push({ row: where, message: `${mail ?? linkedinUrl ?? data.firstName} belongs to another rep and was left unchanged` });
          continue;
        }
        await prisma.contact.update({
          where: { id: existing.id },
          data: {
            ...data,
            // Never overwrite an email, never move a LinkedIn status or stage backwards, append new notes.
            ...(!existing.email && mail && { email: mail }),
            // First time they were listed counts as the day they were added
            ...(addedAt && addedAt < existing.createdAt && { createdAt: addedAt }),
            ...(liStatus && statusRank[liStatus] > statusRank[existing.linkedinStatus] && { linkedinStatus: liStatus }),
            ...(lifecycle && (stageGiven || existing.lifecycle === 'NEW_LEAD') && { lifecycle }),
            ...(doNotContact && { doNotContact: true }),
            ...(noteText && !existing.notes?.includes(noteText) && { notes: existing.notes ? `${existing.notes}\n\n${noteText}` : noteText }),
          },
        });
        contactId = existing.id;
        updated++;
      } else {
        const c = await prisma.contact.create({
          data: {
            ...data,
            email: mail,
            notes: noteText,
            ...(addedAt && { createdAt: addedAt }),
            lifecycle,
            linkedinStatus: liStatus ?? 'NONE',
            doNotContact,
            workspaceId: me.workspaceId,
            ownerId: me.id,
          },
          select: { id: true },
        });
        contactId = c.id;
        created++;
      }

      // Keep the sheet's outreach history on the contact's timeline (once, however often the file is imported).
      if (history.length) {
        const body = history.join('\n');
        const subject = `Outreach history from ${table.sheet ?? 'import'}`.slice(0, 200);
        const earlier = await prisma.activity.findMany({ where: { contactId, type: 'NOTE', subject }, select: { id: true, body: true } });
        // The same entry, or an older one that this row only adds lines to
        const same = earlier.find((a) => a.body === body) ?? earlier.find((a) => a.body?.split('\n').every((l) => history.includes(l)));
        if (same) {
          if (same.body !== body) await prisma.activity.update({ where: { id: same.id }, data: { body } });
        } else {
          await prisma.activity.create({
            data: { workspaceId: me.workspaceId, authorId: me.id, type: 'NOTE', subject, body, contactId, completedAt: new Date() },
          });
        }
      }
    }
  }

  return {
    total,
    created,
    updated,
    companiesOnly,
    skipped: total - created - updated - companiesOnly,
    sheets: tables.map((t) => ({ name: t.sheet, rows: t.rows.length })),
    errors: errors.slice(0, 100),
    warnings: warnings.slice(0, 100),
  };
}
