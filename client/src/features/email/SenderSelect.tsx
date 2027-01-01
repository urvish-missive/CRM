import { Link } from 'react-router-dom';
import { Field } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import type { Campaign } from '@/types';
import { useGetSendersQuery } from './emailApi';

/** Your own mailbox before a shared one or a teammate's. */
export function useDefaultSender() {
  const { user } = usePermissions();
  const { data: senders = [] } = useGetSendersQuery();
  const active = senders.filter((s) => s.active);
  return active.find((s) => s.ownerId === user?.id) ?? active.find((s) => !s.ownerId) ?? active[0] ?? null;
}

/** The mailbox a campaign sends from. */
export function SenderSelect({ value, onChange, current, disabled }: { value: string; onChange: (id: string) => void; current?: Campaign['sender']; disabled?: boolean }) {
  const { canUseMailbox } = usePermissions();
  const { data: senders = [], isLoading } = useGetSendersQuery();
  // The list holds only mailboxes you may use; the campaign's own may be a teammate's.
  const foreign = current && !canUseMailbox(current.ownerId) ? current : null;
  return (
    <Field label="Send from" htmlFor="c-sender" hint={foreign && value === foreign.id ? "A teammate's mailbox. Choose your own to change or start this campaign." : undefined}>
      <select id="c-sender" className="input" value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        <option value="">Choose a mailbox…</option>
        {foreign && (
          <option value={foreign.id} disabled>
            {foreign.fromEmail} (teammate's mailbox)
          </option>
        )}
        {senders.map((s) => (
          <option key={s.id} value={s.id} disabled={!s.active}>
            {s.fromName} ({s.fromEmail}){!s.active ? ' – off' : ''}
          </option>
        ))}
      </select>
      {!isLoading && !senders.length && (
        <p className="mt-1 text-xs text-amber-700">
          No mailbox connected yet.{' '}
          <Link className="font-medium underline" to="/email/setup">
            Connect one
          </Link>
        </p>
      )}
    </Field>
  );
}
