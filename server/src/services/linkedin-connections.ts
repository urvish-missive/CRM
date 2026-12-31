import { parse as parseCsv } from 'csv-parse/sync';
import { badRequest } from '../lib/errors.js';
import { normalizeLinkedInUrl } from '../lib/linkedin.js';

export interface Connection {
  firstName: string;
  lastName: string | null;
  url: string;
  email: string | null;
  company: string | null;
  jobTitle: string | null;
}

const text = (v: string | undefined, max: number) => v?.trim().slice(0, max) || null;

/**
 * Connections.csv from LinkedIn ("Get a copy of your data"). LinkedIn puts a few lines of notes above the header row:
 *   First Name,Last Name,URL,Email Address,Company,Position,Connected On
 */
export function readConnections(file: Buffer): Connection[] {
  const raw = file.toString('utf8').replace(/^\uFEFF/, '');
  const start = raw.search(/^"?First Name"?,/im);
  const wrong = badRequest('This is not a LinkedIn connections file. In the download from LinkedIn, choose the file called Connections.csv.');
  if (start < 0) throw wrong;
  let rows: Record<string, string>[];
  try {
    rows = parseCsv(raw.slice(start), { columns: (h: string[]) => h.map((x) => x.trim().toLowerCase()), skip_empty_lines: true, relax_column_count: true, relax_quotes: true });
  } catch {
    throw badRequest('The file could not be read. Download it from LinkedIn again and upload it without opening it in Excel first.');
  }
  if (rows.length && !('url' in rows[0]!)) throw wrong;
  const people = new Map<string, Connection>();
  for (const r of rows) {
    const url = normalizeLinkedInUrl(r.url);
    const firstName = text(r['first name'], 100);
    // People who hid their profile come without a name or link.
    if (!url || !firstName) continue;
    const email = text(r['email address'], 191)?.toLowerCase() ?? null;
    people.set(url, {
      firstName,
      lastName: text(r['last name'], 100),
      url,
      email: email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null,
      company: text(r.company, 150),
      jobTitle: text(r.position, 120),
    });
  }
  return [...people.values()];
}
