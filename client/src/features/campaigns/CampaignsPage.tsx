import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Copy, Plus, Search, Send, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState, PageHeader, PageLoader, Pagination, StatusBadge } from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { formatDate, formatNumber, formatPercent, getErrorMessage } from '@/lib/utils';
import type { Campaign, CampaignStatus } from '@/types';
import { useDeleteCampaignMutation, useDuplicateCampaignMutation, useGetCampaignsQuery } from './campaignsApi';
import { useAudienceLabel } from './trigger';

const KINDS = [
  { value: '', label: 'All' },
  { value: 'once', label: 'Send once' },
  { value: 'automatic', label: 'Automatic' },
] as const;

export const campaignHref = (c: Pick<Campaign, 'id' | 'status'>) =>
  c.status === 'DRAFT' ? `/campaigns/${c.id}/edit` : `/campaigns/${c.id}`;

export default function CampaignsPage() {
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<CampaignStatus | ''>('');
  const [params] = useSearchParams();
  const initialKind = params.get('kind');
  const [kind, setKind] = useState<'' | 'once' | 'automatic'>(
    initialKind === 'once' || initialKind === 'automatic' ? initialKind : '',
  );
  const audience = useAudienceLabel();
  const debounced = useDebounce(search);
  const { data, isLoading, isFetching } = useGetCampaignsQuery(
    { page, pageSize: 20, search: debounced, status, kind },
    // Keep stats fresh while anything is going out
    { pollingInterval: 15_000 },
  );
  const [remove] = useDeleteCampaignMutation();
  const [duplicate] = useDuplicateCampaignMutation();

  const onDelete = async (c: Campaign) => {
    if (!confirm(`Delete "${c.name}"?`)) return;
    try {
      await remove(c.id).unwrap();
      toast.success('Campaign deleted');
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const onDuplicate = async (c: Campaign) => {
    try {
      const copy = await duplicate(c.id).unwrap();
      navigate(`/campaigns/${copy.id}/edit`);
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const rows = data?.data ?? [];

  return (
    <>
      <PageHeader
        title="Campaigns"
        description="Emails sent once to a list, or automatically when someone joins a list or gets a tag"
        actions={
          <Link to="/campaigns/new" className="btn-primary">
            <Plus className="h-4 w-4" /> New campaign
          </Link>
        }
      />
      <div className="card overflow-hidden">
        <div className="flex gap-1 border-b border-slate-100 px-3 pt-3">
          {KINDS.map((k) => (
            <button
              key={k.value}
              type="button"
              onClick={() => {
                setKind(k.value);
                setPage(1);
              }}
              className={`-mb-px border-b-2 px-3 pb-2 text-sm font-medium transition ${
                kind === k.value ? 'border-brand-600 text-brand-700' : 'border-transparent text-slate-500 hover:text-slate-800'
              }`}
            >
              {k.label}
            </button>
          ))}
        </div>
        <div className="flex flex-col gap-3 border-b border-slate-100 p-3 sm:flex-row">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              className="input pl-9"
              placeholder="Search campaigns…"
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
          </div>
          <select
            className="input w-auto"
            value={status}
            onChange={(e) => {
              setStatus(e.target.value as CampaignStatus | '');
              setPage(1);
            }}
          >
            <option value="">All statuses</option>
            {['DRAFT', 'SCHEDULED', 'SENDING', 'ACTIVE', 'PAUSED', 'SENT', 'FAILED'].map((s) => (
              <option key={s} value={s}>
                {s === 'ACTIVE' ? 'Live' : s.charAt(0) + s.slice(1).toLowerCase()}
              </option>
            ))}
          </select>
        </div>

        {isLoading ? (
          <PageLoader />
        ) : rows.length === 0 ? (
          <EmptyState icon={Send} title="No campaigns" description="Send an email to a list once, or set one to go out automatically to new people." />
        ) : (
          <div className={`overflow-x-auto ${isFetching ? 'opacity-80' : ''}`}>
            <table className="table-base">
              <thead>
                <tr>
                  <th>Campaign</th>
                  <th>Status</th>
                  <th>Who gets it</th>
                  <th>Recipients</th>
                  <th>Opens</th>
                  <th>Clicks</th>
                  <th>Date</th>
                  <th />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <Link to={campaignHref(c)} className="font-medium text-slate-900 hover:text-brand-700">
                        {c.name}
                      </Link>
                      <div className="max-w-xs truncate text-xs text-slate-500">{c.subject || 'No subject'}</div>
                    </td>
                    <td>
                      <StatusBadge status={c.status} />
                    </td>
                    <td className="min-w-[14rem] max-w-xs !whitespace-normal text-slate-600">{audience(c)}</td>
                    <td>{formatNumber(c.stats.sent || c.totalRecipients)}</td>
                    <td>{c.stats.sent ? formatPercent(c.stats.openRate) : '—'}</td>
                    <td>{c.stats.sent ? formatPercent(c.stats.clickRate) : '—'}</td>
                    <td className="text-slate-500">
                      {c.status === 'SCHEDULED'
                        ? `Scheduled ${formatDate(c.scheduledAt)}`
                        : formatDate(c.completedAt ?? c.startedAt ?? c.updatedAt)}
                    </td>
                    <td className="text-right">
                      <button className="btn-ghost" aria-label="Duplicate" title="Duplicate" onClick={() => onDuplicate(c)}>
                        <Copy className="h-4 w-4" />
                      </button>
                      <button
                        className="btn-ghost hover:text-red-600"
                        aria-label="Delete"
                        title="Delete"
                        disabled={c.status === 'SENDING' || c.status === 'ACTIVE'}
                        onClick={() => onDelete(c)}
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && <Pagination meta={data.meta} onPage={setPage} />}
      </div>
    </>
  );
}
