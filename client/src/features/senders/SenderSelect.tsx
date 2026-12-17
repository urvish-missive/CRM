import { Link } from 'react-router-dom';
import { useGetSendersQuery } from './sendersApi';

/** Sender account picker. An empty value means "use the default sender". */
export function SenderSelect({
  value,
  onChange,
  id,
}: {
  value: string | null | undefined;
  onChange: (senderId: string | null) => void;
  id?: string;
}) {
  const { data: senders } = useGetSendersQuery();
  const def = senders?.find((s) => s.isDefault);

  return (
    <div>
      <select id={id} className="input" value={value ?? ''} onChange={(e) => onChange(e.target.value || null)}>
        <option value="">
          {def ? `Default: ${def.label} (${def.fromEmail})` : 'Default: server SMTP settings'}
        </option>
        {senders?.map((s) => (
          <option key={s.id} value={s.id}>
            {s.label} – {s.fromName} &lt;{s.fromEmail}&gt;
            {s.status === 'FAILED' ? ' ⚠ connection failing' : s.status === 'UNVERIFIED' ? ' (unverified)' : ''}
          </option>
        ))}
      </select>
      <p className="mt-1 text-xs text-slate-500">
        {senders?.length ? 'Sends through this account.' : 'No sender connected yet. '}
        <Link to="/senders" className="font-medium text-brand-700 hover:underline">
          Manage senders
        </Link>
      </p>
    </div>
  );
}
