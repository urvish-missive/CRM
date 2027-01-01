import { useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { CircleHelp } from 'lucide-react';

const GAP = 8;

/**
 * A small help icon that shows its content on hover, keyboard focus or tap.
 * Drawn on top of the page, so a scrolling dialog doesn't cut it off, and it stays open
 * while the pointer is on it, so links inside can be clicked.
 */
export function HelpTip({ label, children }: { label: string; children: ReactNode }) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const tip = useRef<HTMLDivElement>(null);
  const timer = useRef<number>();

  const show = () => {
    window.clearTimeout(timer.current);
    setOpen(true);
  };
  // A short delay gives the pointer time to move from the icon to the text.
  const hide = () => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setOpen(false), 150);
  };
  useEffect(() => () => window.clearTimeout(timer.current), []);

  // Above the icon when there is room, otherwise below; always inside the window.
  useLayoutEffect(() => {
    if (!open || !button.current || !tip.current) return;
    const b = button.current.getBoundingClientRect();
    const { offsetWidth: w, offsetHeight: h } = tip.current;
    const clamp = (v: number, max: number) => Math.max(GAP, Math.min(v, max - GAP));
    const top = b.top - h - GAP >= GAP ? b.top - h - GAP : b.bottom + GAP;
    setPos({ top: clamp(top, window.innerHeight - h), left: clamp(b.left + b.width / 2 - w / 2, window.innerWidth - w) });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    // Escape closes only the tip, not the dialog behind it.
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close();
    };
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!button.current?.contains(t) && !tip.current?.contains(t)) close();
    };
    const onScroll = (e: Event) => {
      if (!tip.current?.contains(e.target as Node)) close();
    };
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('mousedown', onDown, true);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', close);
    return () => {
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('mousedown', onDown, true);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', close);
    };
  }, [open]);

  return (
    <>
      <button
        ref={button}
        type="button"
        aria-label={label}
        aria-describedby={open ? id : undefined}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={show}
        onBlur={hide}
        onClick={show}
        className="rounded-full text-slate-400 hover:text-brand-600 focus:outline-none focus-visible:text-brand-600 focus-visible:ring-2 focus-visible:ring-brand-500/40"
      >
        <CircleHelp className="h-4 w-4" />
      </button>
      {open &&
        createPortal(
          <div
            ref={tip}
            id={id}
            role="tooltip"
            onMouseEnter={show}
            onMouseLeave={hide}
            onFocus={show}
            onBlur={hide}
            style={{ top: pos?.top ?? 0, left: pos?.left ?? 0 }}
            className="fixed z-[60] max-h-[calc(100vh-1rem)] w-80 max-w-[calc(100vw-1rem)] overflow-y-auto rounded-lg bg-white p-4 text-left text-xs leading-relaxed text-slate-600 shadow-xl ring-1 ring-slate-200"
          >
            {children}
          </div>,
          document.body,
        )}
    </>
  );
}
