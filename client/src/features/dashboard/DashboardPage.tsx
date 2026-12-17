import { Link } from 'react-router-dom';
import { Area, AreaChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { MousePointerClick, MailOpen, Send, Users, Workflow, Plus } from 'lucide-react';
import { useGetDashboardQuery } from '@/features/messages/messagesApi';
import { EmptyState, PageHeader, PageLoader, StatCard, StatusBadge } from '@/components/ui';
import { formatDate, formatNumber, formatPercent, getErrorMessage } from '@/lib/utils';

export default function DashboardPage() {
  const { data, isLoading, error } = useGetDashboardQuery(undefined, { pollingInterval: 30_000 });

  if (isLoading) return <PageLoader />;
  if (error || !data) return <p className="text-sm text-red-600">{getErrorMessage(error)}</p>;

  const chartData = data.series.map((d) => ({
    ...d,
    label: new Date(`${d.date}T00:00:00`).toLocaleDateString(undefined, { month: 'short', day: 'numeric' }),
  }));

  return (
    <>
      <PageHeader
        title="Dashboard"
        description="How your emails are performing"
        actions={
          <Link to="/campaigns/new" className="btn-primary">
            <Plus className="h-4 w-4" /> New campaign
          </Link>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-5">
        <StatCard
          label="Subscribed contacts"
          value={formatNumber(data.contacts.subscribed)}
          sub={`${formatNumber(data.contacts.total)} total · ${formatNumber(data.contacts.unsubscribed)} unsubscribed`}
          icon={Users}
        />
        <StatCard
          label="Emails sent"
          value={formatNumber(data.emails.sent)}
          sub={`${formatNumber(data.emails.queued)} queued · ${formatNumber(data.emails.failed)} failed`}
          icon={Send}
        />
        <StatCard
          label="Open rate"
          value={formatPercent(data.emails.openRate)}
          sub={`${formatNumber(data.emails.opened)} opened`}
          icon={MailOpen}
        />
        <StatCard
          label="Click rate"
          value={formatPercent(data.emails.clickRate)}
          sub={`${formatNumber(data.emails.clicked)} clicked`}
          icon={MousePointerClick}
        />
        <StatCard
          label="Automatic emails live"
          value={formatNumber(data.automations.active)}
          sub={`${formatNumber(data.campaigns.scheduled)} campaigns scheduled`}
          icon={Workflow}
        />
      </div>

      <div className="card mt-6 p-5">
        <h2 className="text-sm font-semibold text-slate-900">Last 14 days</h2>
        <div className="mt-4 h-72">
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={chartData} margin={{ left: -16, right: 8 }}>
              <defs>
                <linearGradient id="sent" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#0f766e" stopOpacity={0.25} />
                  <stop offset="100%" stopColor="#0f766e" stopOpacity={0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
              <XAxis dataKey="label" tick={{ fontSize: 12, fill: '#64748b' }} tickLine={false} axisLine={false} />
              <YAxis allowDecimals={false} tick={{ fontSize: 12, fill: '#64748b' }} tickLine={false} axisLine={false} />
              <Tooltip contentStyle={{ borderRadius: 8, border: '1px solid #e2e8f0', fontSize: 12 }} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Area type="monotone" dataKey="sent" name="Sent" stroke="#0f766e" fill="url(#sent)" strokeWidth={2} />
              <Area type="monotone" dataKey="opened" name="Opened" stroke="#0ea5e9" fill="transparent" strokeWidth={2} />
              <Area type="monotone" dataKey="clicked" name="Clicked" stroke="#8b5cf6" fill="transparent" strokeWidth={2} />
            </AreaChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="card mt-6 overflow-hidden">
        <div className="flex items-center justify-between border-b border-slate-100 px-5 py-3">
          <h2 className="text-sm font-semibold">Recent campaigns</h2>
          <Link to="/campaigns" className="text-sm font-medium text-brand-700 hover:underline">
            View all
          </Link>
        </div>
        {data.recentCampaigns.length === 0 ? (
          <EmptyState
            icon={Send}
            title="No campaigns yet"
            description="Create your first campaign to start reaching your audience."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Campaign</th>
                  <th>Status</th>
                  <th>Sent</th>
                  <th>Opens</th>
                  <th>Clicks</th>
                  <th>Updated</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.recentCampaigns.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <Link to={`/campaigns/${c.id}`} className="font-medium text-slate-900 hover:text-brand-700">
                        {c.name}
                      </Link>
                    </td>
                    <td>
                      <StatusBadge status={c.status} />
                    </td>
                    <td>{formatNumber(c.stats.sent)}</td>
                    <td>{formatPercent(c.stats.openRate)}</td>
                    <td>{formatPercent(c.stats.clickRate)}</td>
                    <td className="text-slate-500">{formatDate(c.updatedAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </>
  );
}
