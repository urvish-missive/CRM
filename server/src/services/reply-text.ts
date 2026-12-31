/** Where the quoted earlier email starts in a reply, as written by the common mail apps. */
const QUOTE_STARTS = [
  /^[ \t]*(On|Am|Le|El|Il|Op)\b[^\n]{0,200}(\n[^\n]{0,200}){0,2}\b(wrote|schrieb|écrit|escribió|ha scritto|schreef)[^\n]{0,60}:[ \t]*$/im,
  /^[ \t]*-{2,}[ \t]*(Original Message|Original Appointment|Forwarded message)[ \t]*-{2,}/im,
  /^[ \t]*_{20,}[ \t]*\n[ \t]*\*?From:/im,
  /^[ \t]*\*?From:\*?[^\n]+\n[ \t]*\*?(Sent|Date|To):/im,
];

/** What the person wrote, without the quoted email below it. Falls back to the whole text when nothing would be left. */
export function newTextOf(raw: string): string {
  const text = raw.slice(0, 200_000).replace(/\r\n?/g, '\n').replace(/\u00a0/g, ' ').trim();
  const cut = Math.min(...QUOTE_STARTS.map((re) => text.search(re)).filter((i) => i >= 0), text.length);
  const own = text
    .slice(0, cut)
    .split('\n')
    .filter((line) => !/^\s*>/.test(line))
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return own || text;
}

type Headers = Record<string, string>;

/** Header block to a lookup with lower-case names; folded lines are joined. */
export function readHeaders(block: Buffer | undefined): Headers {
  const out: Headers = {};
  for (const line of (block?.toString('utf8') ?? '').replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i > 0) out[line.slice(0, i).trim().toLowerCase()] = line.slice(i + 1).trim();
  }
  return out;
}

/** 'bounce' = could not be delivered; 'auto' = out of office and the like; 'person' = somebody wrote it. */
export function kindOfMail(h: Headers, from: string, subject: string): 'bounce' | 'auto' | 'person' {
  if (/^(mailer-daemon|postmaster)@/i.test(from) || /report-type="?delivery-status/i.test(h['content-type'] ?? '')) return 'bounce';
  const auto = h['auto-submitted']?.toLowerCase();
  if (auto && !auto.startsWith('no')) return 'auto';
  if (h['x-autoreply'] || h['x-autorespond'] || /^(auto_reply|bulk|junk|list)$/i.test(h.precedence ?? '')) return 'auto';
  if (/^\s*(automatic reply|auto[- ]?reply|out of (the )?office|abwesenheitsnotiz|réponse automatique)\b/i.test(subject)) return 'auto';
  return 'person';
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', rsquo: '’', lsquo: '‘', rdquo: '”', ldquo: '“', ndash: '–', mdash: '—', hellip: '…', euro: '€', pound: '£', copy: '©', eacute: 'é' };
const codePoint = (n: number) => (n > 0 && n <= 0x10ffff ? String.fromCodePoint(n) : '');

/** Emails come from strangers: everything here must stay fast on any input, however odd. */
const MAX_INPUT = 300_000;
const HIDDEN = [['<!--', '-->'], ['<head', '</head>'], ['<style', '</style>'], ['<script', '</script>'], ['<blockquote', '</blockquote>']] as const;

/** Remove every open...close part, in one pass. Without a closing tag the rest stays. */
function dropBetween(html: string, open: string, close: string): string {
  const low = html.toLowerCase();
  let out = '';
  let at = 0;
  for (;;) {
    const start = low.indexOf(open, at);
    const end = start < 0 ? -1 : low.indexOf(close, start);
    if (end < 0) return out + html.slice(at);
    out += html.slice(at, start);
    at = end + close.length;
  }
}

/** Readable text of an HTML email, for replies that come without a plain-text version. Quoted blocks are left out. */
export function htmlToText(input: string): string {
  let html = input.slice(0, MAX_INPUT);
  for (const [open, close] of HIDDEN) html = dropBetween(html, open, close);
  return html
    .replace(/\s+/g, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|tr|li|h[1-6]|table|ul|ol)\s*>/gi, '\n')
    .replace(/<li\b[^<>]*>/gi, '- ')
    .replace(/<[^<>]*>/g, '')
    .replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z]+));/gi, (all, dec?: string, hex?: string, name?: string) =>
      dec ? codePoint(Number(dec)) : hex ? codePoint(parseInt(hex, 16)) : (ENTITIES[name!.toLowerCase()] ?? all),
    )
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .trim();
}
