import { Prisma } from '@prisma/client';
import { prisma } from '../lib/prisma.js';

/** True when the tables for replies and notifications have not been added to this database yet (`npm run db:deploy`). */
export const tablesMissing = (err: unknown) => err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2021';

/**
 * Who should hear about a contact: their owner, or the people in `fallback` (a mailbox or campaign owner),
 * or the admins when neither is an active teammate.
 */
export async function whoToNotify(workspaceId: string, ownerId: string | null, fallback: (string | null | undefined)[] = []) {
  const wanted = [ownerId, ...fallback].filter((id): id is string => Boolean(id));
  const users = await prisma.user.findMany({
    where: { workspaceId, active: true, OR: [{ id: { in: wanted } }, { role: 'ADMIN' }] },
    select: { id: true, role: true },
  });
  const first = wanted.find((id) => users.some((u) => u.id === id));
  return first ? [first] : users.filter((u) => u.role === 'ADMIN').map((u) => u.id);
}
