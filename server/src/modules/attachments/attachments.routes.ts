import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { Router, type Request } from 'express';
import multer from 'multer';
import { prisma } from '../../lib/prisma.js';
import { idParam, parse } from '../../lib/validate.js';
import { AppError, notFound } from '../../lib/errors.js';
import { userId } from '../../middleware/auth.js';
import { verify } from '../../services/tracking.js';
import {
  ALLOWED_TYPES,
  MAX_FILE_BYTES,
  MAX_USER_BYTES,
  deleteFile,
  extensionOf,
  filePath,
  serialize,
  uploadRoot,
} from '../../services/attachments.js';

const MAX_FILES_PER_UPLOAD = 10;

const upload = multer({
  storage: multer.diskStorage({
    destination: (req, _file, cb) => {
      const dir = path.join(uploadRoot, userId(req as Request));
      mkdirSync(dir, { recursive: true });
      cb(null, dir);
    },
    // Random name on disk: the original name is only kept in the database.
    filename: (_req, file, cb) => cb(null, `${randomUUID()}.${extensionOf(file.originalname)}`),
  }),
  limits: { fileSize: MAX_FILE_BYTES, files: MAX_FILES_PER_UPLOAD },
  fileFilter: (_req, file, cb) => {
    if (ALLOWED_TYPES[extensionOf(file.originalname)]) return cb(null, true);
    cb(
      new AppError(
        415,
        `"${file.originalname}" is not an allowed file type. Allowed: ${Object.keys(ALLOWED_TYPES).join(', ')}.`,
        'FILE_TYPE_NOT_ALLOWED',
      ),
    );
  },
});

/** Browsers send UTF-8 file names that multer decodes as latin1. */
const decodeName = (name: string) => {
  const decoded = Buffer.from(name, 'latin1').toString('utf8');
  return (decoded.includes('�') ? name : decoded).replace(/[\\/\r\n\0]/g, '_').slice(0, 255);
};

/** Authenticated routes, mounted at /api/attachments. */
export const attachmentRoutes = Router();

attachmentRoutes.get('/', async (req, res) => {
  const rows = await prisma.attachment.findMany({
    where: { userId: userId(req) },
    orderBy: { createdAt: 'desc' },
    include: { _count: { select: { campaigns: true, templates: true } } },
  });
  res.json(rows.map(serialize));
});

attachmentRoutes.post('/', upload.array('files', MAX_FILES_PER_UPLOAD), async (req, res) => {
  const uid = userId(req);
  const files = (req.files as Express.Multer.File[] | undefined) ?? [];
  if (!files.length) throw new AppError(400, 'Choose at least one file to upload', 'NO_FILES');

  const used = await prisma.attachment.aggregate({ where: { userId: uid }, _sum: { size: true } });
  const incoming = files.reduce((s, f) => s + f.size, 0);
  if ((used._sum.size ?? 0) + incoming > MAX_USER_BYTES) {
    await Promise.all(files.map((f) => deleteFile({ storageKey: path.relative(uploadRoot, f.path) })));
    throw new AppError(413, 'Storage limit reached (1 GB). Delete files you no longer need.', 'QUOTA_EXCEEDED');
  }

  const created = await prisma.$transaction(
    files.map((f) =>
      prisma.attachment.create({
        data: {
          userId: uid,
          originalName: decodeName(f.originalname),
          // Trust the extension allowlist, not the browser-supplied type.
          mimeType: ALLOWED_TYPES[extensionOf(f.originalname)]!,
          size: f.size,
          storageKey: path.relative(uploadRoot, f.path).split(path.sep).join('/'),
        },
      }),
    ),
  );
  res.status(201).json(created.map((a) => serialize(a)));
});

attachmentRoutes.delete('/:id', async (req, res) => {
  const { id } = parse(idParam, req.params);
  const a = await prisma.attachment.findFirst({ where: { id, userId: userId(req) } });
  if (!a) throw notFound('Attachment');
  // Detaches it from campaigns/templates automatically (implicit many-to-many).
  await prisma.attachment.delete({ where: { id } });
  await deleteFile(a);
  res.status(204).end();
});

/**
 * Public, signed file links, mounted at /media. Used for images shown inside emails and for
 * "download" links, so recipients can open them without an account. The signature makes
 * the URL unguessable; the trailing file name is cosmetic.
 */
export const mediaRoutes = Router();

const INLINE = /^(image|audio|video)\/|^application\/pdf$/;

mediaRoutes.get('/:id/:sig{/:name}', async (req, res) => {
  const { id, sig } = req.params as { id: string; sig: string };
  if (!verify(`m:${id}`, sig)) throw notFound('File');
  const a = await prisma.attachment.findUnique({ where: { id } });
  if (!a) throw notFound('File');
  res.sendFile(
    filePath(a),
    {
      headers: {
        'Content-Type': a.mimeType,
        'Content-Disposition': `${INLINE.test(a.mimeType) ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(a.originalName)}`,
        'Cache-Control': 'public, max-age=31536000, immutable',
        // Uploaded files are never allowed to run anything in the browser.
        'Content-Security-Policy': "default-src 'none'; img-src 'self'; media-src 'self'; style-src 'unsafe-inline'; sandbox",
      },
    },
    (err) => {
      if (err && !res.headersSent) res.status(404).json({ error: { code: 'NOT_FOUND', message: 'File not found' } });
    },
  );
});
