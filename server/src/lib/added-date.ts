/**
 * Reads the "Date added" column of prospect lists.
 *
 * Sheets typed day first (15/12/26) in an Excel set to US dates come out half wrong: 15/12/26 stays text, but
 * 08/12/26 (8 December) is silently stored as 12 August. So the whole column is looked at first: when its text dates
 * are clearly day first and no real date has a day above 12, the real dates were misread and are swapped back.
 */
export interface DateStyle {
  dayFirst: boolean;
  /** Real Excel dates have day and month the wrong way round. */
  swapped: boolean;
}

const ISO = /^(\d{4})-(\d{1,2})-(\d{1,2})/;
const SLASHED = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/;
const DAY = 86_400_000;

export function dateStyleOf(values: string[]): DateStyle {
  let dayFirst = 0;
  let monthFirst = 0;
  let isoAbove12 = false;
  for (const v of values) {
    const s = SLASHED.exec(v.trim());
    if (s && Number(s[1]) > 12 && Number(s[2]) <= 12) dayFirst++;
    if (s && Number(s[2]) > 12 && Number(s[1]) <= 12) monthFirst++;
    const iso = ISO.exec(v.trim());
    if (iso && Number(iso[3]) > 12) isoAbove12 = true;
  }
  return { dayFirst: monthFirst === 0 || dayFirst > monthFirst, swapped: dayFirst > 0 && monthFirst === 0 && !isoAbove12 };
}

/** The date at midday UTC, so it is the same day in nearly every time zone. Null when unreadable or in the future. */
export function parseAddedDate(raw: string, style: DateStyle, now = new Date()): Date | null {
  const v = raw.trim();
  let y: number, m: number, d: number;
  const iso = ISO.exec(v);
  const slashed = SLASHED.exec(v);
  if (iso) {
    [y, m, d] = [Number(iso[1]), Number(iso[2]), Number(iso[3])];
    if (style.swapped) [m, d] = [d, m];
  } else if (slashed) {
    const [a, b] = [Number(slashed[1]), Number(slashed[2])];
    y = Number(slashed[3]) < 100 ? 2000 + Number(slashed[3]) : Number(slashed[3]);
    const dayIsFirst = a > 12 || (b <= 12 && style.dayFirst);
    [d, m] = dayIsFirst ? [a, b] : [b, a];
  } else {
    // Written out, such as "12 Feb 2026" or "February 12, 2026"
    if (!/[a-z]{3}/i.test(v) || !/\b\d{4}\b/.test(v)) return null;
    const t = new Date(v);
    if (Number.isNaN(t.getTime())) return null;
    [y, m, d] = [t.getFullYear(), t.getMonth() + 1, t.getDate()];
  }
  const date = new Date(Date.UTC(y, m - 1, d, 12));
  const real = date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
  return real && y >= 1990 && date.getTime() < now.getTime() + DAY ? date : null;
}
