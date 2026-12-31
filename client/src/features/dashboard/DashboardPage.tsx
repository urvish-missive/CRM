import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { AlertTriangle, Linkedin, Mail, MessageSquareReply, Plus, Send, Table2, Upload, Users } from 'lucide-react';
import { Avatar, PageHeader, PageLoader, StatCard, lifecycleSelectClass } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { cn, formatNumber, formatPercent, getErrorMessage, lifecycleHelp, lifecycleLabels, stageGroups, toDateInputValue } from '@/lib/utils';
import type { LifecycleStage, Period } from '@/types';
import { AttentionSection } from '@/features/leads/AttentionSection';
import { useGetDashboardQuery } from './dashboardApi';

// Categorical slots 1 and 2 of the validated default palette (see the dataviz palette reference).
const EMAIL = '#257de0';
const LINKEDIN = '#f47230';
const BAR = '#257de0';
const GRID = '#e2e8f0';
const AXIS = '#64748b';

const periodLabels: Record<Period, string> = { week: 'Week', month: 'Month', quarter: 'Quarter', year: 'Year', custom: 'Custom' };

/** First and last day of a custom period (yyyy-mm-dd, both included). */
interface DateRange {
  from: string;
  to: string;
}
const EARLIEST = '2000-01-01';
/** False while a date is still being typed (year 0002...) or the dates are the wrong way round. */
const isValidRange = ({ from, to }: DateRange) => from >= EARLIEST && to <= '9999-12-31' && from <= to;
const rangeLabel = ({ from, to }: DateRange) =>
  new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).formatRange(new Date(`${from}T00:00`), new Date(`${to}T00:00`));
const thisMonthSoFar = (): DateRange => {
  const now = new Date();
  return { from: toDateInputValue(new Date(now.getFullYear(), now.getMonth(), 1).toISOString()), to: toDateInputValue(now.toISOString()) };
};

const weekLabel = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
const ratio = (part: number, whole: number) => (whole ? part / whole : null);

