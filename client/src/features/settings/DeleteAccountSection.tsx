import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { useAppDispatch } from '@/app/hooks';
import { Field, Modal, PageLoader, PasswordInput, Spinner } from '@/components/ui';
import { useDeleteAccountMutation, useGetAccountDeletionQuery, type AccountDeletionInfo } from '@/features/auth/authApi';
import { loggedOut } from '@/features/auth/authSlice';
import { formatNumber, getErrorMessage } from '@/lib/utils';

export function DeleteAccountSection({ Section }: { Section: React.ComponentType<{ title: string; description?: string; children: React.ReactNode }> }) {
  const [open, setOpen] = useState(false);
  return (
    <Section title="Delete account" description="Remove your account for good. This cannot be undone.">
      <p className="mb-3 text-sm text-slate-500">You'll see exactly what is deleted, and enter your password, before anything happens.</p>
      <button className="btn-danger" onClick={() => setOpen(true)}>
        <Trash2 className="h-4 w-4" /> Delete my account
      </button>
      {open && <DeleteAccountModal onClose={() => setOpen(false)} />}
    </Section>
  );
}

const count = (n: number, one: string, many: string) => `${formatNumber(n)} ${n === 1 ? one : many}`;

function DeleteAccountModal({ onClose }: { onClose: () => void }) {
  const dispatch = useAppDispatch();
  const { data: info, error } = useGetAccountDeletionQuery(undefined, { refetchOnMountOrArgChange: true });
  const [remove, { isLoading }] = useDeleteAccountMutation();
  const [password, setPassword] = useState('');
  const close = () => !isLoading && onClose();

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!info) return;
    try {
      await remove({ password, deletesWorkspace: info.deletesWorkspace }).unwrap();
      toast.success('Your account was deleted');
      dispatch(loggedOut());
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const blocked = !info || info.needsAnotherAdmin;
  return (
    <Modal
      open
      onClose={close}
      title={info?.deletesWorkspace ? 'Delete your account and all its data?' : 'Delete your account?'}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={close} disabled={isLoading}>
            Cancel
          </button>
          {!blocked && (
            <button type="submit" form="delete-account" className="btn-danger" disabled={isLoading || !password}>
              {isLoading && <Spinner />} {info.deletesWorkspace ? 'Delete everything' : 'Delete my account'}
            </button>
          )}
        </>
      }
    >
      {error ? (
        <p className="text-sm text-red-600">{getErrorMessage(error)}</p>
      ) : !info ? (
        <PageLoader />
      ) : (
        <form id="delete-account" onSubmit={submit} className="space-y-4 text-sm text-slate-600">
          <Consequences info={info} />
          {!blocked && (
            <Field label="Your password" htmlFor="d-pass">
              <PasswordInput id="d-pass" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
            </Field>
          )}
        </form>
      )}
    </Modal>
  );
}

function Consequences({ info }: { info: AccountDeletionInfo }) {
  if (info.needsAnotherAdmin)
    return (
      <p>
        You are the only admin, and your team still needs one. Make a teammate an admin on the{' '}
        <Link to="/team" className="font-medium text-brand-700 hover:underline">
          Team page
        </Link>{' '}
        first, then come back here.
      </p>
    );
  if (info.deletesWorkspace)
    return (
      <>
        <p>Nobody else can sign in to this workspace, so all of it is deleted with your account:</p>
        <ul className="list-disc space-y-1 pl-5">
          <li>
            {count(info.contacts, 'contact', 'contacts')} and {count(info.companies, 'company', 'companies')}, with their notes and history
          </li>
          <li>{count(info.campaigns, 'email campaign', 'email campaigns')}, templates, automations and connected mailboxes</li>
        </ul>
        <p className="font-medium text-red-700">This cannot be undone.</p>
      </>
    );
  return (
    <>
      <ul className="list-disc space-y-1 pl-5">
        <li>You can no longer sign in.</li>
        {info.mailboxes > 0 && <li>{count(info.mailboxes, 'mailbox you connected is', 'mailboxes you connected are')} removed.</li>}
        <li>Your running campaigns are paused.</li>
        <li>Contacts, companies, notes and campaigns stay with your team, without an owner.</li>
      </ul>
      <p className="font-medium text-red-700">This cannot be undone.</p>
    </>
  );
}
