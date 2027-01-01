import { useAppSelector } from '@/app/hooks';
import { selectCurrentUser, selectWorkspace } from '@/features/auth/authSlice';

/** What the signed-in user may do. The server enforces the same rules. */
export function usePermissions() {
  const user = useAppSelector(selectCurrentUser);
  const workspace = useAppSelector(selectWorkspace);
  const role = user?.role ?? 'REP';
  const editAll = role === 'ADMIN' || role === 'MANAGER';
  return {
    user,
    role,
    currency: workspace?.currency ?? 'USD',
    isAdmin: role === 'ADMIN',
    /** Managers and admins: hand records to a teammate, make automation rules. */
    editAll,
    /** Admins see and edit every record, everyone else only their own. */
    canEdit: (ownerId: string | null | undefined) => role === 'ADMIN' || (Boolean(ownerId) && ownerId === user?.id),
    /** Templates are shared by the team. */
    canEditTemplate: (createdById: string | null) => editAll || !createdById || createdById === user?.id,
    /** Mailboxes are personal: your own or a shared one. Admins use all of them. */
    canUseMailbox: (ownerId: string | null) => role === 'ADMIN' || !ownerId || ownerId === user?.id,
    canEditActivity: (a: { authorId: string | null; assigneeId: string | null }) =>
      editAll || a.authorId === user?.id || a.assigneeId === user?.id,
  };
}
