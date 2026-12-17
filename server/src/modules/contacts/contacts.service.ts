import type { Prisma } from '@prisma/client';
import { prisma } from '../../lib/prisma.js';
import { notFound } from '../../lib/errors.js';
import { triggerAutomations } from '../../services/automation-engine.js';

export const contactInclude = {
  tags: { include: { tag: { select: { id: true, name: true } } } },
  _count: { select: { lists: true } },
} satisfies Prisma.ContactInclude;

type ContactWithTags = Prisma.ContactGetPayload<{ include: typeof contactInclude }>;

export const serializeContact = ({ tags, _count, ...contact }: ContactWithTags) => ({
  ...contact,
  tags: tags.map((t) => t.tag),
  listCount: _count.lists,
});

export async function assertListOwned(userId: string, listId: string) {
  const list = await prisma.list.findFirst({ where: { id: listId, userId }, select: { id: true } });
  if (!list) throw notFound('List');
}

/** Find-or-create tags by name for a user. */
export async function ensureTags(userId: string, names: string[]) {
  const unique = [...new Set(names.map((n) => n.trim()).filter(Boolean))];
  if (!unique.length) return [];
  await prisma.tag.createMany({ data: unique.map((name) => ({ userId, name })), skipDuplicates: true });
  return prisma.tag.findMany({ where: { userId, name: { in: unique } } });
}

/** Tag contacts; fires TAG_ADDED automations for newly-applied tags only. */
export async function addTagsToContacts(userId: string, contactIds: string[], tagNames: string[]) {
  const tags = await ensureTags(userId, tagNames);
  for (const tag of tags) {
    const existing = await prisma.contactTag.findMany({
      where: { tagId: tag.id, contactId: { in: contactIds } },
      select: { contactId: true },
    });
    const have = new Set(existing.map((e) => e.contactId));
    const fresh = contactIds.filter((id) => !have.has(id));
    if (!fresh.length) continue;
    await prisma.contactTag.createMany({
      data: fresh.map((contactId) => ({ contactId, tagId: tag.id })),
      skipDuplicates: true,
    });
    await triggerAutomations(userId, 'TAG_ADDED', fresh, tag.id);
  }
}

/** Replace a contact's tags with exactly `tagNames`. */
export async function setContactTags(userId: string, contactId: string, tagNames: string[]) {
  const tags = await ensureTags(userId, tagNames);
  await prisma.contactTag.deleteMany({
    where: { contactId, tagId: { notIn: tags.map((t) => t.id) } },
  });
  await addTagsToContacts(userId, [contactId], tags.map((t) => t.name));
}

/** Add contacts to a list; fires LIST_JOINED automations for new members only. Returns # added. */
export async function addContactsToList(userId: string, listId: string, contactIds: string[]) {
  await assertListOwned(userId, listId);
  const owned = await prisma.contact.findMany({
    where: { userId, id: { in: contactIds } },
    select: { id: true },
  });
  const existing = await prisma.listMember.findMany({
    where: { listId, contactId: { in: owned.map((c) => c.id) } },
    select: { contactId: true },
  });
  const have = new Set(existing.map((e) => e.contactId));
  const fresh = owned.map((c) => c.id).filter((id) => !have.has(id));
  if (!fresh.length) return 0;

  await prisma.listMember.createMany({
    data: fresh.map((contactId) => ({ listId, contactId })),
    skipDuplicates: true,
  });
  await triggerAutomations(userId, 'LIST_JOINED', fresh, listId);
  return fresh.length;
}

/** Replace a contact's list memberships with exactly `listIds`. */
export async function setContactLists(userId: string, contactId: string, listIds: string[]) {
  const lists = await prisma.list.findMany({ where: { userId, id: { in: listIds } }, select: { id: true } });
  const keep = lists.map((l) => l.id);
  await prisma.listMember.deleteMany({ where: { contactId, listId: { notIn: keep } } });
  for (const listId of keep) await addContactsToList(userId, listId, [contactId]);
}

/** Cancel in-flight automation runs when a contact unsubscribes. */
export async function cancelRunsForContacts(contactIds: string[]) {
  await prisma.automationRun.updateMany({
    where: { contactId: { in: contactIds }, status: { in: ['RUNNING', 'PAUSED'] } },
    data: { status: 'CANCELLED', nextRunAt: null, completedAt: new Date(), error: 'Contact unsubscribed' },
  });
}
