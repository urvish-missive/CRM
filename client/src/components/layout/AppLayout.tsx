import { NavLink, Outlet, useLocation } from 'react-router-dom';
import { useEffect } from 'react';
import {
  Building2,
  LayoutDashboard,
  LineChart,
  Linkedin,
  LogOut,
  Mail,
  Menu,
  Server,
  Settings,
  UserCog,
  SquareKanban,
  Users,
  Zap,
} from 'lucide-react';
import { useAppDispatch, useAppSelector } from '@/app/hooks';
import { loggedOut, selectCurrentUser, selectWorkspace } from '@/features/auth/authSlice';
import { useGetLinkedInSummaryQuery } from '@/features/linkedin/linkedinApi';
import { selectSidebarOpen, sidebarClosed, sidebarToggled } from '@/features/ui/uiSlice';
import { useMeQuery } from '@/features/auth/authApi';
import { cn, roleLabels } from '@/lib/utils';

const nav = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/contacts', label: 'Contacts', icon: Users },
  { to: '/board', label: 'Lead board', icon: SquareKanban },
  { to: '/companies', label: 'Companies', icon: Building2 },
  { to: '/email', label: 'Email campaigns', icon: Mail, end: true },
  { to: '/email/setup', label: 'Email setup', icon: Server },
  { to: '/linkedin', label: 'LinkedIn', icon: Linkedin, badge: 'linkedin' as const },
  { to: '/automations', label: 'Automations', icon: Zap },
  { to: '/team', label: 'Team', icon: UserCog },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function AppLayout() {
  const dispatch = useAppDispatch();
  const user = useAppSelector(selectCurrentUser);
  const open = useAppSelector(selectSidebarOpen);
  const location = useLocation();
  const workspace = useAppSelector(selectWorkspace);
  useMeQuery(); // validates the stored session on load
  const { data: linkedin } = useGetLinkedInSummaryQuery(undefined, { pollingInterval: 120_000 });

  useEffect(() => {
    dispatch(sidebarClosed());
  }, [location.pathname, dispatch]);

  return (
    <div className="min-h-screen lg:pl-60">
      {open && (
        <div className="fixed inset-0 z-30 bg-slate-900/30 lg:hidden" onClick={() => dispatch(sidebarClosed())} />
      )}
      <aside
        className={cn(
          'fixed inset-y-0 left-0 z-40 flex w-60 flex-col border-r border-slate-200 bg-white transition-transform lg:translate-x-0',
          open ? 'translate-x-0' : '-translate-x-full',
        )}
      >
        <div className="flex h-16 items-center gap-2 border-b border-slate-100 px-5">
          <div className="rounded-lg bg-gradient-to-br from-red-600 to-orange-500 p-1.5 text-white">
            <LineChart className="h-4 w-4" />
          </div>
          <span className="truncate font-semibold tracking-tight" title={workspace?.name}>
            {workspace?.name ?? 'Sales CRM'}
          </span>
        </div>
        <nav className="flex-1 space-y-0.5 overflow-y-auto p-3">
          {nav.map(({ to, label, icon: Icon, end, badge }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cn(
                  'relative flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition',
                  isActive
                    ? 'bg-gradient-to-r from-red-50 to-orange-50 text-brand-700 ring-1 ring-inset ring-brand-100'
                    : 'text-slate-600 hover:bg-brand-50/60 hover:text-brand-700',
                )
              }
            >
              {({ isActive }) => (
                <>
                  {isActive && <span className="absolute inset-y-1.5 left-0 w-1 rounded-r-full bg-gradient-to-b from-red-500 to-orange-500" />}
                  <Icon className={cn('h-4 w-4', isActive && 'text-brand-600')} />
                  {label}
                  {badge === 'linkedin' && (linkedin?.ready ?? 0) > 0 && (
                    <span
                      className={cn(
                        'ml-auto rounded-full px-1.5 text-xs font-semibold',
                        isActive ? 'bg-brand-100 text-brand-700' : 'bg-sky-100 text-sky-700',
                      )}
                      title="LinkedIn messages ready for you to send"
                    >
                      {linkedin!.ready}
                    </span>
                  )}
                </>
              )}
            </NavLink>
          ))}
        </nav>
        <div className="border-t border-slate-100 p-3">
          <div className="flex items-center gap-3 rounded-lg px-2 py-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-brand-100 text-sm font-semibold text-brand-800">
              {user?.name?.charAt(0).toUpperCase() ?? '?'}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{user?.name}</p>
              <p className="truncate text-xs text-slate-500">{user ? roleLabels[user.role] : ''}</p>
            </div>
            <button className="btn-ghost" onClick={() => dispatch(loggedOut())} aria-label="Sign out" title="Sign out">
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      <header className="sticky top-0 z-20 flex h-14 items-center border-b border-slate-200 bg-white/90 px-4 backdrop-blur lg:hidden">
        <button className="btn-ghost" onClick={() => dispatch(sidebarToggled())} aria-label="Open menu">
          <Menu className="h-5 w-5" />
        </button>
        <span className="ml-2 truncate font-semibold">{workspace?.name ?? 'Sales CRM'}</span>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        <Outlet />
      </main>
    </div>
  );
}
