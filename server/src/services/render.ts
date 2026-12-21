import type { Company, Contact } from '@prisma/client';
import { clickUrl, openPixelUrl, trackingEnabled, unsubscribeUrl } from './tracking.js';

export type MergeContact = Pick<Contact, 'firstName' | 'lastName' | 'email' | 'jobTitle'> & {
  company?: Pick<Company, 'name'> | null;
};

export const MERGE_FIELDS = ['firstName', 'lastName', 'fullName', 'company', 'jobTitle', 'senderName'] as const;

/**
 * Fill {{firstName}}-style fields. A fallback after a pipe is used when the value is empty:
 * "Hi {{firstName|there}}". Unknown fields are left as they are so a typo is visible in previews.
 */
export function mergeFields(text: string, contact: MergeContact, senderName = ''): string {
  const values: Record<string, string> = {
    firstName: contact.firstName ?? '',
    lastName: contact.lastName ?? '',
    fullName: [contact.firstName, contact.lastName].filter(Boolean).join(' '),
    company: contact.company?.name ?? '',
    jobTitle: contact.jobTitle ?? '',
    senderName,
  };
  return text.replace(/\{\{\s*(\w+)\s*(?:\|([^}]*))?\}\}/g, (match, key: string, fallback?: string) => {
    if (!(key in values)) return match;
    return values[key] || (fallback ?? '').trim();
  });
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/**
 * Sales emails are written as plain text. Turn them into simple HTML (paragraphs, clickable links),
 * the kind of email a person sends, not a newsletter.
 */
export function textToHtml(text: string, messageId?: string): string {
  const linkify = (escaped: string) =>
    escaped.replace(/https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"]/g, (url) => {
      const raw = url.replace(/&amp;/g, '&');
      const href = messageId && trackingEnabled() ? clickUrl(messageId, raw) : raw;
      return `<a href="${escapeHtml(href)}">${url}</a>`;
    });
  return text
    .trim()
    .split(/\n{2,}/)
    .map((para) => `<p style="margin:0 0 14px">${linkify(escapeHtml(para)).replace(/\n/g, '<br>')}</p>`)
    .join('\n');
}

/** The full email: the rep's text, a small unsubscribe line, and the open-tracking pixel. */
export function buildEmail(body: string, messageId: string, inlineCids: string[] = []) {
  const unsubscribe = unsubscribeUrl(messageId);
  const pixel = trackingEnabled()
    ? `<img src="${openPixelUrl(messageId)}" width="1" height="1" alt="" style="display:block;border:0;width:1px;height:1px">`
    : '';
  const html = `<!doctype html><html><head><meta charset="utf-8"></head>
<body style="font-family:Arial,Helvetica,sans-serif;font-size:15px;line-height:1.55;color:#1f2937">
${textToHtml(body, messageId)}
${inlineCids.map((cid) => `<p style="margin:16px 0"><img src="cid:${cid}" alt="" style="max-width:100%;height:auto;border:0"></p>`).join('\n')}
<p style="margin:28px 0 0;font-size:12px;color:#9ca3af">If you'd rather not hear from me, <a href="${escapeHtml(unsubscribe)}" style="color:#9ca3af">unsubscribe</a>.</p>
${pixel}
</body></html>`;
  const text = `${body.trim()}\n\n---\nUnsubscribe: ${unsubscribe}`;
  return { html, text, unsubscribeUrl: unsubscribe };
}
