import type { Prisma } from '@prisma/client';
import { AppError } from '../lib/errors.js';
import { prisma } from '../lib/prisma.js';
import type { AuthUser } from '../middleware/auth.js';

type Db = Prisma.TransactionClient;

/**
 * What deleting this account would do.
 * - Nobody else can sign in to the workspace: it goes too, with everything in it.
 * - There are active teammates: only the account goes, and the workspace must keep an admin.
 */
async function deletionScope(db: Db, me: AuthUser) {
  const others = await db.user.findMany({
    where: { workspaceId: me.workspaceId, id: { not: me.id }, active: true },
    select: { role: true },
  });
  const deletesWorkspace = others.length === 0;
  return {
    deletesWorkspace,
    teammates: others.length,
    needsAnotherAdmin: !deletesWorkspace && me.role === 'ADMIN' && !others.some((o) => o.role === 'ADMIN'),
  };
}

export async function accountDeletionInfo(me: AuthUser) {
  const where = { workspaceId: me.workspaceId };
  const [scope, contacts, companies, campaigns, mailboxes] = await Promise.all([
    deletionScope(prisma, me),
    prisma.contact.count({ where }),
    prisma.company.count({ where }),
    prisma.campaign.count({ where }),
    prisma.senderAccount.count({ where: { ...where, ownerId: me.id } }),
  ]);
  return { ...scope, contacts, companies, campaigns, mailboxes };
}

/** Permanent. The caller has already checked the password. */
export async function deleteAccount(me: AuthUser, expectsWorkspaceDeletion: boolean) {
  return prisma.$transaction(
    async (tx) => {
      // One at a time per workspace, so the last two admins can't both leave at once.
      await tx.$queryRaw`SELECT id FROM Workspace WHERE id = ${me.workspaceId} FOR UPDATE`;
      const { deletesWorkspace, needsAnotherAdmin } = await deletionScope(tx, me);
      if (needsAnotherAdmin) {
        throw new AppError(422, 'You are the only admin. Make a teammate an admin on the Team page first.', 'LAST_ADMIN');
      }
      if (deletesWorkspace !== expectsWorkspaceDeletion) {
        throw new AppError(409, 'Your team changed in the meantime. Close this window, open it again and check what will be deleted.', 'TEAM_CHANGED');
      }
      if (deletesWorkspace) {
        // Deals block the deletion of their stage, so they go first. Everything else follows the workspace.
        await tx.deal.deleteMany({ where: { workspaceId: me.workspaceId } });
        await tx.workspace.delete({ where: { id: me.workspaceId } });
        return;
      }
      // Their mailboxes (with the saved passwords) go with them; what was sending for them stops.
      await tx.campaign.updateMany({
        where: { workspaceId: me.workspaceId, status: 'ACTIVE', OR: [{ ownerId: me.id }, { sender: { ownerId: me.id } }] },
        data: { status: 'PAUSED' },
      });
      await tx.senderAccount.deleteMany({ where: { workspaceId: me.workspaceId, ownerId: me.id } });
      // A manager's rules act only on that manager's leads; without them the rules would act on everyone's.
      if (me.role !== 'ADMIN') await tx.automation.updateMany({ where: { createdById: me.id }, data: { enabled: false } });
      // Contacts, companies, notes and campaigns stay with the team, without an owner.
      await tx.user.delete({ where: { id: me.id } });
    },
    { maxWait: 10_000, timeout: 60_000 },
  );
}
