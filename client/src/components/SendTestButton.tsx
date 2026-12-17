import { useState } from 'react';
import { FlaskConical } from 'lucide-react';
import { toast } from 'sonner';
import { Field, Modal, Spinner } from '@/components/ui';
import { useAppSelector } from '@/app/hooks';
import { selectCurrentUser } from '@/features/auth/authSlice';
import { getErrorMessage } from '@/lib/utils';

/** Opens a dialog to send a one-off test email (rendered with sample data, not tracked). */
export function SendTestButton({
  onSend,
  disabled,
}: {
  onSend: (to: string) => Promise<unknown>;
  disabled?: boolean;
}) {
  const user = useAppSelector(selectCurrentUser);
  const [open, setOpen] = useState(false);
  const [to, setTo] = useState('');
  const [busy, setBusy] = useState(false);

  const send = async () => {
    setBusy(true);
    try {
      await onSend(to);
      toast.success(`Test email sent to ${to}`);
      setOpen(false);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <button
        type="button"
        className="btn-secondary"
        disabled={disabled}
        onClick={() => {
          setTo(user?.email ?? '');
          setOpen(true);
        }}
      >
        <FlaskConical className="h-4 w-4" /> Send test
      </button>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        title="Send a test email"
        description="Merge tags are filled with sample data. Saved changes only."
        size="sm"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setOpen(false)}>
              Cancel
            </button>
            <button className="btn-primary" onClick={send} disabled={busy || !to}>
              {busy && <Spinner />} Send
            </button>
          </>
        }
      >
        <Field label="Recipient">
          <input type="email" className="input" value={to} onChange={(e) => setTo(e.target.value)} autoFocus />
        </Field>
      </Modal>
    </>
  );
}
