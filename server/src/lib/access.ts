import type { NextFunction, Request, Response } from 'express';
import type { Prisma, Role } from '@prisma/client';
import { AppError } from './errors.js';
import { prisma } from './prisma.js';
import { currentUser, type AuthUser } from '../middleware/auth.js';

export const forbidden = (message = 'You do not have permission to do this') =>
  new AppError(403, message, 'FORBIDDEN');

/**
 * Who sees what: admins see every record in the workspace; managers and reps see only the contacts, companies,
 * campaigns and deals they own. Records without an owner are for admins to assign.
 * Put these filters in an AND, so nothing from the request can replace them.
 */
export const ownRecords = (user: AuthUser) => ({
  workspaceId: user.workspaceId,
  ...(user.role !== 'ADMIN' && { ownerId: user.id }),
});

/** Companies you own, and those your own contacts work at. */
export const visibleCompanies = (user: AuthUser): Prisma.CompanyWhereInput => ({
  workspaceId: user.workspaceId,
  ...(user.role !== 'ADMIN' && { OR: [{ ownerId: user.id }, { contacts: { some: { ownerId: user.id } } }] }),
});

/** Notes and follow-ups on records you can see, and follow-ups given to you. */
export const visibleActivities = (user: AuthUser): Prisma.ActivityWhereInput => ({
  workspaceId: user.workspaceId,
  ...(user.role !== 'ADMIN' && {
    OR: [
      { contact: { ownerId: user.id } },
      { assigneeId: user.id },
      { contactId: null, OR: [{ authorId: user.id }, { company: visibleCompanies(user) }, { deal: { ownerId: user.id } }] },
    ],
  }),
});

/** When a lead gets another owner, the open follow-ups of the old owner go along. */
export async function moveFollowUps(contactIds: string[], from: string | null, to: string | null | undefined) {
  if (!contactIds.length || !from || !to || from === to) return;
  await prisma.activity.updateMany({ where: { contactId: { in: contactIds }, completedAt: null, assigneeId: from }, data: { assigneeId: to } });
}

/** Managers and admins can hand records to a teammate and change any note on the records they see. */
export const canEditAll = (user: AuthUser) => user.role === 'ADMIN' || user.role === 'MANAGER';

/** Admins edit every record, everyone else the ones they own. */
export const canEditOwned = (user: AuthUser, ownerId: string | null | undefined) =>
  user.role === 'ADMIN' || ownerId === user.id;

export function assertCanEdit(user: AuthUser, ownerId: string | null | undefined, what = 'record') {
  if (!canEditOwned(user, ownerId)) throw forbidden(`Only the owner or an admin can change this ${what}`);
}

/**
 * Mailboxes are personal: managers and reps see and send from their own, and from shared ones without an owner.
 * Admins see and use all of them.
 */
export const canUseMailbox = (user: AuthUser, ownerId: string | null) => user.role === 'ADMIN' || !ownerId || ownerId === user.id;

/** The same rule as a database filter. */
export const visibleMailboxes = (user: AuthUser) => ({
  workspaceId: user.workspaceId,
  ...(user.role !== 'ADMIN' && { OR: [{ ownerId: user.id }, { ownerId: null }] }),
});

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

/** Check that the caller can see the linked records before saving a reference to them. */
export async function assertLinks(
  me: AuthUser,
  links: { companyId?: string | null; contactId?: string | null; dealId?: string | null },
) {
  const checks: Promise<void>[] = [];
  if (links.companyId)
    checks.push(
      prisma.company
        .findFirst({ where: { AND: [{ id: links.companyId }, visibleCompanies(me)] }, select: { id: true } })
        .then((r) => void (r ?? fail('Company'))),
    );
  if (links.contactId)
    checks.push(
      prisma.contact
        .findFirst({ where: { AND: [{ id: links.contactId }, ownRecords(me)] }, select: { id: true } })
        .then((r) => void (r ?? fail('Contact'))),
    );
  if (links.dealId)
    checks.push(
      prisma.deal
        .findFirst({ where: { AND: [{ id: links.dealId }, ownRecords(me)] }, select: { id: true } })
        .then((r) => void (r ?? fail('Deal'))),
    );
  await Promise.all(checks);
}

function fail(what: string): never {
  throw new AppError(422, `${what} not found`, 'VALIDATION_ERROR');
}

/** Small select used whenever a record shows who owns it. */
export const userSummary = { select: { id: true, name: true, email: true } } as const;
