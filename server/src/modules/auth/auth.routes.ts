import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { prisma } from '../../lib/prisma.js';
import { parse } from '../../lib/validate.js';
import { AppError, conflict, notFound } from '../../lib/errors.js';
import { currentUser, requireAuth, signToken } from '../../middleware/auth.js';
import { accountDeletionInfo, deleteAccount } from '../../services/account.js';
import { createDefaultStages } from '../../services/workspace.js';
import { findValidInvite } from '../team/invites.js';

const router = Router();

const authLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 20,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: { code: 'RATE_LIMITED', message: 'Too many attempts, please try again later' } },
});

const password = z.string().min(8, 'Password must be at least 8 characters').max(128);

const registerSchema = z.object({
  name: z.string().trim().min(1).max(100),
  email: z.string().trim().toLowerCase().email(),
  password,
  workspaceName: z.string().trim().min(1).max(120),
});

const loginSchema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
});

const acceptSchema = z.object({
  token: z.string().min(20).max(200),
  name: z.string().trim().min(1).max(100),
  password,
});

async function sessionPayload(userId: string) {
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: userId },
    include: { workspace: { select: { id: true, name: true, currency: true } } },
  });
  return {
    user: { id: user.id, name: user.name, email: user.email, role: user.role, createdAt: user.createdAt },
    workspace: user.workspace,
  };
}

/** Sign up: creates a new workspace with its default pipeline, and makes you its admin. */
router.post('/register', authLimiter, async (req, res) => {
  const body = parse(registerSchema, req.body);
  const existing = await prisma.user.findUnique({ where: { email: body.email } });
  if (existing) throw conflict('An account with this email already exists');

  const passwordHash = await bcrypt.hash(body.password, 12);
  const user = await prisma.$transaction(async (tx) => {
    const workspace = await tx.workspace.create({ data: { name: body.workspaceName } });
    await createDefaultStages(tx, workspace.id);
    return tx.user.create({
      data: { workspaceId: workspace.id, name: body.name, email: body.email, passwordHash, role: 'ADMIN' },
    });
  });
  res.status(201).json({ token: signToken(user), ...(await sessionPayload(user.id)) });
});

router.post('/login', authLimiter, async (req, res) => {
  const body = parse(loginSchema, req.body);
  const user = await prisma.user.findUnique({ where: { email: body.email } });
  if (!user || !(await bcrypt.compare(body.password, user.passwordHash))) {
    throw new AppError(401, 'Invalid email or password', 'INVALID_CREDENTIALS');
  }
  if (!user.active) throw new AppError(401, 'Your access to this workspace has been turned off', 'DEACTIVATED');
  res.json({ token: signToken(user), ...(await sessionPayload(user.id)) });
});

/** Shown on the invite page before the person signs up. */
router.get('/invites/:token', authLimiter, async (req, res) => {
  const invite = await findValidInvite(String(req.params.token));
  res.json({ email: invite.email, role: invite.role, workspaceName: invite.workspace.name });
});

/** Accept an invite: creates the account inside the inviting workspace. */
router.post('/invites/accept', authLimiter, async (req, res) => {
  const body = parse(acceptSchema, req.body);
  const invite = await findValidInvite(body.token);
  const existing = await prisma.user.findUnique({ where: { email: invite.email } });
  if (existing) throw conflict('An account with this email already exists. Sign in instead.');

  const passwordHash = await bcrypt.hash(body.password, 12);
  const user = await prisma.$transaction(async (tx) => {
    // Claim the invite first so the same link can't be used twice.
    const claimed = await tx.invite.updateMany({
      where: { id: invite.id, acceptedAt: null },
      data: { acceptedAt: new Date() },
    });
    if (!claimed.count) throw notFound('Invite');
    return tx.user.create({
      data: {
        workspaceId: invite.workspaceId,
        name: body.name,
        email: invite.email,
        passwordHash,
        role: invite.role,
      },
    });
  });
  res.status(201).json({ token: signToken(user), ...(await sessionPayload(user.id)) });
});

router.get('/me', requireAuth, async (req, res) => {
  res.json(await sessionPayload(currentUser(req).id));
});

const profileSchema = z
  .object({
    name: z.string().trim().min(1).max(100).optional(),
    email: z.string().trim().toLowerCase().email('Enter a valid email').max(191).optional(),
    currentPassword: z.string().optional(),
    newPassword: password.optional(),
  })
  .refine((b) => !b.newPassword || b.currentPassword, {
    message: 'Enter your current password to set a new one',
    path: ['currentPassword'],
  });

router.patch('/me', requireAuth, async (req, res) => {
  const me = currentUser(req);
  const body = parse(profileSchema, req.body);
  const user = await prisma.user.findUniqueOrThrow({ where: { id: me.id } });
  const newEmail = body.email && body.email !== user.email ? body.email : undefined;
  // Changing the sign-in email or the password needs the current password.
  if (body.newPassword || newEmail) {
    if (!body.currentPassword) {
      throw new AppError(422, 'Enter your current password to change your email or password', 'VALIDATION_ERROR');
    }
    if (!(await bcrypt.compare(body.currentPassword, user.passwordHash))) {
      throw new AppError(422, 'Current password is incorrect', 'VALIDATION_ERROR');
    }
  }
  if (newEmail && (await prisma.user.findUnique({ where: { email: newEmail }, select: { id: true } }))) {
    throw new AppError(409, 'Another account already uses that email', 'EMAIL_TAKEN');
  }
  const passwordHash = body.newPassword ? await bcrypt.hash(body.newPassword, 12) : undefined;
  await prisma.user.update({ where: { id: me.id }, data: { name: body.name, email: newEmail, passwordHash } });
  res.json(await sessionPayload(me.id));
});

/** What "Delete account" would remove, to show before asking for the password. */
router.get('/me/deletion', requireAuth, async (req, res) => {
  res.json(await accountDeletionInfo(currentUser(req)));
});

const deleteSchema = z.object({ password: z.string().min(1, 'Enter your password').max(200), deletesWorkspace: z.boolean() });

/** Delete my account for good. POST, because some proxies drop the body of a DELETE request. */
router.post('/me/delete', authLimiter, requireAuth, async (req, res) => {
  const me = currentUser(req);
  const body = parse(deleteSchema, req.body);
  const { passwordHash } = await prisma.user.findUniqueOrThrow({ where: { id: me.id }, select: { passwordHash: true } });
  if (!(await bcrypt.compare(body.password, passwordHash))) throw new AppError(422, 'Password is incorrect', 'VALIDATION_ERROR');
  await deleteAccount(me, body.deletesWorkspace);
  res.status(204).end();
});

export default router;
