import type { NextFunction, Request, Response } from 'express';
import type { Role } from '@prisma/client';
import { AppError } from './errors.js';
import { prisma } from './prisma.js';
import { currentUser, type AuthUser } from '../middleware/auth.js';

export const forbidden = (message = 'You do not have permission to do this') =>
  new AppError(403, message, 'FORBIDDEN');

/** Admins and managers can edit any record. */
export const canEditAll = (user: AuthUser) => user.role === 'ADMIN' || user.role === 'MANAGER';

/**
 * Reps can edit records they own, and records nobody owns yet.
 * Everyone in the workspace can see every record.
 */
export const canEditOwned = (user: AuthUser, ownerId: string | null | undefined) =>
  canEditAll(user) || !ownerId || ownerId === user.id;

export function assertCanEdit(user: AuthUser, ownerId: string | null | undefined, what = 'record') {
  if (!canEditOwned(user, ownerId)) throw forbidden(`Only the owner, a manager or an admin can change this ${what}`);
}

/**
 * Who a new or edited record may be owned by. Reps can only give records to themselves;
 * managers and admins can pick any active teammate.
 */
export async function resolveOwner(user: AuthUser, requested: string | null | undefined): Promise<string | null | undefined> {
  if (requested === undefined) return undefined;
  if (requested === null) return canEditAll(user) ? null : user.id;
  if (requested !== user.id && !canEditAll(user)) throw forbidden('Reps can only assign records to themselves');
  const owner = await prisma.user.findFirst({
    where: { id: requested, workspaceId: user.workspaceId, active: true },
    select: { id: true },
  });
  if (!owner) throw new AppError(422, 'That owner is not an active member of this workspace', 'VALIDATION_ERROR');
  return owner.id;
}

export function requireRole(...roles: Role[]) {
  return (req: Request, _res: Response, next: NextFunction) => {
    if (!roles.includes(currentUser(req).role)) throw forbidden();
    next();
  };
}

/** Check that linked records belong to the caller's workspace before saving a reference to them. */
export async function assertLinks(
  workspaceId: string,
  links: { companyId?: string | null; contactId?: string | null; dealId?: string | null },
) {
  const checks: Promise<void>[] = [];
  if (links.companyId)
    checks.push(
      prisma.company
        .findFirst({ where: { id: links.companyId, workspaceId }, select: { id: true } })
        .then((r) => void (r ?? fail('Company'))),
    );
  if (links.contactId)
    checks.push(
      prisma.contact
        .findFirst({ where: { id: links.contactId, workspaceId }, select: { id: true } })
        .then((r) => void (r ?? fail('Contact'))),
    );
  if (links.dealId)
    checks.push(
      prisma.deal
        .findFirst({ where: { id: links.dealId, workspaceId }, select: { id: true } })
        .then((r) => void (r ?? fail('Deal'))),
    );
  await Promise.all(checks);
}

function fail(what: string): never {
  throw new AppError(422, `${what} not found in this workspace`, 'VALIDATION_ERROR');
}

/** Small select used whenever a record shows who owns it. */
export const userSummary = { select: { id: true, name: true, email: true } } as const;
