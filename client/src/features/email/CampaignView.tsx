import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, Eye, Hand, Pause, Pencil, Play, Reply, Save, Send, Trash2, UserPlus, Users } from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState, Field, PageLoader, Pagination, Spinner, StatCard } from '@/components/ui';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { usePageSize } from '@/hooks/usePageSize';
import { usePermissions } from '@/hooks/usePermissions';
import { cn, formatDate, formatDue, getErrorMessage, personName } from '@/lib/utils';
import type { CampaignDetail, Enrollment } from '@/types';
import { EditContact } from '@/features/contacts/EditContact';
import { AddToCampaignModal } from './AddToCampaignModal';
import { useCampaignPeopleMutation, useGetCampaignQuery, useSendNextNowMutation, useUpdateCampaignMutation, type CampaignQuery } from './emailApi';
import { EmailsEditor, isComplete, toDrafts } from './EmailsEditor';
import { CampaignStatusBadge, EnrollmentBadge, emailName, pct } from './outreach';
import { ScheduleSection } from './schedule';
import { SenderSelect } from './SenderSelect';
import { useCampaignActions } from './useCampaignActions';

type Show = NonNullable<CampaignQuery['show']>;

/** One campaign: who replied and who didn't, and its emails. */
export function CampaignView({ id, onBack }: { id: string; onBack: () => void }) {
  const [tab, setTab] = useState<'people' | 'emails'>('people');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = usePageSize();
  const [show, setShow] = useState<Show>('noreply');
  const [next, setNext] = useState<number | undefined>();
  const { data: c, isLoading, isFetching, error } = useGetCampaignQuery({ id, page, pageSize, show, next }, { pollingInterval: 10_000 });
  const { canEdit, canUseMailbox } = usePermissions();
  const { start, pause, remove, busyId } = useCampaignActions();
  const [adding, setAdding] = useState(false);

  if (isLoading) return <PageLoader />;
  if (error || !c) return <p className="card p-6 text-sm text-red-600">{getErrorMessage(error, 'Campaign not found')}</p>;
  const editable = canEdit(c.ownerId);
  const mailboxOk = !c.sender || canUseMailbox(c.sender.ownerId);
  const s = c.stats;

  return (
    <div>
      <button onClick={onBack} className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="h-4 w-4" /> All campaigns
      </button>
      <div className="mb-6 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">{c.name}</h1>
            <CampaignStatusBadge status={c.status} />
          </div>
          <p className="mt-1 text-sm text-slate-500">
            {c.sender ? `From ${c.sender.fromEmail}` : 'No mailbox chosen'}
            {c.startedAt && ` · started ${formatDate(c.startedAt, false)}`}
          </p>
        </div>
        {editable && (
          <div className="flex flex-wrap gap-2">
            {mailboxOk && (
              <button className="btn-secondary" onClick={() => setAdding(true)}>
                <UserPlus className="h-4 w-4" /> Add people
              </button>
            )}
            {mailboxOk && (c.status === 'DRAFT' || c.status === 'PAUSED') && (
              <button className="btn-primary" disabled={busyId === c.id} onClick={() => void start(c)}>
                {busyId === c.id ? <Spinner /> : <Play className="h-4 w-4" />} {c.status === 'DRAFT' ? 'Start' : 'Resume'}
              </button>
            )}
            {c.status === 'ACTIVE' && (
              <button className="btn-secondary" disabled={busyId === c.id} onClick={() => void pause(c)}>
                <Pause className="h-4 w-4" /> Pause
              </button>
            )}
            {c.status !== 'ACTIVE' && (
              <button
                className="btn-ghost"
                aria-label="Delete campaign"
                title="Delete"
                onClick={async () => {
                  if (await remove(c)) onBack();
                }}
              >
                <Trash2 className="h-4 w-4" />
              </button>
            )}
          </div>
        )}
      </div>

      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard label="People" value={s.enrolled} icon={Users} />
        <StatCard label="Emails sent" value={s.sent} icon={Send} />
        <StatCard label="Opened" value={pct(s.opened, s.sent)} icon={Eye} sub={`${s.opened} emails`} />
        <StatCard label="Replied" value={s.replied} icon={Reply} sub={`${pct(s.replied, s.enrolled)} of people`} />
      </div>

      <div className="mb-4 inline-flex rounded-lg bg-slate-100 p-1 text-sm">
        {(
          [
            ['people', 'People'],
            ['emails', `Emails (${c.steps.length})`],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            onClick={() => setTab(key)}
            aria-pressed={tab === key}
            className={cn('rounded-md px-4 py-1.5 font-medium', tab === key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800')}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Both stay in the page, so unsaved text survives a look at the people */}
      <div hidden={tab !== 'people'}>
        <PeopleList
          campaign={c}
          editable={editable}
          canSend={editable && mailboxOk}
          loading={isFetching}
          show={show}
          next={next}
          onFilter={(nextShow, step) => {
            setShow(nextShow);
            setNext(step);
            setPage(1);
          }}
          onPage={setPage}
          pageSize={pageSize}
          onPageSize={(size) => {
            setPageSize(size);
            setPage(1);
          }}
          onAdd={() => setAdding(true)}
        />
      </div>
      <div hidden={tab !== 'emails'}>
        <CampaignForm key={c.id} campaign={c} editable={editable} />
      </div>
      {adding && <AddToCampaignModal onClose={() => setAdding(false)} campaign={c} />}
    </div>
  );
}

/** The name, mailbox, emails and sending hours. */
function CampaignForm({ campaign, editable }: { campaign: CampaignDetail; editable: boolean }) {
  const { user } = usePermissions();
  const saved = useMemo(
    () => ({
      name: campaign.name,
      senderId: campaign.senderId ?? '',
      steps: toDrafts(campaign.steps),
      schedule: { sendDays: campaign.sendDays, sendFrom: campaign.sendFrom, sendTo: campaign.sendTo, timezone: campaign.timezone, startAt: campaign.startAt },
    }),
    [campaign],
  );
  const [form, setForm] = useState(saved);
  const [update, { isLoading }] = useUpdateCampaignMutation();
  const dirty = JSON.stringify(form) !== JSON.stringify(saved);
  const people = campaign.enrollments.data.map((e) => e.contact);
  const added = form.steps.length - saved.steps.length;

  const save = async () => {
    try {
      const c = await update({ id: campaign.id, name: form.name.trim(), senderId: form.senderId || null, steps: form.steps, ...form.schedule }).unwrap();
      // What the server made of it (trimmed texts), so the form counts as saved
      setForm((f) => ({ ...f, name: c.name, steps: toDrafts(c.steps) }));
      toast.success(
        c.status === 'PAUSED' && campaign.status === 'COMPLETED' ? 'Saved. Press Resume to send the follow-up to everyone who did not reply.' : 'Campaign saved',
      );
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <div className="space-y-6">
      <div className="card p-5">
        <div className="mb-6 grid gap-4 md:grid-cols-2">
          <Field label="Campaign name" htmlFor="c-name">
            <input id="c-name" className="input" maxLength={150} value={form.name} disabled={!editable} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </Field>
          <SenderSelect value={form.senderId} onChange={(senderId) => setForm({ ...form, senderId })} current={campaign.sender} disabled={!editable} />
        </div>
        <EmailsEditor
          emails={form.steps}
          onChange={(steps) => setForm({ ...form, steps })}
          sender={{ name: campaign.sender?.fromName ?? user?.name ?? 'Your name', email: campaign.sender?.fromEmail }}
          people={people}
          reached={campaign.stepsReached}
          disabled={!editable}
        />
      </div>
      <ScheduleSection value={form.schedule} onChange={(schedule) => setForm({ ...form, schedule })} disabled={!editable} />
      {editable && dirty && (
        <div className="sticky bottom-0 z-10 flex flex-wrap items-center justify-end gap-3 rounded-lg border border-slate-200 bg-white px-4 py-3 shadow-lg">
          <span className="mr-auto text-sm text-slate-500">
            {added > 0 && campaign.stats.completed > 0 ? 'The new follow-up also goes to people who had every email and did not reply.' : 'You have changes that are not saved yet.'}
          </span>
          <button className="btn-secondary" onClick={() => setForm(saved)}>
            Undo
          </button>
          <button className="btn-primary" disabled={isLoading || !form.name.trim() || (campaign.status === 'ACTIVE' && !form.steps.every(isComplete))} onClick={() => void save()}>
            {isLoading ? <Spinner /> : <Save className="h-4 w-4" />} Save changes
          </button>
        </div>
      )}
    </div>
  );
}

function PeopleList({
  campaign,
  editable,
  canSend,
  loading,
  show,
  next,
  onFilter,
  onPage,
  pageSize,
  onPageSize,
  onAdd,
}: {
  campaign: CampaignDetail;
  editable: boolean;
  canSend: boolean;
  loading: boolean;
  show: Show;
  next: number | undefined;
  onFilter: (show: Show, next?: number) => void;
  onPage: (p: number) => void;
  pageSize: number;
  onPageSize: (size: number) => void;
  onAdd: () => void;
}) {
  const { canEdit } = usePermissions();
  const [change, { isLoading: changing }] = useCampaignPeopleMutation();
  const [send, { isLoading: sending }] = useSendNextNowMutation();
  const [editing, setEditing] = useState<string | null>(null);
  const [ticked, setTicked] = useState<Set<string>>(new Set());
  const { data, meta } = campaign.enrollments;
  const s = campaign.stats;
  const busy = changing || sending;
  // Only what is on screen counts: someone who replied in the meantime has left the list
  const chosen = data.filter((e) => ticked.has(e.id));
  const sendable = chosen.filter((e) => e.status === 'ACTIVE');
  const allTicked = data.length > 0 && chosen.length === data.length;
  useEffect(() => setTicked(new Set()), [show, next, meta.page, meta.pageSize]);

  const tabs: [Show, string, number][] = [
    ['noreply', 'No reply', s.active + s.completed],
    ['replied', 'Replied', s.replied],
    ['stopped', 'Stopped', s.stopped + s.unsubscribed + s.failed],
    ['', 'Everyone', s.enrolled],
  ];

  const act = async (action: 'replied' | 'stop' | 'resume' | 'remove', people: Enrollment[], done: string) => {
    try {
      const { changed } = await change({ id: campaign.id, action, ids: people.map((e) => e.id) }).unwrap();
      toast.success(`${done}: ${changed}`);
      setTicked(new Set());
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const sendNow = async () => {
    const counts = campaign.steps.map((_, i) => sendable.filter((e) => e.stepIndex === i).length);
    const what = counts.flatMap((n, i) => (n ? [`${emailName(i)} to ${n} ${n === 1 ? 'person' : 'people'}`] : [])).join(', ');
    if (!(await confirmDialog({ title: 'Send now?', message: `${what}. It goes out right away, also outside your sending hours.`, confirmLabel: 'Send now', danger: false }))) return;
    try {
      const r = await send({ id: campaign.id, people: sendable.map((e) => ({ id: e.id, stepIndex: e.stepIndex })) }).unwrap();
      const skipped = sendable.length - r.sending;
      toast.success(`Sending to ${r.sending} ${r.sending === 1 ? 'person' : 'people'}.${skipped ? ` ${skipped} were being emailed already or just changed.` : ''} This list updates by itself.`);
      setTicked(new Set());
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const takeOut = async (people: Enrollment[]) => {
    const title = `Take ${people.length === 1 ? personName(people[0]!.contact) : `${people.length} people`} out of this campaign?`;
    if (await confirmDialog({ title, message: 'They also lose its tag. The contacts themselves stay.', confirmLabel: 'Take out' })) await act('remove', people, 'Taken out');
  };

  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3">
        {tabs.map(([key, label, count]) => (
          <button
            key={key}
            aria-pressed={show === key && next === undefined}
            onClick={() => onFilter(key)}
            className={cn('rounded-full px-3 py-1 text-sm font-medium ring-1', show === key ? 'bg-brand-50 text-brand-800 ring-brand-200' : 'text-slate-600 ring-slate-200 hover:bg-slate-50')}
          >
            {label} {count}
          </button>
        ))}
        {(show === 'noreply' || show === '') && campaign.steps.length > 1 && (
          <select className="input w-auto py-1" aria-label="Next email" value={next ?? ''} onChange={(e) => onFilter(show, e.target.value === '' ? undefined : Number(e.target.value))}>
            <option value="">Any next email</option>
            {campaign.steps.map((_, i) => (
              <option key={i} value={i}>
                Next: {emailName(i)} ({campaign.waitingFor[i] ?? 0})
              </option>
            ))}
          </select>
        )}
        {loading && <Spinner />}
      </div>
      {editable && chosen.length > 0 && (
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50 px-3 py-2 text-sm">
          <span className="font-medium text-slate-900">{chosen.length} ticked</span>
          {canSend && sendable.length > 0 && (
            <button
              className="btn-primary btn-sm"
              disabled={busy || campaign.status !== 'ACTIVE'}
              title={campaign.status !== 'ACTIVE' ? `Press ${campaign.status === 'DRAFT' ? 'Start' : 'Resume'} first` : undefined}
              onClick={() => void sendNow()}
            >
              {sending ? <Spinner /> : <Send className="h-4 w-4" />} Send next email now ({sendable.length})
            </button>
          )}
          {chosen.some((e) => e.status !== 'REPLIED') && (
            <button className="btn-secondary btn-sm" disabled={busy} onClick={() => void act('replied', chosen, 'Marked as replied')}>
              <Reply className="h-4 w-4" /> Mark as replied
            </button>
          )}
          {sendable.length > 0 && (
            <button className="btn-secondary btn-sm" disabled={busy} onClick={() => void act('stop', sendable, 'Stopped')}>
              <Hand className="h-4 w-4" /> Stop emails
            </button>
          )}
          {canSend && chosen.some((e) => ['REPLIED', 'STOPPED', 'FAILED'].includes(e.status)) && (
            <button className="btn-secondary btn-sm" disabled={busy} onClick={() => void act('resume', chosen, 'Follow-ups go on')}>
              <Play className="h-4 w-4" /> Continue follow-ups
            </button>
          )}
          <button className="btn-ghost btn-sm text-red-600" disabled={busy} onClick={() => void takeOut(chosen)}>
            <Trash2 className="h-4 w-4" /> Take out
          </button>
        </div>
      )}
      {!data.length ? (
        <EmptyState
          icon={Users}
          title={!s.enrolled ? 'Nobody here yet' : show === 'replied' ? 'No replies yet' : 'Nobody in this list'}
          description={!s.enrolled ? 'Add the people you want to email.' : show === 'replied' ? 'Replies to your mailbox show up here by themselves. You can also tick someone and choose "Mark as replied".' : undefined}
          action={
            !s.enrolled && canSend ? (
              <button className="btn-primary" onClick={onAdd}>
                <UserPlus className="h-4 w-4" /> Add people
              </button>
            ) : undefined
          }
        />
      ) : (
        <>
          <div className="table-scroll-box">
            <table className="table-base">
              <thead>
                <tr>
                  {editable && (
                    <th className="w-10">
                      <input type="checkbox" aria-label="Tick everyone on this page" checked={allTicked} onChange={() => setTicked(allTicked ? new Set() : new Set(data.map((e) => e.id)))} />
                    </th>
                  )}
                  <th>Person</th>
                  <th>Status</th>
                  <th>Last email</th>
                  <th>Next email</th>
                  {editable && <th className="w-24 text-right">Actions</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.map((e) => (
                  <tr key={e.id}>
                    {editable && (
                      <td>
                        <input
                          type="checkbox"
                          aria-label={`Tick ${personName(e.contact)}`}
                          checked={ticked.has(e.id)}
                          onChange={() =>
                            setTicked((t) => {
                              const n = new Set(t);
                              if (!n.delete(e.id)) n.add(e.id);
                              return n;
                            })
                          }
                        />
                      </td>
                    )}
                    <td>
                      {/* Someone assigned to a teammate after they were added stays in the campaign, without their page */}
                      {canEdit(e.contact.ownerId) ? (
                        <Link to={`/contacts/${e.contact.id}`} className="font-medium text-slate-900 hover:underline">
                          {personName(e.contact)}
                        </Link>
                      ) : (
                        <span className="font-medium text-slate-900">{personName(e.contact)}</span>
                      )}
                      <p className="text-xs text-slate-500">{[e.contact.email ?? 'no email', e.contact.company?.name].filter(Boolean).join(' · ')}</p>
                    </td>
                    <td>
                      <EnrollmentBadge status={e.status} emailed={e.stepIndex > 0} />
                      {e.lastError && <p className="mt-1 max-w-xs text-xs text-amber-700">{e.lastError}</p>}
                    </td>
                    <td className="whitespace-nowrap">
                      {e.lastEmail && e.lastEmail.status === 'SENT' && e.stepIndex > 0 ? (
                        <>
                          {emailName(e.stepIndex - 1)}
                          <p className="text-xs text-slate-500">
                            {formatDate(e.lastEmail.sentAt, false)} · {e.lastEmail.clickedAt ? 'clicked' : e.lastEmail.openedAt ? 'opened' : 'not opened'}
                          </p>
                        </>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="whitespace-nowrap">
                      <NextEmail campaign={campaign} person={e} />
                    </td>
                    {editable && (
                      <td>
                        <div className="flex justify-end gap-1">
                          {canEdit(e.contact.ownerId) && (
                            <button className="btn-ghost btn-sm" onClick={() => setEditing(e.contact.id)} aria-label={`Edit ${personName(e.contact)}`} title="Edit contact">
                              <Pencil className="h-4 w-4" />
                            </button>
                          )}
                          <button
                            className="btn-ghost btn-sm text-red-600 hover:bg-red-50"
                            disabled={busy}
                            onClick={() => void takeOut([e])}
                            aria-label={`Remove ${personName(e.contact)}`}
                            title="Remove from this campaign"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Pagination meta={meta} onPage={onPage} pageSize={pageSize} onPageSize={onPageSize} />
        </>
      )}
      {editing && <EditContact id={editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

function NextEmail({ campaign, person: e }: { campaign: CampaignDetail; person: Enrollment }) {
  const step = campaign.steps[e.stepIndex];
  if (e.status !== 'ACTIVE' || !step) return <span className="text-slate-400">—</span>;
  const due = e.nextRunAt && new Date(e.nextRunAt) > new Date();
  return (
    <>
      {emailName(e.stepIndex)}
      <p className="text-xs text-slate-500">
        {campaign.status !== 'ACTIVE'
          ? `when you press ${campaign.status === 'DRAFT' ? 'Start' : 'Resume'}`
          : e.nextRunAt
            ? due
              ? formatDue(e.nextRunAt)
              : 'on its way'
            : 'you send it: tick and press Send'}
      </p>
    </>
  );
}
