import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, BellRing, CheckCheck, X } from 'lucide-react';
import { toast } from 'sonner';
import { api } from '@/app/api';
import { useAppDispatch } from '@/app/hooks';
import { cn, timeAgo } from '@/lib/utils';
import type { AppNotification } from '@/types';
import { useGetNotificationsQuery, useMarkNotificationsReadMutation } from './notificationsApi';

const canAlert = typeof window !== 'undefined' && 'Notification' in window;

/** The bell with the number of unread notifications. */
export function NotificationBell({ onClick, open, className }: { onClick: () => void; open: boolean; className?: string }) {
  const { data } = useGetNotificationsQuery();
  const unread = data?.unread ?? 0;
  return (
    <button
      type="button"
      data-notification-bell
      onClick={onClick}
      aria-expanded={open}
      aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
      title="Notifications"
      className={cn('btn-ghost relative', open && 'bg-brand-50 text-brand-700', className)}
    >
      <Bell className="h-5 w-5" />
      {unread > 0 && (
        <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-red-600 px-1 text-[10px] font-semibold leading-none text-white">
          {unread > 99 ? '99+' : unread}
        </span>
      )}
    </button>
  );
}

/** Watches for new notifications on every page, tells the user, and shows the list when `open`. Render once. */
export function NotificationCenter({ open, onClose }: { open: boolean; onClose: () => void }) {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { data } = useGetNotificationsQuery(undefined, { pollingInterval: 30_000 });
  const [markRead] = useMarkNotificationsReadMutation();
  const [permission, setPermission] = useState(canAlert ? Notification.permission : 'denied');
  const seen = useRef<Set<string> | null>(null);
  const panel = useRef<HTMLDivElement>(null);

  const show = (n: AppNotification) => {
    onClose();
    if (!n.readAt) void markRead({ id: n.id });
    if (n.contactId) navigate(`/contacts/${n.contactId}`);
  };
  const showRef = useRef(show);
  showRef.current = show;

  useEffect(() => {
    if (!data) return;
    const known = seen.current;
    seen.current = new Set(data.items.map((n) => n.id));
    if (!known) return; // first load: the bell shows what was there already
    const fresh = data.items.filter((n) => !known.has(n.id) && !n.readAt);
    if (!fresh.length) return;
    // The reply is a new note and may have changed the stage and campaigns.
    dispatch(api.util.invalidateTags(['Activity', 'Contact', 'Campaign', 'Dashboard']));
    for (const n of fresh.slice(0, 3)) {
      toast.info(n.title, { description: n.body ?? undefined, duration: 10_000, action: { label: 'Open', onClick: () => showRef.current(n) } });
      if (canAlert && Notification.permission === 'granted' && document.hidden) {
        // Same tag in every open tab, so it appears once.
        const alert = new Notification(n.title, { body: n.body ?? '', tag: n.id });
        alert.onclick = () => {
          window.focus();
          showRef.current(n);
        };
      }
    }
    if (fresh.length > 3) toast.info(`${fresh.length - 3} more new notifications`);
  }, [data, dispatch]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    const onDown = (e: MouseEvent) => {
      const t = e.target as Element;
      if (!panel.current?.contains(t) && !t.closest('[data-notification-bell]')) onClose();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('mousedown', onDown);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('mousedown', onDown);
    };
  }, [open, onClose]);

  if (!open) return null;
  const items = data?.items ?? [];
  return (
    <div
      ref={panel}
      role="dialog"
      aria-label="Notifications"
      className="fixed inset-x-3 top-16 z-50 flex max-h-[70vh] flex-col overflow-hidden rounded-xl border border-slate-200 bg-white shadow-xl sm:left-auto sm:w-96 lg:left-[15.5rem] lg:right-auto lg:top-3"
    >
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 px-4 py-3">
        <h2 className="text-sm font-semibold text-slate-900">Notifications</h2>
        <div className="flex items-center gap-1">
          {!!data?.unread && (
            <button className="btn-ghost btn-sm" onClick={() => void markRead({})}>
              <CheckCheck className="h-4 w-4" /> Mark all read
            </button>
          )}
          <button className="btn-ghost btn-sm" onClick={onClose} aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
      {items.length ? (
        <ul className="min-h-0 flex-1 divide-y divide-slate-100 overflow-y-auto">
          {items.map((n) => (
            <li key={n.id}>
              <button type="button" onClick={() => show(n)} className={cn('flex w-full gap-3 px-4 py-3 text-left hover:bg-slate-50', !n.readAt && 'bg-brand-50/50')}>
                <span className={cn('mt-1.5 h-2 w-2 shrink-0 rounded-full', n.readAt ? 'bg-transparent' : 'bg-brand-600')} aria-hidden />
                <span className="min-w-0 flex-1">
                  <span className={cn('block text-sm text-slate-900', !n.readAt && 'font-semibold')}>{n.title}</span>
                  {n.body && <span className="mt-0.5 line-clamp-2 text-xs text-slate-600">{n.body}</span>}
                  <span className="mt-1 block text-xs text-slate-500">
                    {timeAgo(n.createdAt)}
                    {!n.readAt && ' · unread'}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="px-4 py-8 text-center text-sm text-slate-500">Nothing yet. You are told here when a contact replies to an email.</p>
      )}
      {canAlert && permission === 'default' && (
        <button
          className="flex items-center gap-2 border-t border-slate-100 px-4 py-3 text-left text-xs font-medium text-brand-700 hover:bg-brand-50"
          onClick={async () => setPermission(await Notification.requestPermission())}
        >
          <BellRing className="h-4 w-4 shrink-0" /> Also show alerts on my desktop when the CRM is in another tab
        </button>
      )}
    </div>
  );
}