export default function DashboardPage() {
  const { user } = usePermissions();
  const [period, setPeriod] = useState<Period>('month');
  // What the date boxes show, and the last complete range, which is the one on screen.
  const [dates, setDates] = useState(thisMonthSoFar);
  const [range, setRange] = useState(dates);
  const [asTable, setAsTable] = useState(false);
  const { data, isLoading, isFetching, error } = useGetDashboardQuery(
    period === 'custom' ? { period, ...range } : { period },
    { pollingInterval: 60_000 },
  );

  const changeDates = (change: Partial<DateRange>) => {
    const next = { ...dates, ...change };
    setDates(next);
    if (isValidRange(next)) setRange(next);
  };

  if (isLoading) return <PageLoader />;
  if (error || !data) return <p className="card p-6 text-sm text-red-600">{getErrorMessage(error)}</p>;

  const { clients, email, linkedin } = data;
  const when = period === 'custom' ? rangeLabel(range) : `this ${period}`;
  const weeks = data.weeks.map((w) => ({ ...w, label: weekLabel(w.week) }));
  const stageCount = (stage: LifecycleStage) => clients.byLifecycle.find((r) => r.stage === stage)?.count ?? 0;
  const groups = stageGroups.map((g) => {
    const stages = g.stages.map((stage) => ({ stage, count: stageCount(stage) }));
    return { title: g.title, stages, total: stages.reduce((sum, x) => sum + x.count, 0) };
  });
  const stageTotal = groups.reduce((sum, g) => sum + g.total, 0);
  const maxSource = Math.max(1, ...clients.bySource.map((s) => s.count));
  const liTotal = linkedin.notContacted + linkedin.requested + linkedin.connected;

  return (
    <div>
      <PageHeader
        title={`Hi ${user?.name.split(' ')[0] ?? 'there'}`}
        description="Your clients and outreach across email and LinkedIn."
        actions={
          <>
            <Link to="/contacts?import=1" className="btn-secondary">
              <Upload className="h-4 w-4" /> Import
            </Link>
            <Link to="/email" className="btn-primary">
              <Plus className="h-4 w-4" /> New campaign
            </Link>
          </>
        }
      />

      <div className="mb-5 flex flex-wrap items-center gap-2">
        <div className="inline-flex rounded-lg bg-slate-100 p-0.5 text-sm">
          {(Object.keys(periodLabels) as Period[]).map((p) => (
            <button
              key={p}
              onClick={() => setPeriod(p)}
              aria-pressed={period === p}
              className={cn('rounded-md px-3 py-1.5', period === p ? 'bg-white font-medium shadow-sm' : 'text-slate-500')}
            >
              {periodLabels[p]}
            </button>
          ))}
        </div>
        {period === 'custom' && (
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-500">
            <input type="date" className="input w-auto" aria-label="From" min={EARLIEST} max={dates.to || undefined} value={dates.from} onChange={(e) => changeDates({ from: e.target.value })} />
            to
            <input type="date" className="input w-auto" aria-label="To" min={dates.from || EARLIEST} value={dates.to} onChange={(e) => changeDates({ to: e.target.value })} />
            {dates.from >= EARLIEST && dates.to >= EARLIEST && dates.from > dates.to && <span className="text-xs text-red-600">The start date is after the end date</span>}
          </div>
        )}
        {isFetching && <span className="text-xs text-slate-400">Updating…</span>}
      </div>

      <div className={cn('grid gap-4 sm:grid-cols-2 xl:grid-cols-4', isFetching && 'opacity-70')}>
        <StatCard
          label="Clients"
          value={formatNumber(clients.total)}
          sub={`${formatNumber(clients.new)} added ${when}${clients.doNotContact ? ` · ${clients.doNotContact} do not contact` : ''}`}
          icon={Users}
        />
        <StatCard
          label={`Emails sent · ${when}`}
          value={formatNumber(email.sent)}
          sub={`${formatPercent(ratio(email.opened, email.sent))} opened · ${formatPercent(ratio(email.clicked, email.sent))} clicked`}
          icon={Mail}
        />
        <StatCard
          label={`LinkedIn sent · ${when}`}
          value={formatNumber(linkedin.connectSent + linkedin.messagesSent)}
          sub={`${linkedin.connectSent} requests · ${linkedin.messagesSent} messages · ${linkedin.ready} ready to send`}
          icon={Linkedin}
        />
        <StatCard
          label={`Replies · ${when}`}
          value={formatNumber(email.replied)}
          sub={email.unsubscribed ? `${email.unsubscribed} unsubscribed` : 'From email campaigns'}
          icon={MessageSquareReply}
        />
      </div>

      {(data.followUps.overdue > 0 || data.followUps.today > 0 || linkedin.ready > 0 || email.failed > 0) && (
        <div className="mt-4 flex flex-wrap gap-3 text-sm">
          {linkedin.ready > 0 && (
            <Link to="/linkedin" className="inline-flex items-center gap-2 rounded-lg bg-brand-50 px-3 py-2 text-brand-800 ring-1 ring-brand-200 hover:bg-brand-100">
              <Send className="h-4 w-4" /> {linkedin.ready} LinkedIn message{linkedin.ready === 1 ? '' : 's'} ready to send
            </Link>
          )}
          {data.followUps.overdue > 0 && (
            <span className="inline-flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-amber-800 ring-1 ring-amber-200">
              <AlertTriangle className="h-4 w-4" /> {data.followUps.overdue} follow-up{data.followUps.overdue === 1 ? '' : 's'} overdue
            </span>
          )}
          {data.followUps.today > 0 && (
            <span className="inline-flex items-center gap-2 rounded-lg bg-slate-50 px-3 py-2 text-slate-700 ring-1 ring-slate-200">
              {data.followUps.today} follow-up{data.followUps.today === 1 ? '' : 's'} due today
            </span>
          )}
          {email.failed > 0 && (
            <span className="inline-flex items-center gap-2 rounded-lg bg-red-50 px-3 py-2 text-red-700 ring-1 ring-red-200">
              <AlertTriangle className="h-4 w-4" /> {email.failed} email{email.failed === 1 ? '' : 's'} failed {when}
            </span>
          )}
        </div>
      )}

      <AttentionSection />

      <section className="card mt-6 p-5">
        <h2 className="text-sm font-semibold text-slate-900">Clients by stage</h2>
        <p className="mb-5 text-xs text-slate-500">Where your contacts are now. Click a stage to see them.</p>
        <div className="grid gap-x-8 gap-y-6 sm:grid-cols-2 xl:grid-cols-4">
          {groups.map((g) => (
            <div key={g.title}>
              <div className="flex items-baseline justify-between gap-2">
                <h3 className="text-sm font-medium text-slate-600">{g.title}</h3>
                <span className="text-xs text-slate-500">{formatPercent(ratio(g.total, stageTotal))}</span>
              </div>
              <p className="text-2xl font-semibold text-slate-900">{formatNumber(g.total)}</p>
              <div className="mb-2 mt-2 h-1.5 rounded-full bg-slate-100">
                <div className="h-1.5 rounded-full" style={{ width: `${g.total ? Math.max(2, (g.total / stageTotal) * 100) : 0}%`, background: BAR }} />
              </div>
              <ul className="-mx-2">
                {g.stages.map((s) => (
                  <li key={s.stage}>
                    <Link
                      to={`/contacts?lifecycle=${s.stage}`}
                      title={lifecycleHelp[s.stage]}
                      className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-sm text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                    >
                      <span className={cn('truncate', s.count > 0 && 'font-medium text-slate-900')}>{lifecycleLabels[s.stage]}</span>
                      <span
                        className={cn(
                          'min-w-[2rem] rounded-full border px-2 text-center text-xs font-medium leading-5',
                          s.count > 0 ? lifecycleSelectClass[s.stage] : 'border-transparent text-slate-500',
                        )}
                      >
                        {formatNumber(s.count)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </div>
      </section>

      <div className="mt-6 grid gap-6 xl:grid-cols-5">
        <section className="card p-5 xl:col-span-3">
          <div className="mb-4 flex items-start justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">Outreach per week</h2>
              <p className="text-xs text-slate-500">Emails and LinkedIn requests or messages sent, last 8 weeks.</p>
            </div>
            <button className="btn-ghost btn-sm" onClick={() => setAsTable((t) => !t)} aria-pressed={asTable}>
              <Table2 className="h-3.5 w-3.5" /> {asTable ? 'Chart' : 'Table'}
            </button>
          </div>
          {asTable ? (
            <div className="max-h-72 overflow-auto">
              <table className="table-base">
                <thead>
                  <tr>
                    <th>Week of</th>
                    <th className="text-right">Email</th>
                    <th className="text-right">LinkedIn</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {weeks.map((w) => (
                    <tr key={w.week}>
                      <td>{w.label}</td>
                      <td className="text-right">{formatNumber(w.email)}</td>
                      <td className="text-right">{formatNumber(w.linkedin)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={weeks} barGap={2} margin={{ top: 4, right: 4, left: 4, bottom: 0 }}>
                  <CartesianGrid vertical={false} stroke={GRID} />
                  <XAxis dataKey="label" tick={{ fill: AXIS, fontSize: 12 }} tickLine={false} axisLine={{ stroke: GRID }} />
                  <YAxis allowDecimals={false} tick={{ fill: AXIS, fontSize: 12 }} tickLine={false} axisLine={false} width={40} />
                  <Tooltip
                    cursor={{ fill: '#f1f5f9' }}
                    labelFormatter={(l) => `Week of ${l}`}
                    contentStyle={{ borderRadius: 8, borderColor: GRID, fontSize: 12 }}
                  />
                  <Legend iconType="circle" iconSize={8} wrapperStyle={{ fontSize: 12, color: AXIS }} />
                  <Bar dataKey="email" name="Email" fill={EMAIL} radius={[4, 4, 0, 0]} maxBarSize={28} />
                  <Bar dataKey="linkedin" name="LinkedIn" fill={LINKEDIN} radius={[4, 4, 0, 0]} maxBarSize={28} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </section>

        <section className="card p-5 xl:col-span-2">
          <h2 className="text-sm font-semibold text-slate-900">Running campaigns</h2>
          <p className="mb-4 text-xs text-slate-500">Sent and replies so far.</p>
          {data.campaigns.length ? (
            <ul className="divide-y divide-slate-100 text-sm">
              {data.campaigns.map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3 py-2">
                  <Link to={`/email?c=${c.id}`} className="min-w-0 truncate font-medium hover:text-brand-700 hover:underline">
                    {c.name}
                  </Link>
                  <span className="shrink-0 text-xs text-slate-500">
                    {c.contacts} people · {c.sent} sent · {c.replied} replied
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">
              No campaigns running. <Link to="/email" className="text-brand-700 hover:underline">Start one</Link>
            </p>
          )}
        </section>
      </div>

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <section className="card p-5">
          <h2 className="text-sm font-semibold text-slate-900">LinkedIn connections</h2>
          <p className="mb-4 text-xs text-slate-500">Contacts with a LinkedIn profile ({formatNumber(liTotal)}).</p>
          <dl className="grid grid-cols-3 gap-3 text-center">
            {[
              ['Not contacted', linkedin.notContacted],
              ['Request sent', linkedin.requested],
              ['Connected', linkedin.connected],
            ].map(([label, n]) => (
              <div key={label as string} className="rounded-lg bg-slate-50 px-2 py-3">
                <dd className="text-xl font-semibold text-slate-900">{formatNumber(n as number)}</dd>
                <dt className="text-xs text-slate-500">{label}</dt>
              </div>
            ))}
          </dl>
          <p className="mt-3 text-xs text-slate-500">
            {formatPercent(ratio(linkedin.connected, linkedin.requested + linkedin.connected))} of requests accepted
          </p>
        </section>

        <section className="card p-5">
          <h2 className="text-sm font-semibold text-slate-900">Where clients come from</h2>
          <p className="mb-4 text-xs text-slate-500">Top sources (import file or how they were added).</p>
          {clients.bySource.length ? (
            <ul className="space-y-2.5">
              {clients.bySource.map((s) => (
                <li key={s.source} title={`${s.source}: ${s.count}`}>
                  <div className="mb-1 flex items-baseline justify-between gap-2 text-sm">
                    <span className="min-w-0 truncate text-slate-700">{s.source}</span>
                    <span className="text-slate-600">{formatNumber(s.count)}</span>
                  </div>
                  <div className="h-2 rounded-full bg-slate-100">
                    <div className="h-2 rounded-full" style={{ width: `${Math.max(2, (s.count / maxSource) * 100)}%`, background: BAR }} />
                  </div>
                </li>
              ))}
            </ul>
          ) : (
            <p className="text-sm text-slate-500">No sources recorded yet.</p>
          )}
        </section>
      </div>

      <section className="card mt-6">
        <div className="border-b border-slate-100 px-5 py-4">
          <h2 className="text-sm font-semibold text-slate-900">Team activity · {when}</h2>
          <p className="text-xs text-slate-500">Clients owned, outreach sent and notes logged by each teammate.</p>
        </div>
        <div className="table-scroll-box">
          <table className="table-base">
            <thead>
              <tr>
                <th>Teammate</th>
                <th className="text-right">Clients</th>
                <th className="text-right">Emails</th>
                <th className="text-right">LinkedIn</th>
                <th className="text-right">Activities</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.team.map((t) => (
                <tr key={t.userId}>
                  <td>
                    <span className="flex items-center gap-2">
                      <Avatar name={t.name} />
                      <span className={cn(!t.active && 'text-slate-400')}>{t.name}</span>
                    </span>
                  </td>
                  <td className="text-right">{formatNumber(t.contacts)}</td>
                  <td className="text-right">{formatNumber(t.emails)}</td>
                  <td className="text-right">{formatNumber(t.linkedin)}</td>
                  <td className="text-right">{formatNumber(t.activities)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
