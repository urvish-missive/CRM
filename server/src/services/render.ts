import Handlebars from 'handlebars';
import { convert } from 'html-to-text';
import { instrumentHtml, unsubscribeUrl as buildUnsubscribeUrl } from './tracking.js';

export interface RenderContact {
  email: string;
  firstName?: string | null;
  lastName?: string | null;
  company?: string | null;
  attributes?: unknown;
}

export const SAMPLE_CONTACT: RenderContact = {
  email: 'jane.doe@example.com',
  firstName: 'Jane',
  lastName: 'Doe',
  company: 'Acme Inc.',
  attributes: { city: 'London', plan: 'Pro' },
};

export function buildContext(contact: RenderContact) {
  const attributes =
    contact.attributes && typeof contact.attributes === 'object' && !Array.isArray(contact.attributes)
      ? (contact.attributes as Record<string, unknown>)
      : {};
  const firstName = contact.firstName ?? '';
  const lastName = contact.lastName ?? '';
  return {
    ...attributes,
    email: contact.email,
    firstName,
    lastName,
    fullName: [firstName, lastName].filter(Boolean).join(' '),
    company: contact.company ?? '',
    year: new Date().getFullYear(),
  };
}

interface RenderInput {
  subject: string;
  html: string;
  contact: RenderContact;
  /** When set, links are click-tracked, an open pixel is added and a real unsubscribe URL is used. */
  messageId?: string;
  previewText?: string | null;
}

export interface RenderedEmail {
  subject: string;
  html: string;
  text: string;
  unsubscribeUrl: string;
}

export function renderEmail({ subject, html, contact, messageId, previewText }: RenderInput): RenderedEmail {
  const unsubscribeUrl = messageId ? buildUnsubscribeUrl(messageId) : '#unsubscribe';
  const ctx = { ...buildContext(contact), unsubscribeUrl, unsubscribe_url: unsubscribeUrl };

  const renderedSubject = Handlebars.compile(subject, { noEscape: true })(ctx).trim();
  // The unsubscribe URL is server-generated and signed: render it raw so the link is not entity-encoded.
  const source = html.replace(/\{\{\s*(unsubscribeUrl|unsubscribe_url)\s*\}\}/g, '{{{$1}}}');
  let body = Handlebars.compile(source)(ctx);

  // Every marketing email must carry an unsubscribe link (CAN-SPAM / GDPR / Gmail bulk-sender rules).
  if (!/\{\{\s*unsubscribe/i.test(html)) {
    const footer = `<div style="margin-top:32px;padding:16px;text-align:center;font:12px Arial,sans-serif;color:#94a3b8;">
You received this email because you subscribed to our updates. <a href="${unsubscribeUrl}" style="color:#64748b;">Unsubscribe</a></div>`;
    body = /<\/body>/i.test(body) ? body.replace(/<\/body>/i, `${footer}</body>`) : body + footer;
  }

  if (previewText) {
    const preheader = `<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${Handlebars.escapeExpression(previewText)}</div>`;
    body = /<body[^>]*>/i.test(body) ? body.replace(/<body[^>]*>/i, (m) => m + preheader) : preheader + body;
  }

  if (messageId) body = instrumentHtml(body, messageId);

  const text = convert(body, {
    wordwrap: 100,
    selectors: [
      { selector: 'img', format: 'skip' },
      { selector: 'a', options: { hideLinkHrefIfSameAsText: true } },
    ],
  });

  return { subject: renderedSubject, html: body, text, unsubscribeUrl };
}
