import { useEffect, useRef, useState, type ReactNode } from 'react';
import { AlertTriangle, HelpCircle } from 'lucide-react';
import { cn } from '@/lib/utils';
import { Modal } from './Modal';

export interface ConfirmOptions {
  title: string;
  /** Extra detail under the title. */
  message?: ReactNode;
  confirmLabel?: string;
  cancelLabel?: string;
  /** Red button and warning icon, for deleting or turning things off. Default true. */
  danger?: boolean;
}

type Request = ConfirmOptions & { resolve: (ok: boolean) => void };

let show: ((r: Request) => void) | null = null;

/**
 * Ask the user to confirm, in the app's own dialog instead of the browser's confirm().
 *   if (!(await confirmDialog({ title: 'Delete Jane?', confirmLabel: 'Delete' }))) return;
 * Needs <ConfirmHost /> mounted once (main.tsx).
 */
export function confirmDialog(options: ConfirmOptions): Promise<boolean> {
  return new Promise((resolve) => {
    if (!show) {
      resolve(false);
      return;
    }
    show({ ...options, resolve });
  });
}

export function ConfirmHost() {
  const [request, setRequest] = useState<Request | null>(null);
  const confirmButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    show = (r) =>
      setRequest((current) => {
        current?.resolve(false); // a newer question replaces an unanswered one
        return r;
      });
    return () => {
      show = null;
    };
  }, []);

  useEffect(() => {
    if (request) setTimeout(() => confirmButton.current?.focus(), 0);
  }, [request]);

  const answer = (ok: boolean) => {
    request?.resolve(ok);
    setRequest(null);
  };

  const danger = request?.danger ?? true;
  const Icon = danger ? AlertTriangle : HelpCircle;

  return (
    <Modal
      open={Boolean(request)}
      onClose={() => answer(false)}
      title={request?.title ?? ''}
      size="sm"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={() => answer(false)}>
            {request?.cancelLabel ?? 'Cancel'}
          </button>
          <button ref={confirmButton} type="button" className={danger ? 'btn-danger' : 'btn-primary'} onClick={() => answer(true)}>
            {request?.confirmLabel ?? (danger ? 'Delete' : 'Confirm')}
          </button>
        </>
      }
    >
      <div className="flex gap-3">
        <span
          className={cn(
            'flex h-9 w-9 shrink-0 items-center justify-center rounded-full',
            danger ? 'bg-red-50 text-red-600' : 'bg-brand-50 text-brand-700',
          )}
        >
          <Icon className="h-5 w-5" />
        </span>
        <div className="whitespace-pre-line pt-1.5 text-sm text-slate-600">{request?.message ?? 'Are you sure?'}</div>
      </div>
    </Modal>
  );
}
