import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Inbox, RotateCcw, Search } from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState, PageLoader, Pagination, StatusBadge } from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { formatDate, getErrorMessage } from '@/lib/utils';
import type { MessageStatus } from '@/types';
import { useGetMessagesQuery, useRetryMessageMutation, type MessageQuery } from './messagesApi';

interface Props {
  campaignId?: string;
  automationId?: string;
  showSource?: boolean;
  pollingInterval?: number;
}

export function MessagesTable({ campaignId, automationId, showSource = true, pollingInterval }: Props) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<MessageStatus | ''>('');
  const [engagement, setEngagement] = useState<MessageQuery['engagement']>('');
  const debounced = useDebounce(search);
  const { data, isLoading, error } = useGetMessagesQuery(
    { page, pageSize: 25, search: debounced, status, engagement, campaignId, automationId },
    { pollingInterval },
  );
  const [retry] = useRetryMessageMutation();
  const rows = data?.data ?? [];
  const resetPage = <T,>(fn: (v: T) => void) => (v: T) => {
    fn(v);
    setPage(1);
  };

  return (
    <div className="card overflow-hidden">
      <div className="flex flex-col gap-3 border-b border-slate-100 p-3 sm:flex-row">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            className="input pl-9"
            placeholder="Search recipient or subject…"
            value={search}
            onChange={(e) => resetPage(setSearch)(e.target.value)}
          />
        </div>
        <select className="input w-auto" value={status} onChange={(e) => resetPage(setStatus)(e.target.value as MessageStatus | '')}>
          <option value="">All statuses</option>
          <option value="QUEUED">Queued</option>
          <option value="SENDING">Sending</option>
          <option value="SENT">Sent</option>
          <option value="FAILED">Failed</option>
        </select>
        <select
          className="input w-auto"
          value={engagement}
          onChange={(e) => resetPage(setEngagement)(e.target.value as MessageQuery['engagement'])}
        >
          <option value="">Any engagement</option>
          <option value="opened">Opened</option>
          <option value="clicked">Clicked</option>
        </select>
      </div>

      {isLoading ? (
        <PageLoader />
      ) : error ? (
        <p className="p-6 text-sm text-red-600">{getErrorMessage(error)}</p>
      ) : rows.length === 0 ? (
        <EmptyState icon={Inbox} title="No emails yet" description="Sent emails and their engagement appear here." />
      ) : (
        <div className="overflow-x-auto">
          <table className="table-base">
            <thead>
              <tr>
                <th>Recipient</th>
                <th>Subject</th>
                {showSource && <th>Source</th>}
                <th>Status</th>
                <th>Sent</th>
                <th>Opens</th>
                <th>Clicks</th>
                <th />
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {rows.map((m) => (
                <tr key={m.id}>
                  <td className="font-medium text-slate-900">{m.toEmail}</td>
                  <td className="max-w-xs truncate" title={m.subject}>
                    {m.subject}
                  </td>
                  {showSource && (
                    <td>
                      {m.campaign ? (
                        <Link to={`/campaigns/${m.campaign.id}`} className="hover:text-brand-700">
                          {m.campaign.name}
                        </Link>
                      ) : m.automation ? (
                        m.automation.name
                      ) : (
                        '—'
                      )}
                    </td>
                  )}
                  <td>
                    <span title={m.error ?? undefined}>
                      <StatusBadge status={m.status} />
                    </span>
                  </td>
                  <td className="text-slate-500">
                    {m.sentAt ? (
                      formatDate(m.sentAt)
                    ) : m.status === 'QUEUED' && m.scheduledFor ? (
                      <span title="Drip-paced send">due {formatDate(m.scheduledFor)}</span>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td>{m.openCount > 0 ? m.openCount : <span className="text-slate-400">—</span>}</td>
                  <td>{m.clickCount > 0 ? m.clickCount : <span className="text-slate-400">—</span>}</td>
                  <td className="text-right">
                    {m.status === 'FAILED' && (
                      <button
                        className="btn-ghost btn-sm"
                        title={m.error ?? 'Retry'}
                        onClick={() =>
                          retry(m.id)
                            .unwrap()
                            .then(() => toast.success('Queued for retry'))
                            .catch((err) => toast.error(getErrorMessage(err)))
                        }
                      >
                        <RotateCcw className="h-3.5 w-3.5" /> Retry
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {data && <Pagination meta={data.meta} onPage={setPage} />}
    </div>
  );
}
