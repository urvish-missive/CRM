import type { NextFunction, Request, Response } from 'express';
import jwt, { type JwtPayload, type SignOptions } from 'jsonwebtoken';
import { env } from '../config/env.js';
import { unauthorized } from '../lib/errors.js';

export interface AuthUser {
  id: string;
  email: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export function signToken(user: AuthUser): string {
  return jwt.sign({ email: user.email }, env.JWT_SECRET, {
    subject: user.id,
    expiresIn: env.JWT_EXPIRES_IN as SignOptions['expiresIn'],
  });
}

export function requireAuth(req: Request, _res: Response, next: NextFunction) {
  const header = req.headers.authorization;
  if (!header?.startsWith('Bearer ')) throw unauthorized();

  try {
    const payload = jwt.verify(header.slice(7), env.JWT_SECRET) as JwtPayload & { email: string };
    if (!payload.sub) throw new Error('missing subject');
    req.user = { id: payload.sub, email: payload.email };
    next();
  } catch {
    throw unauthorized('Invalid or expired session');
  }
}

/** The authenticated user's id. Only call behind requireAuth. */
export function userId(req: Request): string {
  if (!req.user) throw unauthorized();
  return req.user.id;
}
