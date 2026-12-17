import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarX, Copy, MailOpen, MousePointerClick, Pause, Pencil, Play, Send, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { PageLoader, StatCard, StatusBadge } from '@/components/ui';
import { formatDate, formatNumber, formatPercent, getErrorMessage } from '@/lib/utils';
import { MessagesTable } from '@/features/messages/MessagesTable';
import { describeInterval, formatDuration } from './PacingField';
import { useCampaignActionMutation, useDuplicateCampaignMutation, useGetCampaignQuery } from './campaignsApi';
import { useAudienceLabel } from './trigger';

export default function CampaignDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { data: c, isLoading, error } = useGetCampaignQuery(id, { pollingInterval: 5_000 });
  const [action, { isLoading: acting }] = useCampaignActionMutation();
  const [duplicate] = useDuplicateCampaignMutation();
  const audience = useAudienceLabel();

  if (isLoading) return <PageLoader />;
  if (error || !c) return <p className="text-sm text-red-600">{getErrorMessage(error, 'Campaign not found')}</p>;

  const run = async (a: 'pause' | 'resume' | 'unschedule', msg: string) => {
    try {
      await action({ id, action: a }).unwrap();
      toast.success(msg);
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const { stats } = c;
  const done = stats.sent + stats.failed;
  const total = Math.max(c.totalRecipients, stats.total);
  const progress = total ? Math.round((done / total) * 100) : 0;

  return (
    <>
      <Link to="/campaigns" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900">
        <ArrowLeft className="h-4 w-4" /> Campaigns
      </Link>

      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-2xl font-semibold tracking-tight">{c.name}</h1>
            <StatusBadge status={c.status} />
          </div>
          <p className="mt-1 text-sm text-slate-500">
            “{c.subject}” · {audience(c)}
            {c.status === 'SCHEDULED' && <> · goes out {formatDate(c.scheduledAt)}</>}
            {c.startedAt && <> · started {formatDate(c.startedAt)}</>}
            {c.completedAt && <> · finished {formatDate(c.completedAt)}</>}
          </p>
          <p className="mt-1 text-xs text-slate-500">
            From {c.fromName || c.sender?.fromName || 'default sender'}
            {(c.fromEmail || c.sender?.fromEmail) && <> &lt;{c.fromEmail || c.sender?.fromEmail}&gt;</>}
            {c.sender && <> via {c.sender.label}</>}
            {!c.triggerType && ' · '}
            {c.triggerType ? null : c.sendIntervalSeconds > 0 ? (
              <>
                Drip: {describeInterval(c.sendIntervalSeconds)}
                {c.status === 'SENDING' && stats.queued > 0 && (
                  <> · about {formatDuration(stats.queued * c.sendIntervalSeconds)} left</>
                )}
              </>
            ) : (
              'Sent all at once'
            )}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {(c.status === 'SCHEDULED' || c.status === 'PAUSED') && (
            <Link to={`/campaigns/${id}/edit`} className="btn-secondary">
              <Pencil className="h-4 w-4" /> Edit
            </Link>
          )}
          {c.status === 'SCHEDULED' && (
            <button className="btn-secondary" disabled={acting} onClick={() => run('unschedule', 'Moved back to drafts')}>
              <CalendarX className="h-4 w-4" /> Unschedule
            </button>
          )}
          {(c.status === 'SENDING' || c.status === 'ACTIVE') && (
            <button className="btn-secondary" disabled={acting} onClick={() => run('pause', c.triggerType ? 'Turned off. No new emails will go out.' : 'Sending paused')}>
              <Pause className="h-4 w-4" /> {c.triggerType ? 'Turn off' : 'Pause'}
            </button>
          )}
          {c.status === 'PAUSED' && (
            <button className="btn-primary" disabled={acting} onClick={() => run('resume', c.triggerType ? 'Campaign is live again' : 'Sending resumed')}>
              <Play className="h-4 w-4" /> {c.triggerType ? 'Turn on' : 'Resume'}
            </button>
          )}
          <button
            className="btn-secondary"
            onClick={async () => {
              try {
                const copy = await duplicate(id).unwrap();
                navigate(`/campaigns/${copy.id}/edit`);
              } catch (err) {
                toast.error(getErrorMessage(err));
              }
            }}
          >
            <Copy className="h-4 w-4" /> Duplicate
          </button>
        </div>
      </div>

      {!c.triggerType && (c.status === 'SENDING' || c.status === 'PAUSED') && total > 0 && (
        <div className="card mb-6 p-5">
          <div className="mb-2 flex justify-between text-sm">
            <span className="font-medium">Delivery progress</span>
            <span className="text-slate-500">
              {formatNumber(done)} / {formatNumber(total)} ({progress}%)
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-slate-100">
            <div className="h-full rounded-full bg-brand-600 transition-all" style={{ width: `${progress}%` }} />
          </div>
        </div>
      )}

      <div className="mb-6 grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Delivered" value={formatNumber(stats.sent)} sub={`${formatNumber(stats.queued)} queued`} icon={Send} />
        <StatCard
          label="Open rate"
          value={formatPercent(stats.openRate)}
          sub={`${formatNumber(stats.opened)} unique opens`}
          icon={MailOpen}
        />
        <StatCard
          label="Click rate"
          value={formatPercent(stats.clickRate)}
          sub={`${formatNumber(stats.clicked)} unique clicks`}
          icon={MousePointerClick}
        />
        <StatCard label="Failed" value={formatNumber(stats.failed)} sub="Retried automatically up to 4 times" icon={XCircle} />
      </div>

      <h2 className="mb-3 text-sm font-semibold text-slate-900">Recipients</h2>
      <MessagesTable campaignId={id} showSource={false} pollingInterval={c.status === 'SENDING' || c.status === 'ACTIVE' ? 5_000 : undefined} />
    </>
  );
}
