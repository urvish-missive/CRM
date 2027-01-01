import { Router } from 'express';
import { Role } from '@prisma/client';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { prisma } from '../../lib/prisma.js';
import { idParam, parse } from '../../lib/validate.js';
import { AppError, conflict, notFound } from '../../lib/errors.js';
import { forbidden, requireRole } from '../../lib/access.js';
import { currentUser } from '../../middleware/auth.js';
import { emailInvite } from './invite-email.js';
import { hashToken, newInviteToken } from './invites.js';

const router = Router();

/** Everyone can see the team (to pick owners and assignees). */
router.get('/', async (req, res) => {
  const me = currentUser(req);
  const members = await prisma.user.findMany({
    where: { workspaceId: me.workspaceId },
    orderBy: [{ active: 'desc' }, { name: 'asc' }],
    select: { id: true, name: true, email: true, role: true, active: true, createdAt: true },
  });
  res.json(members);
});

router.get('/invites', requireRole('ADMIN'), async (req, res) => {
  const me = currentUser(req);
  const invites = await prisma.invite.findMany({
    where: { workspaceId: me.workspaceId, acceptedAt: null, expiresAt: { gt: new Date() } },
    orderBy: { createdAt: 'desc' },
    select: { id: true, email: true, role: true, expiresAt: true, createdAt: true, invitedBy: { select: { name: true } } },
  });
  res.json(invites);
});

const inviteBody = z.object({
  email: z.string().trim().toLowerCase().email(),
  role: z.nativeEnum(Role).default('REP'),
});

/**
 * Creates an invite and emails its link from the admin's mailbox. The link is also returned, once,
 * so the admin can send it themselves when there is no mailbox or the email fails.
 */
router.post('/invites', requireRole('ADMIN'), async (req, res) => {
  const me = currentUser(req);
  const body = parse(inviteBody, req.body);
  if (await prisma.user.findUnique({ where: { email: body.email }, select: { id: true } })) {
    throw conflict('Someone with this email already has an account');
  }
  // A fresh invite replaces any earlier pending one for the same address.
  await prisma.invite.deleteMany({ where: { workspaceId: me.workspaceId, email: body.email, acceptedAt: null } });

  const token = newInviteToken();
  const invite = await prisma.invite.create({
    data: {
      workspaceId: me.workspaceId,
      email: body.email,
      role: body.role,
      tokenHash: hashToken(token),
      invitedById: me.id,
      expiresAt: new Date(Date.now() + env.INVITE_TTL_DAYS * 24 * 60 * 60 * 1000),
    },
  });
  const link = `${env.CLIENT_URL}/invite/${token}`;
  const delivery = await emailInvite(me, invite, link);
  res.status(201).json({
    id: invite.id,
    email: invite.email,
    role: invite.role,
    expiresAt: invite.expiresAt,
    link,
    ...delivery,
  });
});

router.delete('/invites/:id', requireRole('ADMIN'), async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const { count } = await prisma.invite.deleteMany({ where: { id, workspaceId: me.workspaceId, acceptedAt: null } });
  if (!count) throw notFound('Invite');
  res.status(204).end();
});

const memberBody = z.object({
  role: z.nativeEnum(Role).optional(),
  active: z.boolean().optional(),
});

/** Change a teammate's role, or turn their access off and on. */
router.patch('/:id', requireRole('ADMIN'), async (req, res) => {
  const me = currentUser(req);
  const { id } = parse(idParam, req.params);
  const body = parse(memberBody, req.body);
  const member = await prisma.user.findFirst({ where: { id, workspaceId: me.workspaceId } });
  if (!member) throw notFound('Team member');

  const losesAdmin = member.role === 'ADMIN' && ((body.role && body.role !== 'ADMIN') || body.active === false);
  if (losesAdmin) {
    const admins = await prisma.user.count({ where: { workspaceId: me.workspaceId, role: 'ADMIN', active: true } });
    if (admins <= 1) throw new AppError(422, 'The workspace needs at least one active admin', 'LAST_ADMIN');
  }
  if (id === me.id && body.active === false) throw forbidden('You cannot turn off your own access');

  const updated = await prisma.user.update({
    where: { id },
    data: { role: body.role, active: body.active },
    select: { id: true, name: true, email: true, role: true, active: true, createdAt: true },
  });
  res.json(updated);
});

export default router;
