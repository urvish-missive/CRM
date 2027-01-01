import { Link, useSearchParams } from 'react-router-dom';
import { Copy, Eye, FileText, Mail, Pause, Pencil, Play, Plus, Settings2, Trash2 } from 'lucide-react';
import { EmptyState, PageHeader, PageLoader, Spinner } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import type { CampaignStep } from '@/types';
import { CampaignBuilder } from './CampaignBuilder';
import { CampaignView } from './CampaignView';
import { useGetCampaignsQuery } from './emailApi';
import { CampaignStatusBadge, pct } from './outreach';
import { useCampaignActions } from './useCampaignActions';

/** Every campaign, a new one (?c=new), or one campaign (?c=id). */
export default function EmailCampaignsPage() {
  const [params, setParams] = useSearchParams();
  const id = params.get('c');
  const open = (c: string) => setParams({ c });
  if (id === 'new') return <CampaignBuilder onBack={() => setParams({})} onDone={(c) => setParams({ c }, { replace: true })} />;
  return id ? <CampaignView key={id} id={id} onBack={() => setParams({})} /> : <CampaignList onOpen={open} />;
}

function stepSummary(steps: CampaignStep[]) {
  if (!steps.length) return 'No emails yet';
  return steps.length === 1 ? 'One email' : `First email + ${steps.length - 1} follow-up${steps.length > 2 ? 's' : ''}`;
}

function CampaignList({ onOpen }: { onOpen: (id: string) => void }) {
  const { data: campaigns = [], isLoading } = useGetCampaignsQuery(undefined, { pollingInterval: 30_000 });
  const { canEdit, canUseMailbox } = usePermissions();
  const { start, pause, remove, duplicate, busyId } = useCampaignActions();
  return (
    <div className="page-fill">
      <PageHeader
        title="Email campaigns"
        description="Email people from your own mailbox, and follow up with everyone who does not reply."
        actions={
          <>
            <Link className="btn-secondary" to="/email/setup?tab=templates">
              <FileText className="h-4 w-4" /> Templates
            </Link>
            <Link className="btn-secondary" to="/email/setup">
              <Settings2 className="h-4 w-4" /> Mailboxes
            </Link>
            <button className="btn-primary" onClick={() => onOpen('new')}>
              <Plus className="h-4 w-4" /> New campaign
            </button>
          </>
        }
      />
      <div className="card card-fill overflow-hidden">
        {isLoading ? (
          <PageLoader />
        ) : !campaigns.length ? (
          <EmptyState
            icon={Mail}
            title="No campaigns yet"
            description="Choose people, pick a template for the first email and for each follow-up, and start."
            action={
              <button className="btn-primary" onClick={() => onOpen('new')}>
                <Plus className="h-4 w-4" /> New campaign
              </button>
            }
          />
        ) : (
          <div className="table-scroll">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Campaign</th>
                  <th>Status</th>
                  <th className="text-right">People</th>
                  <th className="text-right">Sent</th>
                  <th className="text-right">Opened</th>
                  <th className="text-right">Replied</th>
                  <th className="sticky right-0 z-20 w-44 bg-slate-50 text-right shadow-[inset_1px_0_0_#e2e8f0,inset_0_-1px_0_#e2e8f0]">Actions</th>
                </tr>
              </thead>
              <tbody>
                {campaigns.map((c) => (
                  <tr key={c.id} className="cursor-pointer hover:bg-slate-50" onClick={() => onOpen(c.id)}>
                    <td>
                      <p className="font-medium text-slate-900">{c.name}</p>
                      <p className="text-xs text-slate-500">
                        {stepSummary(c.steps)}
                        {c.sender ? ` · from ${c.sender.fromEmail}` : ''}
                      </p>
                    </td>
                    <td>
                      <CampaignStatusBadge status={c.status} />
                    </td>
                    <td className="text-right tabular-nums">{c.stats.enrolled}</td>
                    <td className="text-right tabular-nums">{c.stats.sent}</td>
                    <td className="text-right tabular-nums">{pct(c.stats.opened, c.stats.sent)}</td>
                    <td className="text-right tabular-nums">{c.stats.replied}</td>
                    {/* The row itself opens the campaign, so clicks on the buttons stop here. */}
                    <td className="sticky right-0 cursor-default bg-white shadow-[inset_1px_0_0_#f1f5f9]" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-1">
                        {busyId === c.id && <Spinner />}
                        {canEdit(c.ownerId) && (!c.sender || canUseMailbox(c.sender.ownerId)) && (c.status === 'DRAFT' || c.status === 'PAUSED') && (
                          <button
                            className="btn-ghost btn-sm text-emerald-700 hover:bg-emerald-50"
                            disabled={busyId !== null}
                            onClick={() => void start(c)}
                            aria-label={`${c.status === 'DRAFT' ? 'Start' : 'Resume'} ${c.name}`}
                            title={c.status === 'DRAFT' ? 'Start' : 'Resume'}
                          >
                            <Play className="h-4 w-4" />
                          </button>
                        )}
                        {canEdit(c.ownerId) && c.status === 'ACTIVE' && (
                          <button
                            className="btn-ghost btn-sm text-amber-700 hover:bg-amber-50"
                            disabled={busyId !== null}
                            onClick={() => void pause(c)}
                            aria-label={`Pause ${c.name}`}
                            title="Pause"
                          >
                            <Pause className="h-4 w-4" />
                          </button>
                        )}
                        <button
                          className="btn-ghost btn-sm"
                          onClick={() => onOpen(c.id)}
                          aria-label={`${canEdit(c.ownerId) ? 'Edit' : 'View'} ${c.name}`}
                          title={canEdit(c.ownerId) ? 'Edit' : 'View'}
                        >
                          {canEdit(c.ownerId) ? <Pencil className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                        </button>
                        <button
                          className="btn-ghost btn-sm"
                          disabled={busyId !== null}
                          onClick={() => void duplicate(c)}
                          aria-label={`Duplicate ${c.name}`}
                          title="Duplicate"
                        >
                          <Copy className="h-4 w-4" />
                        </button>
                        {canEdit(c.ownerId) && (
                          <button
                            className="btn-ghost btn-sm text-red-600 hover:bg-red-50"
                            disabled={busyId !== null || c.status === 'ACTIVE'}
                            onClick={() => void remove(c)}
                            aria-label={`Delete ${c.name}`}
                            title={c.status === 'ACTIVE' ? 'Pause the campaign before deleting it' : 'Delete'}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
