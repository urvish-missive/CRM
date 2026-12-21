import crypto from 'node:crypto';
import { prisma } from '../../lib/prisma.js';
import { AppError } from '../../lib/errors.js';

export const hashToken = (token: string) => crypto.createHash('sha256').update(token).digest('hex');

export const newInviteToken = () => crypto.randomBytes(32).toString('base64url');

/** An invite that exists, hasn't been used and hasn't expired. */
export async function findValidInvite(token: string) {
  const invite = await prisma.invite.findUnique({
    where: { tokenHash: hashToken(token) },
    include: { workspace: { select: { name: true } } },
  });
  if (!invite || invite.acceptedAt || invite.expiresAt < new Date()) {
    throw new AppError(404, 'This invite link is invalid, used or expired. Ask your admin for a new one.', 'NOT_FOUND');
  }
  return invite;
}
