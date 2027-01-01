import type { ReactNode } from 'react';
import { ChevronLeft, ChevronRight, Loader2, type LucideIcon } from 'lucide-react';
import { PAGE_SIZES } from '@/hooks/usePageSize';
import { cn, formatNumber, lifecycleHelp, lifecycleLabels } from '@/lib/utils';
import type { LifecycleStage, PageMeta } from '@/types';

export { HelpTip } from './HelpTip';
export { Modal } from './Modal';
export { PasswordInput } from './PasswordInput';

export function Spinner({ className }: { className?: string }) {
  return <Loader2 className={cn('h-4 w-4 animate-spin', className)} />;
}

export function PageLoader() {
  return (
    <div className="flex h-64 items-center justify-center text-slate-400">
      <Spinner className="h-6 w-6" />
    </div>
  );
}

export function PageHeader({ title, description, actions }: { title: string; description?: string; actions?: ReactNode }) {
  return (
    <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">{title}</h1>
        {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}: {
  icon: LucideIcon;
  title: string;
  description?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
      <div className="mb-3 rounded-full bg-brand-50 p-3 text-brand-700">
        <Icon className="h-6 w-6" />
      </div>
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      {description && <p className="mt-1 max-w-sm text-sm text-slate-500">{description}</p>}
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Field({
  label,
  error,
  hint,
  help,
  children,
  htmlFor,
}: {
  label: string;
  error?: string;
  hint?: string;
  /** Shown next to the label, usually a HelpTip. */
  help?: ReactNode;
  children: ReactNode;
  htmlFor?: string;
}) {
  return (
    <div>
      {help ? (
        <div className="mb-1 flex items-center gap-1.5">
          <label className="label !mb-0" htmlFor={htmlFor}>
            {label}
          </label>
          {help}
        </div>
      ) : (
        <label className="label" htmlFor={htmlFor}>
          {label}
        </label>
      )}
      {children}
      {error ? (
        <p className="mt-1 text-xs text-red-600">{error}</p>
      ) : hint ? (
        <p className="mt-1 text-xs text-slate-500">{hint}</p>
      ) : null}
    </div>
  );
}

const tones = {
  gray: 'bg-slate-100 text-slate-700 ring-slate-200',
  green: 'bg-emerald-50 text-emerald-700 ring-emerald-200',
  blue: 'bg-sky-50 text-sky-700 ring-sky-200',
  amber: 'bg-amber-50 text-amber-700 ring-amber-200',
  red: 'bg-red-50 text-red-700 ring-red-200',
  violet: 'bg-violet-50 text-violet-700 ring-violet-200',
  teal: 'bg-brand-50 text-brand-700 ring-brand-200',
};
export type Tone = keyof typeof tones;

export function Badge({ tone = 'gray', children, className }: { tone?: Tone; children: ReactNode; className?: string }) {
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset',
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function Avatar({ name, className }: { name: string; className?: string }) {
  return (
    <span
      title={name}
      className={cn(
        'inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-100 text-[10px] font-semibold text-brand-800',
        className,
      )}
    >
      {name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((p) => p[0]!.toUpperCase())
        .join('')}
    </span>
  );
}

/** Owner name with avatar, or a muted dash when nobody owns the record. */
export function OwnerCell({ owner }: { owner: { name: string } | null | undefined }) {
  if (!owner) return <span className="text-slate-400">Unassigned</span>;
  return (
    <span className="inline-flex items-center gap-2">
      <Avatar name={owner.name} />
      <span className="truncate">{owner.name}</span>
    </span>
  );
}

/** Stage colours, used by both the badges and the stage dropdown in tables. */
export const lifecycleSelectClass: Record<LifecycleStage, string> = {
  NEW_LEAD: 'border-sky-300 bg-sky-50 text-sky-800',
  NOT_CONTACTED: 'border-slate-300 bg-slate-50 text-slate-800',
  CONTACTED: 'border-blue-300 bg-blue-50 text-blue-800',
  FOLLOW_UP_PENDING: 'border-amber-300 bg-amber-50 text-amber-800',
  RESPONDED: 'border-teal-300 bg-teal-50 text-teal-800',
  INTERESTED: 'border-cyan-300 bg-cyan-50 text-cyan-800',
  MEETING_SCHEDULED: 'border-violet-300 bg-violet-50 text-violet-800',
  PROPOSAL_SENT: 'border-purple-300 bg-purple-50 text-purple-800',
  NEGOTIATION: 'border-orange-300 bg-orange-50 text-orange-800',
  CONVERTED_WON: 'border-emerald-300 bg-emerald-50 text-emerald-800',
  NOT_INTERESTED: 'border-rose-300 bg-rose-50 text-rose-800',
  NO_RESPONSE: 'border-stone-300 bg-stone-50 text-stone-800',
  ON_HOLD: 'border-yellow-300 bg-yellow-50 text-yellow-800',
  LOST_NOT_CONVERTED: 'border-red-300 bg-red-50 text-red-800',
  DISQUALIFIED: 'border-zinc-300 bg-zinc-50 text-zinc-800',
};

export function LifecycleBadge({ stage }: { stage: LifecycleStage }) {
  return (
    <span
      title={lifecycleHelp[stage]}
      className={cn('inline-flex items-center whitespace-nowrap rounded-full border px-2 py-0.5 text-xs font-medium', lifecycleSelectClass[stage])}
    >
      {lifecycleLabels[stage] ?? stage}
    </span>
  );
}

/** Stage name coloured by whether it is open, won or lost. */
export function StageBadge({ stage }: { stage: { name: string; kind: string } }) {
  const tone: Tone = stage.kind === 'WON' ? 'green' : stage.kind === 'LOST' ? 'red' : 'teal';
  return <Badge tone={tone}>{stage.name}</Badge>;
}

export function StatCard({
  label,
  value,
  sub,
  icon: Icon,
}: {
  label: string;
  value: ReactNode;
  sub?: ReactNode;
  icon?: LucideIcon;
}) {
  return (
    <div className="card p-5">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-slate-500">{label}</p>
        {Icon && <Icon className="h-4 w-4 text-slate-400" />}
      </div>
      <p className="mt-2 text-2xl font-semibold tracking-tight text-slate-900">{value}</p>
      {sub && <p className="mt-1 text-xs text-slate-500">{sub}</p>}
    </div>
  );
}

export function Pagination({
  meta,
  onPage,
  pageSize,
  onPageSize,
}: {
  meta: PageMeta;
  onPage: (page: number) => void;
  /** With onPageSize: shows the "Rows per page" dropdown. */
  pageSize?: number;
  onPageSize?: (size: number) => void;
}) {
  if (meta.total === 0) return null;
  const from = (meta.page - 1) * meta.pageSize + 1;
  const to = Math.min(meta.page * meta.pageSize, meta.total);
  return (
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-slate-100 px-4 py-3 text-sm text-slate-500">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <span>
          {formatNumber(from)}–{formatNumber(to)} of {formatNumber(meta.total)}
        </span>
        {onPageSize && (
          <label className="flex items-center gap-2">
            Rows per page
            <select className="input !w-auto !py-1" value={pageSize} onChange={(e) => onPageSize(Number(e.target.value))}>
              {PAGE_SIZES.map((n) => (
                <option key={n} value={n}>
                  {n}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>
      <div className="flex items-center gap-1">
        <button className="btn-ghost" disabled={meta.page <= 1} onClick={() => onPage(meta.page - 1)} aria-label="Previous page">
          <ChevronLeft className="h-4 w-4" />
        </button>
        <span className="px-2">
          {meta.page} / {meta.totalPages}
        </span>
        <button
          className="btn-ghost"
          disabled={meta.page >= meta.totalPages}
          onClick={() => onPage(meta.page + 1)}
          aria-label="Next page"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

/** A labelled value in a details sidebar. */
export function Detail({ label, icon: Icon, children }: { label: string; icon?: LucideIcon; children: ReactNode }) {
  return (
    <div>
      <p className="mb-0.5 flex items-center gap-1 text-xs font-medium uppercase tracking-wide text-slate-400">
        {Icon && <Icon className="h-3 w-3" />} {label}
      </p>
      <div className="text-slate-800">{children}</div>
    </div>
  );
}
