import type { NextFunction, Request, Response } from 'express';
import jwt, { type JwtPayload, type SignOptions } from 'jsonwebtoken';
import type { Role } from '@prisma/client';
import { env } from '../config/env.js';
import { AppError, unauthorized } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';

/** The signed-in user, loaded fresh on every request so role and access changes apply at once. */
export interface AuthUser {
  id: string;
  email: string;
  name: string;
  workspaceId: string;
  role: Role;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function signToken(user: { id: string; email: string }): string {
  return jwt.sign({ email: user.email }, env.JWT_SECRET, {
    subject: user.id,
    expiresIn: env.JWT_EXPIRES_IN as SignOptions['expiresIn'],
  });
}

export async function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) throw unauthorized();

  let subject: string;
  try {
    const payload = jwt.verify(header.slice(7), env.JWT_SECRET) as JwtPayload;
    if (!payload.sub) throw new Error('missing subject');
    subject = payload.sub;
  } catch {
    throw unauthorized('Invalid or expired session');
  }

  const user = await prisma.user.findUnique({
    where: { id: subject },
    select: { id: true, email: true, name: true, workspaceId: true, role: true, active: true },
  });
  if (!user) throw unauthorized('Invalid or expired session');
  if (!user.active) throw new AppError(401, 'Your access to this workspace has been turned off', 'DEACTIVATED');

  req.user = { id: user.id, email: user.email, name: user.name, workspaceId: user.workspaceId, role: user.role };
  next();
}

/** The signed-in user. Only call behind requireAuth. */
export function currentUser(req: Request): AuthUser {
  if (!req.user) throw unauthorized();
  return req.user;
}
