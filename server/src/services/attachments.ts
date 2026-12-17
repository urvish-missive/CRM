import path from 'node:path';
import { promises as fs } from 'node:fs';
import type { Attachment } from '@prisma/client';
import { env } from '../config/env.js';
import { prisma } from '../lib/prisma.js';
import { AppError, notFound } from '../lib/errors.js';
import { sign } from './tracking.js';

/**
 * File types users may upload, by extension. An allowlist (rather than a blocklist) keeps out
 * executables, scripts, HTML and SVG, which could be used to attack recipients or this server.
 */
export const ALLOWED_TYPES: Record<string, string> = {
  // Images
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  gif: 'image/gif',
  webp: 'image/webp',
  // Documents
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  odp: 'application/vnd.oasis.opendocument.presentation',
  rtf: 'application/rtf',
  txt: 'text/plain',
  csv: 'text/csv',
  ics: 'text/calendar',
  // Audio / video
  mp3: 'audio/mpeg',
  wav: 'audio/wav',
  m4a: 'audio/mp4',
  mp4: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  // Archives
  zip: 'application/zip',
};

export const MAX_FILE_BYTES = env.MAX_UPLOAD_MB * 1024 * 1024;
/**
 * Most mailbox providers reject messages over 20-25 MB, and attachments grow by about a third
 * when encoded, so the files attached to one email are capped at 15 MB in total.
 */
export const MAX_ATTACHED_BYTES = 15 * 1024 * 1024;
/** Total storage per account. */
export const MAX_USER_BYTES = 1024 * 1024 * 1024;

export const uploadRoot = path.resolve(env.UPLOAD_DIR);

export const extensionOf = (name: string) => path.extname(name).slice(1).toLowerCase();

export const filePath = (a: Pick<Attachment, 'storageKey'>) => {
  const full = path.resolve(uploadRoot, a.storageKey);
  // Defence in depth: never resolve outside the upload directory.
  if (!full.startsWith(uploadRoot + path.sep)) throw new AppError(400, 'Invalid file path', 'BAD_PATH');
  return full;
};

/** Signed, public link to a file: used for images in the email body and "download" links. */
export const publicUrl = (a: Pick<Attachment, 'id' | 'originalName'>) =>
  `${env.PUBLIC_API_URL}/media/${a.id}/${sign(`m:${a.id}`)}/${encodeURIComponent(a.originalName)}`;

export const isImage = (mimeType: string) => mimeType.startsWith('image/');

export const serialize = (a: Attachment & { _count?: { campaigns: number; templates: number } }) => ({
  id: a.id,
  originalName: a.originalName,
  mimeType: a.mimeType,
  size: a.size,
  createdAt: a.createdAt,
  url: publicUrl(a),
  isImage: isImage(a.mimeType),
  ...(a._count && { usedBy: { campaigns: a._count.campaigns, templates: a._count.templates } }),
});

/** Short form included with campaigns/templates. */
export const attachmentSelect = {
  select: { id: true, originalName: true, mimeType: true, size: true },
  orderBy: { createdAt: 'asc' as const },
};

/**
 * Validate attachment ids sent with a campaign/template: they must belong to the user and fit
 * the per-email size limit. Returns the ids as a Prisma relation value.
 */
export async function attachmentRelation(uid: string, ids: string[] | undefined) {
  if (ids === undefined) return undefined;
  const unique = [...new Set(ids)];
  const found = await prisma.attachment.findMany({ where: { id: { in: unique }, userId: uid } });
  if (found.length !== unique.length) throw notFound('Attachment');
  const total = found.reduce((sum, a) => sum + a.size, 0);
  if (total > MAX_ATTACHED_BYTES) {
    throw new AppError(
      422,
      `Attachments add up to ${(total / 1024 / 1024).toFixed(1)} MB. Keep them under 15 MB per email, or insert a download link to larger files instead.`,
      'ATTACHMENTS_TOO_LARGE',
    );
  }
  return unique.map((id) => ({ id }));
}

/** Nodemailer attachment list. Files are streamed from disk at send time. */
export function mailAttachments(list: Attachment[] | undefined) {
  return (list ?? []).map((a) => ({ filename: a.originalName, path: filePath(a), contentType: a.mimeType }));
}

export async function deleteFile(a: Pick<Attachment, 'storageKey'>) {
  await fs.rm(filePath(a), { force: true });
}
