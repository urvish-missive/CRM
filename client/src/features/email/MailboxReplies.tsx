import { useState } from 'react';
import { Inbox, RefreshCw } from 'lucide-react';
import { toast } from 'sonner';
import { Field, Modal, Spinner } from '@/components/ui';
import { getErrorMessage, timeAgo } from '@/lib/utils';
import type { SenderAccount } from '@/types';
import { useCheckRepliesMutation, useGetRepliesStatusQuery, useSaveRepliesMutation } from './emailApi';

const isMicrosoft = (host: string) => /(^|\.)(office365|outlook|hotmail)\.com$/i.test(host);

/** On a mailbox card: are replies picked up, when was the last check, and what went wrong. */
export function MailboxReplies({ sender, editable }: { sender: SenderAccount; editable: boolean }) {
  const { data } = useGetRepliesStatusQuery(undefined, { pollingInterval: 60_000 });
  const [check, { isLoading }] = useCheckRepliesMutation();
  const [editing, setEditing] = useState(false);
  if (data === undefined) return null;
  const status = data?.[sender.id];
  const blocked = isMicrosoft(sender.host);

  const run = async () => {
    try {
      const { saved } = await check(sender.id).unwrap();
      toast.success(saved ? `${saved} new email${saved === 1 ? '' : 's'} from contacts saved as notes` : 'Checked. No new replies.');
    } catch (err) {
      toast.error(getErrorMessage(err), { duration: 10_000 });
    }
  };

  const text = !data
    ? 'Replies are not read yet: update the database first (npm run db:deploy).'
    : blocked
      ? 'Replies are not read: Microsoft does not allow it with a password.'
      : !sender.hasPassword
        ? 'Replies are not read: add the mailbox password.'
        : !status?.enabled || !sender.active
          ? 'Replies are not read (off).'
          : status.lastCheckedAt
            ? `Replies saved as notes · checked ${timeAgo(status.lastCheckedAt)}`
            : 'Replies saved as notes · first check soon';

  return (
    <div className="mt-3 border-t border-slate-100 pt-3">
      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-600">
        <Inbox className="h-4 w-4 shrink-0 text-slate-400" />
        <span className="min-w-0 flex-1">{text}</span>
        {editable && status && !blocked && (
          <span className="flex gap-1">
            {status.enabled && sender.active && sender.hasPassword && (
              <button className="btn-ghost btn-sm" onClick={run} disabled={isLoading}>
                <RefreshCw className={isLoading ? 'h-3.5 w-3.5 animate-spin' : 'h-3.5 w-3.5'} /> Check now
              </button>
            )}
            <button className="btn-ghost btn-sm" onClick={() => setEditing(true)}>
              Change
            </button>
          </span>
        )}
      </div>
      {status?.enabled && status.lastError && !blocked && <p className="mt-2 rounded-md bg-red-50 p-2 text-xs text-red-700">Reading replies failed: {status.lastError}</p>}
      {editing && status && <RepliesModal sender={sender} status={status} onClose={() => setEditing(false)} />}
    </div>
  );
}

function RepliesModal({ sender, status, onClose }: { sender: SenderAccount; status: { enabled: boolean; host: string; port: number }; onClose: () => void }) {
  const [enabled, setEnabled] = useState(status.enabled);
  const [host, setHost] = useState(status.host);
  const [port, setPort] = useState(status.port);
  const [save, { isLoading }] = useSaveRepliesMutation();
  const submit = async () => {
    try {
      await save({ id: sender.id, enabled, host: host.trim(), port }).unwrap();
      toast.success('Saved');
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={`Replies to ${sender.label}`}
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn-primary" onClick={submit} disabled={isLoading || !host.trim()}>
            {isLoading && <Spinner />} Save
          </button>
        </>
      }
    >
      <div className="space-y-4">
        <label className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-0.5" checked={enabled} onChange={(e) => setEnabled(e.target.checked)} />
          <span>
            Save emails from contacts as notes
            <span className="mt-0.5 block text-xs text-slate-500">
              Checked every 2 minutes. Only emails from people in your Contacts are saved. Your mailbox itself is not changed.
            </span>
          </span>
        </label>
        <div className="grid grid-cols-[1fr_6rem] gap-3">
          <Field label="Incoming server (IMAP)" htmlFor="r-host">
            <input id="r-host" className="input" value={host} onChange={(e) => setHost(e.target.value)} />
          </Field>
          <Field label="Port" htmlFor="r-port">
            <input id="r-port" type="number" min={1} max={65535} className="input" value={port} onChange={(e) => setPort(Number(e.target.value))} />
          </Field>
        </div>
        <p className="text-xs text-slate-500">It signs in with the same username and password as for sending.</p>
      </div>
    </Modal>
  );
}
