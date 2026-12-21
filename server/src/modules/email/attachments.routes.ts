import { Router } from 'express';
import multer from 'multer';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { idParam, parse } from '../../lib/validate.js';
import { AppError, badRequest, notFound } from '../../lib/errors.js';
import { canEditAll } from '../../lib/access.js';
import { currentUser } from '../../middleware/auth.js';
import { MAX_ATTACHMENT_BYTES, attachmentKind } from '../../services/attachments.js';

/**
 * Files attached to campaign emails (documents, spreadsheets, images...). Stored in the database so they
 * travel with it, and sent with each email by the outreach worker.
 */
const router = Router();

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_ATTACHMENT_BYTES, files: 1 },
});

const meta = { id: true, filename: true, mimeType: true, size: true, createdAt: true, uploadedById: true } as const;

router.post('/', (req, res, next) => {
  upload.single('file')(req, res, (err: unknown) => {
    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
      return next(new AppError(413, `Files can be up to ${MAX_ATTACHMENT_BYTES / 1024 / 1024} MB`, 'FILE_TOO_LARGE'));
    }
    if (err) return next(err);
    next();
  });
}, async (req, res) => {
  const me = currentUser(req);
  const file = req.file;
  if (!file) throw badRequest('Choose a file');
  const kind = attachmentKind(file.originalname, file.mimetype);
  if (!kind) {
    throw new AppError(
      415,
      'This file type cannot be attached. Use PDF, Word, Excel, PowerPoint, text/CSV, ZIP or an image (PNG, JPG, GIF, WebP).',
      'FILE_TYPE',
    );
  }
  const filename = file.originalname.replace(/[\\/\r\n"]/g, '_').slice(0, 200) || 'file';
  const saved = await prisma.attachment.create({
    data: { workspaceId: me.workspaceId, uploadedById: me.id, filename, mimeType: kind.mime, size: file.size, data: new Uint8Array(file.buffer) },
    select: meta,
  });
  res.status(201).json(saved);
});

/** Download or show (images) an attachment. */
router.get('/:id', async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const a = await prisma.attachment.findFirst({ where: { id, workspaceId: me.workspaceId } });
  if (!a) throw notFound('Attachment');
  const image = a.mimeType.startsWith('image/');
  res.setHeader('Content-Type', a.mimeType);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Content-Disposition', `${image ? 'inline' : 'attachment'}; filename="${encodeURIComponent(a.filename)}"`);
  res.send(Buffer.from(a.data));
});

router.get('/', async (req, res) => {
  const me = currentUser(req);
  const { ids } = parse(z.object({ ids: z.string().max(2000).optional() }), req.query);
  const list = ids ? ids.split(',').filter(Boolean).slice(0, 50) : [];
  res.json(await prisma.attachment.findMany({ where: { workspaceId: me.workspaceId, id: { in: list } }, select: meta }));
});

router.delete('/:id', async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const a = await prisma.attachment.findFirst({ where: { id, workspaceId: me.workspaceId }, select: { uploadedById: true } });
  if (!a) throw notFound('Attachment');
  if (!canEditAll(me) && a.uploadedById !== me.id) throw new AppError(403, 'You can only delete files you uploaded', 'FORBIDDEN');
  await prisma.attachment.delete({ where: { id } });
  res.status(204).end();
});

export default router;
