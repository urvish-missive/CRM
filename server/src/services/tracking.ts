import { createHmac, timingSafeEqual } from 'node:crypto';
import { env } from '../config/env.js';

/** Without TRACKING_SECRET we still send, just without open/click tracking (unsubscribe uses the JWT secret). */
const secret = () => env.TRACKING_SECRET ?? env.JWT_SECRET;
export const trackingEnabled = () => Boolean(env.TRACKING_SECRET);

/** HMAC signature so tracking links can't be forged or turned into an open redirect. */
export function sign(value: string): string {
  return createHmac('sha256', secret()).update(value).digest('base64url').slice(0, 32);
}

export function verify(value: string, signature: unknown): boolean {
  if (typeof signature !== 'string') return false;
  const expected = Buffer.from(sign(value));
  const given = Buffer.from(signature);
  return expected.length === given.length && timingSafeEqual(expected, given);
}

const base = () => `${env.PUBLIC_API_URL}/t`;
export const openPixelUrl = (messageId: string) => `${base()}/o/${messageId}.gif`;
export const clickUrl = (messageId: string, url: string) =>
  `${base()}/c/${messageId}?u=${encodeURIComponent(url)}&s=${sign(`c:${messageId}:${url}`)}`;
export const unsubscribeUrl = (messageId: string) => `${base()}/u/${messageId}?s=${sign(`u:${messageId}`)}`;
