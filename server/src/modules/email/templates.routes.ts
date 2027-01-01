import { Router } from 'express';
import { StepChannel } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { idParam, optionalText, parse } from '../../lib/validate.js';
import { notFound } from '../../lib/errors.js';
import { canEditAll, forbidden, userSummary } from '../../lib/access.js';
import { currentUser, type AuthUser } from '../../middleware/auth.js';

/** Reusable email and LinkedIn texts, shared across the workspace. */
const router = Router();

/** Templates are shared: managers and admins change all of them, reps their own and those without an author. */
function assertCanEditTemplate(me: AuthUser, createdById: string | null) {
  if (!canEditAll(me) && createdById && createdById !== me.id) throw forbidden('Only the author, a manager or an admin can change this template');
}

const templateBody = z.object({
  name: z.string().trim().min(1).max(120),
  channel: z.nativeEnum(StepChannel).default('EMAIL'),
  subject: optionalText(255),
  body: z.string().trim().min(1, 'Write the message').max(20000),
});

const include = { createdBy: userSummary } as const;

async function load(workspaceId: string, id: string) {
  const t = await prisma.emailTemplate.findFirst({ where: { id, workspaceId }, include });
  if (!t) throw notFound('Template');
  return t;
}

router.get('/', async (req, res) => {
  const me = currentUser(req);
  const { channel } = parse(z.object({ channel: z.nativeEnum(StepChannel).optional() }), req.query);
  res.json(
    await prisma.emailTemplate.findMany({
      where: { workspaceId: me.workspaceId, ...(channel && { channel }) },
      include,
      orderBy: { updatedAt: 'desc' },
    }),
  );
});

router.post('/', async (req, res) => {
  const me = currentUser(req);
  const body = parse(templateBody, req.body);
  res.status(201).json(
    await prisma.emailTemplate.create({ data: { ...body, workspaceId: me.workspaceId, createdById: me.id }, include }),
  );
});

router.patch('/:id', async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const existing = await load(me.workspaceId, id);
  assertCanEditTemplate(me, existing.createdById);
  const body = parse(templateBody.partial(), req.body);
  res.json(await prisma.emailTemplate.update({ where: { id }, data: body, include }));
});

router.delete('/:id', async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const existing = await load(me.workspaceId, id);
  assertCanEditTemplate(me, existing.createdById);
  await prisma.emailTemplate.delete({ where: { id } });
  res.status(204).end();
});

export default router;
