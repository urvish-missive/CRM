import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { Check } from 'lucide-react';
import { toast } from 'sonner';
import { usePermissions } from '@/hooks/usePermissions';
import { useUpdateActivityMutation } from '@/features/activities/activitiesApi';
import { cn, formatDue, getErrorMessage, lifecycleLabels, personName, startOfToday, timeAgo } from '@/lib/utils';
import type { ScoredLead } from '@/types';
import { useGetAttentionQuery } from './leadsApi';
import { ScoreBadge } from './ScoreBadge';

/** Dashboard: what to do next. Follow-ups that are due, the hottest leads, and leads that went quiet. */
export function AttentionSection({ ownerId }: { ownerId?: string }) {
  const { canEditActivity } = usePermissions();
  const today = startOfToday().getTime();
  const endOfToday = useMemo(() => {
    const d = new Date(today);
    d.setDate(d.getDate() + 1);
    return d.toISOString();
  }, [today]);
  const { data } = useGetAttentionQuery({ ownerId, endOfToday }, { pollingInterval: 60_000 });
  const [update, { isLoading: saving }] = useUpdateActivityMutation();
  if (!data) return null;

  const done = async (id: string) => {
    try {
      await update({ id, completed: true }).unwrap();
      toast.success('Follow-up done');
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <section className="card mt-6 p-5">
      <h2 className="text-sm font-semibold text-slate-900">Needs attention</h2>
      <p className="mb-5 text-xs text-slate-500">Who to get in touch with next.</p>
      <div className="grid gap-8 lg:grid-cols-3">
        <div className="min-w-0">
          <Heading title="Follow-ups due" total={data.followUps.total} />
          {data.followUps.items.length ? (
            <ul className="divide-y divide-slate-100">
              {data.followUps.items.map((f) => (
                <li key={f.id} className="flex items-center gap-2 py-2 text-sm">
                  <div className="min-w-0 flex-1">
                    <Link to={`/contacts/${f.contact.id}`} className="block truncate font-medium text-slate-900 hover:text-brand-700 hover:underline">
                      {personName(f.contact)}
                    </Link>
                    <p className="truncate text-xs text-slate-500" title={f.subject}>
                      {f.subject}
                    </p>
                  </div>
                  <span className={cn('shrink-0 text-xs', new Date(f.dueAt).getTime() < today ? 'font-medium text-red-600' : 'text-slate-500')}>{formatDue(f.dueAt)}</span>
                  {canEditActivity(f) && (
                    <button className="btn-ghost btn-sm" disabled={saving} onClick={() => void done(f.id)} aria-label={`Mark "${f.subject}" done`} title="Mark done">
                      <Check className="h-4 w-4" />
                    </button>
                  )}
                </li>
              ))}
            </ul>
          ) : (
            <Empty>Nothing due today.</Empty>
          )}
        </div>
        <Leads title="Hot leads" total={data.hot.total} items={data.hot.items} empty="No hot leads yet. Scores rise when people open, click, reply or connect." />
        <Leads
          title={`Quiet for ${data.quietDays}+ days`}
          total={data.quiet.total}
          items={data.quiet.items}
          empty="Nobody you contacted has gone quiet."
          note={(l) => (l.score.lastTouchAt ? `Last contact ${timeAgo(l.score.lastTouchAt)}` : '')}
        />
      </div>
    </section>
  );
}

const Heading = ({ title, total }: { title: string; total: number }) => (
  <div className="mb-1 flex items-baseline justify-between border-b border-slate-100 pb-2">
    <h3 className="text-sm font-medium text-slate-600">{title}</h3>
    <span className="text-sm font-semibold text-slate-900">{total}</span>
  </div>
);
const Empty = ({ children }: { children: string }) => <p className="py-3 text-sm text-slate-500">{children}</p>;

function Leads({ title, total, items, empty, note }: { title: string; total: number; items: ScoredLead[]; empty: string; note?: (l: ScoredLead) => string }) {
  return (
    <div className="min-w-0">
      <Heading title={title} total={total} />
      {items.length ? (
        <ul className="divide-y divide-slate-100">
          {items.map((l) => (
            <li key={l.id} className="flex items-center gap-2 py-2 text-sm">
              <div className="min-w-0 flex-1">
                <Link to={`/contacts/${l.id}`} className="block truncate font-medium text-slate-900 hover:text-brand-700 hover:underline">
                  {personName(l)}
                </Link>
                <p className="truncate text-xs text-slate-500">{note?.(l) || [l.company?.name, lifecycleLabels[l.lifecycle]].filter(Boolean).join(' · ')}</p>
              </div>
              <ScoreBadge score={l.score} />
            </li>
          ))}
        </ul>
      ) : (
        <Empty>{empty}</Empty>
      )}
    </div>
  );
}
