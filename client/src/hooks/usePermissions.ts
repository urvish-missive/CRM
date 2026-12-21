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
    editAll,
    /** Reps edit records they own or that nobody owns; managers and admins edit everything. */
    canEdit: (ownerId: string | null | undefined) => editAll || !ownerId || ownerId === user?.id,
    canEditActivity: (a: { authorId: string | null; assigneeId: string | null }) =>
      editAll || a.authorId === user?.id || a.assigneeId === user?.id,
  };
}
