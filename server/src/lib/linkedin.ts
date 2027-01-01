/**
 * Turn whatever a spreadsheet holds into one canonical LinkedIn profile URL, or null when it is not a person's profile:
 *   "linkedin.com/in/jane-doe", "https://uk.linkedin.com/in/Jane-Doe/?trk=x", "www.linkedin.com/in/jane-doe"
 *     -> "https://www.linkedin.com/in/jane-doe"
 *   "jane-doe-29591a227" (just the profile id, as event exports give it) -> "https://www.linkedin.com/in/jane-doe-29591a227"
 * Search results, company pages and posts are not profiles and give null.
 */
export function normalizeLinkedInUrl(raw: string | null | undefined): string | null {
  const value = raw?.trim();
  if (!value) return null;

  // A bare profile id: letters, digits, dashes (and %-escaped characters), no dots or slashes.
  if (/^[\p{L}\p{N}%_-]{3,100}$/u.test(value) && /\p{L}/u.test(value)) {
    return `https://www.linkedin.com/in/${value.toLowerCase()}`;
  }

  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`);
  } catch {
    return null;
  }
  if (!/(^|\.)linkedin\.com$/i.test(url.hostname)) return null;
  const parts = url.pathname.split('/').filter(Boolean);
  // Profiles live at /in/<id> (and old /pub/<id>/...). Sales Navigator lead links are not shareable profiles.
  if (parts[0] !== 'in' && parts[0] !== 'pub') return null;
  if (!parts[1]) return null;
  let path = `/${parts.join('/')}`;
  try {
    path = decodeURI(path);
  } catch {
    // keep the encoded form
  }
  return `https://www.linkedin.com${path.toLowerCase()}`.slice(0, 500);
}

/** LinkedIn's limit for the note on a connection request. */
export const CONNECT_NOTE_LIMIT = 300;
