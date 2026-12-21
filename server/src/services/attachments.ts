import { z } from 'zod';
import { prisma } from '../lib/prisma.js';

/** Up to 10 MB a file, and 15 MB for all files of one email (most mail servers refuse more than ~20-25 MB). */
export const MAX_ATTACHMENT_BYTES = 10 * 1024 * 1024;
export const MAX_EMAIL_ATTACHMENT_BYTES = 15 * 1024 * 1024;
export const MAX_ATTACHMENTS_PER_STEP = 5;

/** Allowed file types by extension. Anything that can run code (exe, js, html, svg, macros...) is refused. */
export const ATTACHMENT_TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  ppt: 'application/vnd.ms-powerpoint',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  odt: 'application/vnd.oasis.opendocument.text',
  ods: 'application/vnd.oasis.opendocument.spreadsheet',
  txt: 'text/plain',
  csv: 'text/csv',
  rtf: 'application/rtf',
  zip: 'application/zip',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
};

export function attachmentKind(filename: string, _reportedMime: string) {
  const ext = filename.split('.').pop()?.toLowerCase() ?? '';
  const mime = ATTACHMENT_TYPES[ext];
  return mime ? { ext, mime, image: mime.startsWith('image/') } : null;
}

/** What a campaign step stores: which files, and whether an image is shown inside the email. */
// Steps saved before files existed hold null; that means no files.
export const stepAttachmentsSchema = z
  .array(z.object({ id: z.string().max(50), inline: z.boolean().default(false) }))
  .max(MAX_ATTACHMENTS_PER_STEP, `Up to ${MAX_ATTACHMENTS_PER_STEP} files per email`)
  .nullish()
  .transform((v) => v ?? []);
export type StepAttachments = z.infer<typeof stepAttachmentsSchema>;

export function readStepAttachments(value: unknown): StepAttachments {
  const parsed = stepAttachmentsSchema.safeParse(value ?? []);
  return parsed.success ? parsed.data : [];
}

/** Check the files exist in this workspace and fit in one email. */
export async function checkStepAttachments(workspaceId: string, list: StepAttachments) {
  if (!list.length) return;
  const found = await prisma.attachment.findMany({
    where: { workspaceId, id: { in: list.map((a) => a.id) } },
    select: { id: true, size: true, mimeType: true },
  });
  if (found.length !== new Set(list.map((a) => a.id)).size) return 'One of the attached files no longer exists';
  const total = found.reduce((n, a) => n + a.size, 0);
  if (total > MAX_EMAIL_ATTACHMENT_BYTES) return `Files on one email can add up to ${MAX_EMAIL_ATTACHMENT_BYTES / 1024 / 1024} MB`;
  const byId = new Map(found.map((a) => [a.id, a]));
  if (list.some((a) => a.inline && !byId.get(a.id)?.mimeType.startsWith('image/'))) return 'Only images can be shown inside the email';
  return null;
}

/** Load a step's files for sending (nodemailer attachments; inline images get a content id). */
export async function loadForSending(list: StepAttachments) {
  if (!list.length) return { files: [], inlineCids: [] as string[] };
  const rows = await prisma.attachment.findMany({ where: { id: { in: list.map((a) => a.id) } } });
  const byId = new Map(rows.map((r) => [r.id, r]));
  const files: { filename: string; content: Buffer; contentType: string; cid?: string }[] = [];
  const inlineCids: string[] = [];
  for (const a of list) {
    const row = byId.get(a.id);
    if (!row) continue;
    const cid = a.inline ? `img-${row.id}@crm` : undefined;
    if (cid) inlineCids.push(cid);
    files.push({ filename: row.filename, content: Buffer.from(row.data), contentType: row.mimeType, ...(cid ? { cid } : {}) });
  }
  return { files, inlineCids };
}
