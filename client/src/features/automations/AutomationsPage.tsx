import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowRight, Pencil, Plus, Trash2, Zap } from 'lucide-react';
import { toast } from 'sonner';
import { Badge, PageHeader, PageLoader, Pagination, type Tone } from '@/components/ui';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { usePermissions } from '@/hooks/usePermissions';
import { usePageSize } from '@/hooks/usePageSize';
import { useGetTeamQuery } from '@/features/team/teamApi';
import { useGetCampaignsQuery } from '@/features/email/emailApi';
import { cn, formatNumber, getErrorMessage, lifecycleLabels, personName, timeAgo } from '@/lib/utils';
import type { Automation, AutomationInput, AutomationRun } from '@/types';
import { useDeleteAutomationMutation, useGetAutomationRunsQuery, useGetAutomationsQuery, useUpdateAutomationMutation } from './automationsApi';
import { AutomationFormModal } from './AutomationFormModal';
import { describeAction, newAction, recipes, triggers } from './rules';

const blank: AutomationInput = { name: '', enabled: true, trigger: 'FORM_SUBMITTED', conditions: { stages: [], source: '', days: 14 }, actions: [newAction('FOLLOW_UP')] };
const runTone: Record<AutomationRun['status'], [string, Tone]> = {
  PENDING: ['Waiting', 'blue'],
  RUNNING: ['Working', 'blue'],
  DONE: ['Done', 'green'],
  SKIPPED: ['Nothing to do', 'gray'],
  FAILED: ['Problem', 'red'],
};

