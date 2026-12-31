import { useState, type DragEvent } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRightLeft, Linkedin, Mail, Phone, Search } from 'lucide-react';
import { toast } from 'sonner';
import { PageHeader, PageLoader, Spinner, lifecycleSelectClass } from '@/components/ui';
import { OwnerFilter } from '@/components/pickers';
import { useDebounce } from '@/hooks/useDebounce';
import { usePermissions } from '@/hooks/usePermissions';
import { cn, formatNumber, getErrorMessage, lifecycleHelp, lifecycleLabels, personName, stageGroups, timeAgo } from '@/lib/utils';
import type { BoardLead, LifecycleStage } from '@/types';
import { useGetBoardQuery, useMoveLeadMutation } from './leadsApi';
import { ScoreBadge } from './ScoreBadge';

const OPEN = 'Open leads';

/** Leads as cards in one column per stage. Drag a card, or use its dropdown, to change the stage. */
export default function LeadBoardPage() {
  const { canEdit } = usePermissions();
  const [group, setGroup] = useState(OPEN);
  const [ownerId, setOwnerId] = useState('');
  const [search, setSearch] = useState('');
  const view = { ownerId: ownerId || undefined, search: useDebounce(search).trim() || undefined };
  const { data, isLoading, isFetching, error } = useGetBoardQuery(view, { pollingInterval: 60_000 });
  const [move] = useMoveLeadMutation();
  const [dragging, setDragging] = useState<BoardLead | null>(null);
  const [over, setOver] = useState<LifecycleStage | null>(null);

  const moveTo = async (lead: BoardLead, to: LifecycleStage) => {
    if (lead.lifecycle === to) return;
    try {
      await move({ id: lead.id, to, view }).unwrap();
      toast.success(`${personName(lead)} → ${lifecycleLabels[to]}`);
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const shown = stageGroups.filter((g) => (group === OPEN ? g.title !== 'Closed' : g.title === group)).flatMap((g) => g.stages);
  const columns = shown.flatMap((s) => data?.find((c) => c.stage === s) ?? []);
  const countOf = (title: string) =>
    (data ?? []).filter((c) => stageGroups.some((g) => (title === OPEN ? g.title !== 'Closed' : g.title === title) && g.stages.includes(c.stage))).reduce((n, c) => n + c.count, 0);

  return (
    <div className="page-fill">
      <PageHeader title="Lead board" description="Best scores first. Drag a card to another stage to move it." />
      <div className="mb-4 flex flex-wrap items-center gap-2">
        <div className="flex flex-wrap rounded-lg bg-slate-100 p-0.5 text-sm">
          {[OPEN, ...stageGroups.map((g) => g.title)].map((t) => (
            <button key={t} onClick={() => setGroup(t)} aria-pressed={group === t} className={cn('rounded-md px-3 py-1.5', group === t ? 'bg-white font-medium shadow-sm' : 'text-slate-600')}>
              {t}
              {data && <span className={cn('ml-1.5 text-xs tabular-nums', group === t ? 'text-brand-700' : 'text-slate-500')}>{formatNumber(countOf(t))}</span>}
            </button>
          ))}
        </div>
        <div className="relative min-w-[200px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="Search name, email, company…" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <OwnerFilter value={ownerId} onChange={setOwnerId} />
        {isFetching && <Spinner className="text-slate-400" />}
      </div>

      {isLoading ? (
        <PageLoader />
      ) : error ? (
        <p className="card p-6 text-sm text-red-600">{getErrorMessage(error)}</p>
      ) : (
        // Stages without leads shrink to slim strips, so the ones with leads share the full width
        <div className="flex min-h-0 flex-1 gap-2 overflow-x-auto pb-1">
          {columns.map((col) => {
            const label = lifecycleLabels[col.stage];
            const drop = {
              onDragOver: (e: DragEvent) => {
                if (!dragging) return;
                e.preventDefault();
                setOver(col.stage);
              },
              onDragLeave: (e: DragEvent) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null);
              },
              onDrop: (e: DragEvent) => {
                e.preventDefault();
                if (dragging) void moveTo(dragging, col.stage);
                setDragging(null);
                setOver(null);
              },
            };
            const target = over === col.stage && dragging?.lifecycle !== col.stage;
            if (!col.count)
              return (
                <section
                  key={col.stage}
                  aria-label={label}
                  title={`${label}: no leads. ${lifecycleHelp[col.stage]}`}
                  {...drop}
                  className={cn(
                    'flex w-9 shrink-0 flex-col items-center gap-3 rounded-xl border border-dashed py-3 transition-colors',
                    target ? 'border-brand-500 bg-brand-100' : dragging ? 'border-brand-300 bg-brand-50' : 'border-slate-300 bg-slate-50',
                  )}
                >
                  <span className="text-xs font-medium text-slate-500">0</span>
                  <h2 className="whitespace-nowrap text-xs font-medium text-slate-600 [writing-mode:vertical-rl]">{label}</h2>
                </section>
              );
            return (
              <section
                key={col.stage}
                aria-label={label}
                {...drop}
                className={cn(
                  'flex min-w-[13rem] flex-1 flex-col overflow-hidden rounded-xl border bg-slate-100/70 transition-colors',
                  target ? 'border-brand-500 bg-brand-50' : 'border-slate-200',
                )}
              >
                <header className={cn('flex items-center justify-between gap-2 border-b px-3 py-2', lifecycleSelectClass[col.stage])} title={lifecycleHelp[col.stage]}>
                  <h2 className="truncate text-sm font-semibold">{label}</h2>
                  <span className="text-sm font-semibold tabular-nums">{formatNumber(col.count)}</span>
                </header>
                <ul className="grid min-h-0 flex-1 auto-rows-max grid-cols-[repeat(auto-fill,minmax(min(100%,13rem),1fr))] content-start gap-2 overflow-y-auto overscroll-contain p-2">
                  {col.leads.map((lead) => (
                    <Card
                      key={lead.id}
                      lead={lead}
                      editable={canEdit(lead.ownerId)}
                      faded={dragging?.id === lead.id}
                      onDrag={setDragging}
                      onMove={(to) => void moveTo(lead, to)}
                    />
                  ))}
                  {col.count > col.leads.length && (
                    <li className="col-span-full">
                      <Link to={`/contacts?lifecycle=${col.stage}`} className="block rounded-lg py-2 text-center text-xs font-medium text-brand-700 hover:underline">
                        See all {formatNumber(col.count)} in Contacts
                      </Link>
                    </li>
                  )}
                </ul>
              </section>
            );
          })}
          {columns.every((c) => !c.count) && (
            <p className="flex min-w-[14rem] flex-1 items-center justify-center rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
              {view.search || view.ownerId ? 'No leads match your search.' : 'No leads in these stages yet.'}
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function Card({ lead, editable, faded, onDrag, onMove }: { lead: BoardLead; editable: boolean; faded: boolean; onDrag: (l: BoardLead | null) => void; onMove: (to: LifecycleStage) => void }) {
  const name = personName(lead);
  return (
    <li
      draggable={editable}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', name);
        onDrag(lead);
      }}
      onDragEnd={() => onDrag(null)}
      className={cn('rounded-lg border border-slate-200 bg-white px-3 py-2.5 text-sm shadow-sm transition hover:border-slate-300 hover:shadow', editable && 'cursor-grab active:cursor-grabbing', faded && 'opacity-40')}
    >
      <div className="flex items-start justify-between gap-2">
        <Link to={`/contacts/${lead.id}`} draggable={false} className="min-w-0 truncate font-medium text-slate-900 hover:text-brand-700 hover:underline">
          {name}
        </Link>
        <ScoreBadge score={lead.score} />
      </div>
      <p className="truncate text-xs text-slate-500">{[lead.jobTitle, lead.company?.name].filter(Boolean).join(' at ') || lead.source || 'No company'}</p>
      <div className="-mx-1 mt-1.5 flex items-center gap-0.5 text-slate-500">
        {lead.linkedinUrl && /^https?:\/\//i.test(lead.linkedinUrl) && (
          <a href={lead.linkedinUrl} target="_blank" rel="noopener noreferrer" draggable={false} className="rounded p-1 text-[#0a66c2] hover:bg-sky-50" aria-label={`Open ${name}'s LinkedIn profile`}>
            <Linkedin className="h-3.5 w-3.5" />
          </a>
        )}
        {lead.email && (
          <a href={`mailto:${lead.email}`} draggable={false} className="rounded p-1 hover:bg-slate-100 hover:text-slate-700" aria-label={`Email ${name}`} title={lead.email}>
            <Mail className="h-3.5 w-3.5" />
          </a>
        )}
        {lead.phone && (
          <a href={`tel:${lead.phone.replace(/[^\d+]/g, '')}`} draggable={false} className="rounded p-1 hover:bg-slate-100 hover:text-slate-700" aria-label={`Call ${name}`} title={lead.phone}>
            <Phone className="h-3.5 w-3.5" />
          </a>
        )}
        <span className="ml-auto min-w-0 truncate pl-1 text-xs" title="Last contact">
          {lead.score.lastTouchAt ? timeAgo(lead.score.lastTouchAt) : 'No contact'}
        </span>
        {editable && (
          // The real dropdown lies invisibly over the icon, so it opens the normal list and works with the keyboard
          <span className="relative ml-1 rounded p-1 focus-within:ring-2 focus-within:ring-brand-500 hover:bg-slate-100 hover:text-slate-700">
            <ArrowRightLeft className="h-3.5 w-3.5" aria-hidden />
            <select
              className="absolute inset-0 w-full cursor-pointer opacity-0"
              value={lead.lifecycle}
              onChange={(e) => onMove(e.target.value as LifecycleStage)}
              aria-label={`Stage for ${name}`}
              title="Move to another stage"
            >
              {(Object.keys(lifecycleLabels) as LifecycleStage[]).map((s) => (
                <option key={s} value={s} className="text-slate-900">
                  {lifecycleLabels[s]}
                </option>
              ))}
            </select>
          </span>
        )}
      </div>
    </li>
  );
}
