import { env } from '../config/env.js';
import { AppError } from '../lib/errors.js';
import { logger } from '../lib/logger.js';

/**
 * Contact details for a LinkedIn profile link.
 * - Always: first/last name guessed from the link itself (linkedin.com/in/jane-doe-1a2b3c -> Jane Doe).
 * - With APOLLO_API_KEY set: Apollo.io's People Enrichment (name, job title, company, location, work email).
 * LinkedIn itself is never fetched: it blocks automated access and its terms forbid scraping.
 */
export interface LookupResult {
  firstName: string | null;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  jobTitle: string | null;
  city: string | null;
  country: string | null;
  company: { name: string; domain: string | null; industry: string | null; size: string | null; city: string | null; country: string | null } | null;
  /** Where the details came from. */
  source: 'apollo' | 'link';
  /** Why Apollo wasn't used or found nothing (shown to the user). */
  note: string | null;
}

const cap = (w: string) => (w ? w[0]!.toLocaleUpperCase() + w.slice(1) : w);

/** "jane-doe-29591a227" -> { Jane, Doe }. Trailing LinkedIn id parts (with digits) are dropped. */
export function nameFromLinkedInUrl(url: string) {
  const slug = url.split('/in/')[1]?.split('/')[0] ?? url.split('/pub/')[1]?.split('/')[0] ?? '';
  const words = slug
    .split(/[-_]+/)
    .filter(Boolean)
    .filter((w) => !/\d/.test(w)); // ids like 29591a227
  if (!words.length) return { firstName: null, lastName: null };
  const [first, ...rest] = words.map((w) => cap(w.toLocaleLowerCase()));
  return { firstName: first ?? null, lastName: rest.length ? rest.join('') : null };
}

const str = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : null);

function sizeBucket(n: unknown) {
  if (typeof n !== 'number' || !Number.isFinite(n) || n <= 0) return null;
  const buckets: [number, string][] = [[10, '1-10'], [50, '11-50'], [200, '51-200'], [500, '201-500'], [1000, '501-1000'], [5000, '1001-5000'], [10000, '5001-10000']];
  return buckets.find(([max]) => n <= max)?.[1] ?? '10000+';
}

function domainOf(org: Record<string, unknown>) {
  const d = str(org.primary_domain) ?? str(org.website_url);
  if (!d) return null;
  return d.replace(/^https?:\/\//i, '').replace(/^www\./i, '').split('/')[0]!.toLowerCase().slice(0, 150) || null;
}

export async function lookupLinkedIn(url: string): Promise<LookupResult> {
  const guess = nameFromLinkedInUrl(url);
  const base: LookupResult = {
    ...guess,
    email: null,
    phone: null,
    jobTitle: null,
    city: null,
    country: null,
    company: null,
    source: 'link',
    note: null,
  };
  if (!env.APOLLO_API_KEY) {
    return { ...base, note: 'Add an Apollo API key to fill in job, company and email too.' };
  }

  let res: Response;
  try {
    const qs = new URLSearchParams({ linkedin_url: url, reveal_personal_emails: 'false' });
    res = await fetch(`https://api.apollo.io/api/v1/people/match?${qs}`, {
      method: 'POST',
      headers: { 'x-api-key': env.APOLLO_API_KEY, 'Content-Type': 'application/json', Accept: 'application/json', 'Cache-Control': 'no-cache' },
      signal: AbortSignal.timeout(15_000),
    });
  } catch (err) {
    logger.warn({ err }, 'Apollo lookup failed');
    return { ...base, note: 'Could not reach Apollo.' };
  }

  if (res.status === 401 || res.status === 403) {
    throw new AppError(502, 'Apollo refused the API key. Check APOLLO_API_KEY in server/.env (Apollo → Settings → API keys).', 'APOLLO_KEY');
  }
  if (res.status === 429) {
    throw new AppError(429, 'Apollo lookup limit reached. Try again later, or fill this one in by hand.', 'APOLLO_LIMIT');
  }
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    logger.warn({ status: res.status, body: text.slice(0, 300) }, 'Apollo lookup error');
    const credits = /credit/i.test(text);
    return { ...base, note: credits ? 'Your Apollo account is out of lookup credits.' : 'Apollo could not look this profile up.' };
  }

  const data = (await res.json().catch(() => null)) as { person?: Record<string, unknown> | null } | null;
  const p = data?.person;
  if (!p || p.match_confidence === 'none') {
    return { ...base, note: 'Apollo has no record of this profile.' };
  }
  const org = (p.organization ?? null) as Record<string, unknown> | null;
  const phones = ((p.contact as Record<string, unknown> | undefined)?.phone_numbers ?? []) as Record<string, unknown>[];
  const emailStatus = str(p.email_status);
  const email = str(p.email);
  const orgName = str(org?.name) ?? str(p.organization_name);
  return {
    firstName: str(p.first_name) ?? base.firstName,
    lastName: str(p.last_name) ?? base.lastName,
    // Apollo uses placeholder addresses for emails it hasn't unlocked.
    email: email && !/email_not_unlocked|domain\.com$/i.test(email) ? email.toLowerCase() : null,
    phone: str(phones[0]?.sanitized_number) ?? str(phones[0]?.raw_number),
    jobTitle: str(p.title)?.slice(0, 120) ?? null,
    city: str(p.city),
    country: str(p.country),
    company: orgName
      ? {
          name: orgName.slice(0, 150),
          domain: org ? domainOf(org) : null,
          industry: cap(str(org?.industry)?.slice(0, 100) ?? "") || null,
          size: sizeBucket(org?.estimated_num_employees),
          city: str(org?.city),
          country: str(org?.country),
        }
      : null,
    source: 'apollo',
    note: email && emailStatus && emailStatus !== 'verified' ? `Email found but Apollo marks it "${emailStatus}".` : null,
  };
}
