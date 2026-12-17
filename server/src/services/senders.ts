import { prisma } from '../lib/prisma.js';

/** Sender for a send: the explicitly chosen one (if still owned), else the user's default, else null (server SMTP). */
export async function resolveSenderId(userId: string, chosen?: string | null): Promise<string | null> {
  if (chosen) {
    const owned = await prisma.senderAccount.findFirst({ where: { id: chosen, userId }, select: { id: true } });
    if (owned) return owned.id;
  }
  const def = await prisma.senderAccount.findFirst({ where: { userId, isDefault: true }, select: { id: true } });
  return def?.id ?? null;
}
