import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from '../config/env.js';

/** HMAC signature so tracking links can't be forged or turned into an open redirect. */
export function sign(value: string): string {
  return createHmac('sha256', env.TRACKING_SECRET).update(value).digest('base64url').slice(0, 32);
}

export function verify(value: string, signature: string | undefined): boolean {
  if (!signature) return false;
  const expected = Buffer.from(sign(value));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

export const openPixelUrl = (messageId: string) => `${env.PUBLIC_API_URL}/t/o/${messageId}.gif`;

export const clickUrl = (messageId: string, url: string) =>
  `${env.PUBLIC_API_URL}/t/c/${messageId}?u=${encodeURIComponent(url)}&s=${sign(`c:${messageId}:${url}`)}`;

export const unsubscribeUrl = (messageId: string) =>
  `${env.PUBLIC_API_URL}/t/u/${messageId}?s=${sign(`u:${messageId}`)}`;

const decodeEntities = (s: string) =>
  s
    .replace(/&amp;/g, '&')
    .replace(/&#x3D;/gi, '=')
    .replace(/&#x27;/gi, "'")
    .replace(/&#x2F;/gi, '/')
    .replace(/&quot;/g, '"');

/** Rewrite http(s) links for click tracking and append the open-tracking pixel. */
export function instrumentHtml(html: string, messageId: string): string {
  const withLinks = html.replace(/href\s*=\s*(["'])(.*?)\1/gi, (match, quote: string, raw: string) => {
    const url = decodeEntities(raw.trim());
    if (!/^https?:\/\//i.test(url) || url.startsWith(`${env.PUBLIC_API_URL}/t/`)) return match;
    return `href=${quote}${clickUrl(messageId, url)}${quote}`;
  });

  const pixel = `<img src="${openPixelUrl(messageId)}" width="1" height="1" alt="" style="display:block;border:0;width:1px;height:1px;" />`;
  return /<\/body>/i.test(withLinks) ? withLinks.replace(/<\/body>/i, `${pixel}</body>`) : withLinks + pixel;
}
