import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { X } from 'lucide-react';
import { cn } from '@/lib/utils';

interface ModalProps {
  open: boolean;
  onClose: () => void;
  title: string;
  description?: string;
  children: ReactNode;
  footer?: ReactNode;
  size?: 'sm' | 'md' | 'lg' | 'xl' | 'full';
}

const sizes = { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl', xl: 'max-w-4xl', full: 'max-w-[min(1400px,96vw)]' };

/** Open dialogs, the one on top last: Escape closes only that one. */
const openModals: object[] = [];

export function Modal({ open, onClose, title, description, children, footer, size = 'md' }: ModalProps) {
  const me = useRef({});
  useEffect(() => {
    if (!open) return;
    const self = me.current;
    openModals.push(self);
    document.body.style.overflow = 'hidden';
    return () => {
      openModals.splice(openModals.indexOf(self), 1);
      if (!openModals.length) document.body.style.overflow = '';
    };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && openModals.at(-1) === me.current && onClose();
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return createPortal(
    // The dialog never grows past the window: header and footer stay put and only the body scrolls,
    // so the backdrop itself never shows a scrollbar.
    <div
      className={cn(
        'fixed inset-0 z-50 flex justify-center bg-slate-900/40 p-4 backdrop-blur-[1px]',
        size === 'sm' || size === 'md' ? 'items-start pt-[10vh]' : 'items-center',
      )}
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className={cn(
          'card flex w-full flex-col overflow-hidden shadow-xl',
          size === 'sm' || size === 'md' ? 'max-h-[calc(90vh-2rem)]' : 'max-h-[calc(100vh-2rem)]',
          sizes[size],
        )}
      >
        <div className="flex shrink-0 items-start justify-between gap-4 border-b border-slate-100 px-5 py-4">
          <div>
            <h2 className="text-base font-semibold text-slate-900">{title}</h2>
            {description && <p className="mt-0.5 text-sm text-slate-500">{description}</p>}
          </div>
          <button type="button" className="btn-ghost -mr-2 -mt-1" onClick={onClose} aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">{children}</div>
        {footer && <div className="flex shrink-0 justify-end gap-2 border-t border-slate-100 px-5 py-3">{footer}</div>}
      </div>
    </div>,
    document.body,
  );
}