export default function AutomationsPage() {
  const { editAll, isAdmin } = usePermissions();
  const { data: rules, isLoading, error } = useGetAutomationsQuery(undefined, { pollingInterval: 30_000 });
  const { data: campaigns = [] } = useGetCampaignsQuery();
  const { data: team = [] } = useGetTeamQuery();
  const [update] = useUpdateAutomationMutation();
  const [remove] = useDeleteAutomationMutation();
  const [form, setForm] = useState<{ id?: string; rule: AutomationInput } | null>(null);

  if (isLoading) return <PageLoader />;
  if (error || !rules) return <p className="card p-6 text-sm text-red-600">{getErrorMessage(error)}</p>;

  const names = {
    campaign: (id: string) => campaigns.find((c) => c.id === id)?.name ?? 'deleted campaign',
    user: (id: string) => team.find((m) => m.id === id)?.name ?? 'former teammate',
  };
  const toggle = async (r: Automation) => {
    try {
      await update({ id: r.id, body: { enabled: !r.enabled } }).unwrap();
      toast.success(r.enabled ? `"${r.name}" is off` : `"${r.name}" is on`);
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };
  const del = async (r: Automation) => {
    if (!(await confirmDialog({ title: `Delete "${r.name}"?`, message: 'Its history is deleted too. What it already did to your leads stays.' }))) return;
    try {
      await remove(r.id).unwrap();
      toast.success('Rule deleted');
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };
  const suggestions = recipes.filter((s) => !rules.some((r) => r.name === s.rule.name));

  return (
    <div>
      <PageHeader
        title="Automations"
        description={`Rules that do the routine work: when something happens to a lead, the CRM acts within about a minute. ${isAdmin ? "Your rules act on every lead, a manager's only on their own." : 'Your rules act only on the leads you own.'}`}
        actions={
          editAll && (
            <button className="btn-primary" onClick={() => setForm({ rule: blank })}>
              <Plus className="h-4 w-4" /> New rule
            </button>
          )
        }
      />

      {rules.length > 0 && (
        <ul className="space-y-3">
          {rules.map((r) => (
            <li key={r.id} className={cn('card flex flex-wrap items-start gap-4 p-4', !r.enabled && 'bg-slate-50')}>
              <button
                role="switch"
                aria-checked={r.enabled}
                aria-label={`${r.name} on or off`}
                disabled={!editAll}
                onClick={() => void toggle(r)}
                className={cn('mt-0.5 h-5 w-9 shrink-0 rounded-full p-0.5 transition disabled:opacity-60', r.enabled ? 'bg-brand-600' : 'bg-slate-300')}
              >
                <span className={cn('block h-4 w-4 rounded-full bg-white shadow transition-transform', r.enabled && 'translate-x-4')} />
              </button>
              <div className="min-w-0 flex-1 basis-64">
                <h2 className={cn('font-medium', r.enabled ? 'text-slate-900' : 'text-slate-500')}>{r.name}</h2>
                <p className="mt-1 text-sm text-slate-600">
                  <span className="font-medium">When:</span> {triggers[r.trigger].label}
                  {r.trigger === 'NO_ACTIVITY' && ` (${r.conditions.days} days)`}
                  {r.conditions.stages.length > 0 && ` · ${r.conditions.stages.map((s) => lifecycleLabels[s]).join(', ')}`}
                  {r.conditions.source && ` · source contains "${r.conditions.source}"`}
                </p>
                {isAdmin && r.createdBy && team.some((m) => m.id === r.createdBy!.id && m.role !== 'ADMIN') && (
                  <p className="mt-1 text-sm text-slate-600">
                    <span className="font-medium">For:</span> leads owned by {r.createdBy.name}
                  </p>
                )}
                <ul className="mt-1 space-y-0.5 text-sm text-slate-600">
                  {r.actions.map((a, i) => (
                    <li key={i} className="flex items-start gap-1.5">
                      <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-brand-500" /> {describeAction(a, names)}
                    </li>
                  ))}
                </ul>
              </div>
              <div className="text-xs text-slate-500 sm:text-right">
                <p>
                  <span className="font-semibold text-slate-900">{formatNumber(r.stats.done)}</span> done
                  {r.stats.waiting > 0 && ` · ${r.stats.waiting} waiting`}
                  {r.stats.failed > 0 && <span className="font-medium text-red-600"> · {r.stats.failed} with a problem</span>}
                </p>
                <p>{r.stats.lastRunAt ? `Last ran ${timeAgo(r.stats.lastRunAt)}` : 'Has not run yet'}</p>
              </div>
              {editAll && (
                <div className="flex gap-1">
                  <button className="btn-ghost btn-sm" onClick={() => setForm({ id: r.id, rule: { name: r.name, enabled: r.enabled, trigger: r.trigger, conditions: r.conditions, actions: r.actions } })} aria-label={`Edit ${r.name}`} title="Edit">
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button className="btn-ghost btn-sm text-red-600 hover:bg-red-50" onClick={() => void del(r)} aria-label={`Delete ${r.name}`} title="Delete">
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {editAll && suggestions.length > 0 && (
        <section className={cn(rules.length > 0 && 'mt-8')}>
          <h2 className="text-sm font-semibold text-slate-900">Ready-made rules</h2>
          <p className="mb-3 text-xs text-slate-500">Open one, change what you like and turn it on.</p>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
            {suggestions.map((s) => (
              <button key={s.rule.name} onClick={() => setForm({ rule: s.rule })} className="card flex items-start gap-3 p-4 text-left transition hover:border-brand-300 hover:shadow">
                <Zap className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
                <span>
                  <span className="block text-sm font-medium text-slate-900">{s.rule.name}</span>
                  <span className="mt-0.5 block text-xs text-slate-500">{s.about}</span>
                </span>
              </button>
            ))}
          </div>
        </section>
      )}
      {!editAll && !rules.length && <p className="card p-6 text-sm text-slate-500">Your admin sets up the rules. What they did with your leads is listed here.</p>}

      <History />
      {form && <AutomationFormModal id={form.id} initial={form.rule} onClose={() => setForm(null)} />}
    </div>
  );
}

function History() {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = usePageSize();
  const { data } = useGetAutomationRunsQuery({ page, pageSize }, { pollingInterval: 30_000 });
  if (!data?.meta.total) return null;
  return (
    <section className="card mt-8 overflow-hidden">
      <div className="border-b border-slate-100 px-5 py-4">
        <h2 className="text-sm font-semibold text-slate-900">What the rules did</h2>
      </div>
      <div className="table-scroll-box">
        <table className="table-base">
          <thead>
            <tr>
              <th>Lead</th>
              <th>Rule</th>
              <th>Result</th>
              <th>What happened</th>
              <th>When</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {data.data.map((r) => (
              <tr key={r.id}>
                <td>
                  <Link to={`/contacts/${r.contact.id}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">
                    {personName(r.contact)}
                  </Link>
                </td>
                <td>{r.automation.name}</td>
                <td>
                  <Badge tone={runTone[r.status][1]}>{runTone[r.status][0]}</Badge>
                </td>
                <td className="!whitespace-normal">{r.result ?? '—'}</td>
                <td className="text-slate-500">{timeAgo(r.createdAt)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pagination
        meta={data.meta}
        onPage={setPage}
        pageSize={pageSize}
        onPageSize={(size) => {
          setPageSize(size);
          setPage(1);
        }}
      />
    </section>
  );
}
