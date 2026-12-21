import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { env } from '../config/env.js';
import { AppError } from './errors.js';

function key() {
  if (!env.ENCRYPTION_KEY) {
    throw new AppError(503, 'Set ENCRYPTION_KEY in server/.env (any random string of 32+ characters) to save mailbox passwords.', 'NOT_CONFIGURED');
  }
  return createHash('sha256').update(env.ENCRYPTION_KEY).digest();
}

/** AES-256-GCM. Output: base64(iv | authTag | ciphertext). */
export function encrypt(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  const data = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), data]).toString('base64');
}

export function decrypt(payload: string): string {
  const buf = Buffer.from(payload, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key(), buf.subarray(0, 12));
  decipher.setAuthTag(buf.subarray(12, 28));
  return Buffer.concat([decipher.update(buf.subarray(28)), decipher.final()]).toString('utf8');
}
