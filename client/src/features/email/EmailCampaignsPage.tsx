import { useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Copy,
  Eye,
  LayoutTemplate,
  Linkedin,
  Mail,
  MousePointerClick,
  Pause,
  Pencil,
  Play,
  Plus,
  Reply,
  Save,
  Send,
  Settings2,
  Sparkles,
  Trash2,
  UserPlus,
  Users,
} from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState, Field, Modal, PageHeader, PageLoader, Pagination, Spinner, StatCard } from '@/components/ui';
import { ContactPicker } from '@/components/pickers';
import { usePageSize } from '@/hooks/usePageSize';
import { usePermissions } from '@/hooks/usePermissions';
import { cn, formatDate, formatDue, getErrorMessage, personName } from '@/lib/utils';
import type { Campaign, CampaignDetail, CampaignStep, EnrollmentStatus } from '@/types';
import {
  useCreateCampaignMutation,
  useDeleteCampaignMutation,
  useGetCampaignQuery,
  useGetCampaignsQuery,
  useGetSendersQuery,
  useGetTemplatesQuery,
  usePauseCampaignMutation,
  usePreviewStepMutation,
  useRemoveEnrollmentMutation,
  useSetEnrollmentStatusMutation,
  useStartCampaignMutation,
  useUpdateCampaignMutation,
} from './emailApi';
import { AddToCampaignModal } from './AddToCampaignModal';
import { CONNECT_NOTE_LIMIT, CampaignStatusBadge, EnrollmentBadge, MessageEditor, enrollmentLabels, pct } from './outreach';
import { placeholdersIn, sequenceLibrary } from './templateLibrary';
import { PlaceholderNote } from './EmailSetupPage';
import { ScheduleFields, scheduleSummary } from './schedule';
import { StepAttachments } from './StepAttachments';
import { EmailPreview, SAMPLE_PERSON, TemplatePicker, type PreviewPerson } from './EmailPreview';
import { confirmDialog } from '@/components/ui/ConfirmDialog';

type StepDraft = Omit<CampaignStep, 'id'>;
const stripIds = (steps: CampaignStep[]): StepDraft[] => steps.map(({ id: _id, ...s }) => s);

/** Page 1 of email: every campaign, and (with ?c=id) one campaign's steps, contacts and results. */
export default function EmailCampaignsPage() {
  const [params, setParams] = useSearchParams();
  const id = params.get('c');
  return id ? <CampaignView id={id} onBack={() => setParams({})} /> : <CampaignList onOpen={(c) => setParams({ c })} />;
}

function stepSummary(steps: CampaignStep[]) {
  if (!steps.length) return 'No steps';
  const email = steps.filter((s) => s.channel === 'EMAIL').length;
  const li = steps.length - email;
  return [email && `${email} email`, li && `${li} LinkedIn`].filter(Boolean).join(' + ') + (steps.length > 1 ? ' steps' : ' step');
}

/** Start, pause, copy and delete, shared by the campaigns table and the campaign page. */
function useCampaignActions() {
  const [startCampaign] = useStartCampaignMutation();
  const [pauseCampaign] = usePauseCampaignMutation();
  const [deleteCampaign] = useDeleteCampaignMutation();
  const [createCampaign] = useCreateCampaignMutation();
  const { canUseMailbox } = usePermissions();
  const [busyId, setBusyId] = useState<string | null>(null);

  /** Runs one action and reports how it went; true when it worked. */
  const run = async (c: Campaign, action: () => Promise<unknown>, ok: string) => {
    setBusyId(c.id);
    try {
      await action();
      toast.success(ok);
      return true;
    } catch (err) {
      toast.error(getErrorMessage(err));
      return false;
    } finally {
      setBusyId(null);
    }
  };

  const start = async (c: Campaign) => {
    const draft = c.status === 'DRAFT';
    const wait = c.steps[0]?.delayDays;
    const ok = await confirmDialog(
      draft
        ? {
            title: `Start "${c.name}"?`,
            message: `The first step goes to ${c.stats.enrolled} contact(s) ${wait ? `after ${wait} day(s)` : 'as soon as possible'}, ${scheduleSummary(c)}.`,
            confirmLabel: 'Start campaign',
            danger: false,
          }
        : { title: `Resume "${c.name}"?`, message: 'Sending picks up where it stopped.', confirmLabel: 'Resume', danger: false },
    );
    return ok && run(c, () => startCampaign(c.id).unwrap(), draft ? 'Campaign started' : 'Campaign resumed');
  };

  const pause = (c: Campaign) => run(c, () => pauseCampaign(c.id).unwrap(), 'Campaign paused');

  const remove = async (c: Campaign) =>
    (await confirmDialog({ title: `Delete "${c.name}"?`, message: "Emails already sent stay on the contacts' history." })) &&
    run(c, () => deleteCampaign(c.id).unwrap(), 'Campaign deleted');

  /** A new draft with the same steps and schedule, without contacts or a start date. */
  const duplicate = (c: Campaign) =>
    run(
      c,
      () =>
        createCampaign({
          name: `Copy of ${c.name}`.slice(0, 150),
          // A teammate's mailbox can't be used for your own copy.
          senderId: c.sender?.active && canUseMailbox(c.sender.ownerId) ? c.senderId : null,
          aiBrief: c.aiBrief,
          sendDays: c.sendDays,
          sendFrom: c.sendFrom,
          sendTo: c.sendTo,
          timezone: c.timezone,
          steps: stripIds(c.steps),
        }).unwrap(),
      'Copy created as a draft',
    );

  return { start, pause, remove, duplicate, busyId };
}

// ---------------- List ----------------

function CampaignList({ onOpen }: { onOpen: (id: string) => void }) {
  const { data: campaigns = [], isLoading } = useGetCampaignsQuery(undefined, { pollingInterval: 30_000 });
  const [creating, setCreating] = useState(false);
  const { canEdit, canUseMailbox } = usePermissions();
  const { start, pause, remove, duplicate, busyId } = useCampaignActions();
  return (
    <div className="page-fill">
      <PageHeader
        title="Email campaigns"
        description="One-off emails and automatic follow-up sequences, sent from your own mailbox."
        actions={
          <>
            <Link className="btn-secondary" to="/email/setup">
              <Settings2 className="h-4 w-4" /> Email setup
            </Link>
            <button className="btn-primary" onClick={() => setCreating(true)}>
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
            description="Connect a mailbox in Email setup, then create a campaign: write the steps, add contacts and start it."
            action={
              <button className="btn-primary" onClick={() => setCreating(true)}>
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
                  <th className="text-right">Contacts</th>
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
      {creating && <NewCampaignModal onClose={() => setCreating(false)} onCreated={onOpen} />}
    </div>
  );
}

const starterSteps: StepDraft[] = [
  {
    channel: 'EMAIL',
    linkedinKind: null,
    delayDays: 0,
    subject: 'quick question, {{firstName}}',
    body: 'Hi {{firstName|there}},\n\n\n\n{{senderName}}',
    aiPersonalize: false,
  },
];

function NewCampaignModal({ onClose, onCreated }: { onClose: () => void; onCreated: (id: string) => void }) {
  const [name, setName] = useState('');
  const [sequence, setSequence] = useState('cold-4');
  const { user } = usePermissions();
  const { data: senders = [] } = useGetSendersQuery();
  const mine = senders.filter((s) => s.active);
  const [create, { isLoading }] = useCreateCampaignMutation();
  const submit = async () => {
    try {
      const steps = sequenceLibrary.find((q) => q.key === sequence)?.steps ?? starterSteps;
      const c = await create({
        name: name.trim(),
        // Your own mailbox before a shared one or a teammate's.
        senderId: (mine.find((s) => s.ownerId === user?.id) ?? mine.find((s) => !s.ownerId) ?? mine[0])?.id ?? null,
        steps,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
      }).unwrap();
      onCreated(c.id);
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title="New campaign"
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn-primary" disabled={!name.trim() || isLoading} onClick={submit}>
            {isLoading && <Spinner />} Create
          </button>
        </>
      }
    >
      <Field label="Name" htmlFor="nc-name" hint="Only your team sees this, e.g. “Q1 logistics outreach”">
        <input
          id="nc-name"
          className="input"
          autoFocus
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && name.trim() && void submit()}
        />
      </Field>
      <fieldset className="mt-4">
        <legend className="mb-2 text-sm font-medium text-slate-700">Start from</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {sequenceLibrary.map((q) => (
            <label
              key={q.key}
              className={cn(
                'flex cursor-pointer gap-2 rounded-lg p-3 text-sm ring-1',
                sequence === q.key ? 'bg-brand-50 ring-brand-500' : 'ring-slate-200 hover:bg-slate-50',
              )}
            >
              <input type="radio" name="nc-seq" className="mt-0.5" checked={sequence === q.key} onChange={() => setSequence(q.key)} />
              <span>
                <span className="block font-medium text-slate-900">{q.name}</span>
                <span className="text-slate-500">{q.description}</span>
              </span>
            </label>
          ))}
        </div>
        <p className="mt-2 text-xs text-slate-500">You can change every step afterwards. Replace the parts in [[double brackets]] before starting.</p>
      </fieldset>
    </Modal>
  );
}

// ---------------- One campaign ----------------

function CampaignView({ id, onBack }: { id: string; onBack: () => void }) {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = usePageSize();
  const [status, setStatus] = useState<EnrollmentStatus | ''>('');
  const { data: c, isLoading, error } = useGetCampaignQuery({ id, page, pageSize, status }, { pollingInterval: 20_000 });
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
            {stepSummary(c.steps)}
            {c.startedAt ? ` · started ${formatDate(c.startedAt, false)}` : ''} · owner {c.owner?.name ?? '—'}
          </p>
        </div>
        {editable && (
          <div className="flex flex-wrap gap-2">
            {mailboxOk && c.status !== 'COMPLETED' && (
              <button className="btn-secondary" onClick={() => setAdding(true)}>
                <UserPlus className="h-4 w-4" /> Add contacts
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

      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
        <StatCard label="Contacts" value={s.enrolled} icon={Users} sub={`${s.active} in progress`} />
        <StatCard label="Emails sent" value={s.sent} icon={Send} />
        <StatCard label="Opened" value={pct(s.opened, s.sent)} icon={Eye} sub={`${s.opened} emails`} />
        <StatCard label="Clicked" value={pct(s.clicked, s.sent)} icon={MousePointerClick} sub={`${s.clicked} emails`} />
        <StatCard label="Replied" value={s.replied} icon={Reply} sub={`${pct(s.replied, s.enrolled)} of contacts`} />
      </div>

      <div className="grid gap-6 xl:grid-cols-5">
        <div className="xl:col-span-3">
          <CampaignEditor key={c.id + c.status} campaign={c} editable={editable} />
        </div>
        <div className="xl:col-span-2">
          <Enrollments
            campaign={c}
            editable={editable}
            canAdd={editable && mailboxOk}
            status={status}
            setStatus={(v) => {
              setStatus(v);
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
      </div>
      {adding && <AddToCampaignModal open onClose={() => setAdding(false)} campaignId={c.id} />}
    </div>
  );
}

function CampaignEditor({ campaign, editable }: { campaign: CampaignDetail; editable: boolean }) {
  const { canUseMailbox } = usePermissions();
  const { data: senders = [] } = useGetSendersQuery();
  const { data: templates = [] } = useGetTemplatesQuery();
  const [name, setName] = useState(campaign.name);
  const [senderId, setSenderId] = useState(campaign.senderId ?? '');
  const [aiBrief, setAiBrief] = useState(campaign.aiBrief ?? '');
  const initialSchedule = {
    sendDays: campaign.sendDays,
    sendFrom: campaign.sendFrom,
    sendTo: campaign.sendTo,
    timezone: campaign.timezone,
    startAt: campaign.startAt,
  };
  const [schedule, setSchedule] = useState(initialSchedule);
  const [steps, setSteps] = useState<StepDraft[]>(() => stripIds(campaign.steps));
  const [update, { isLoading: saving }] = useUpdateCampaignMutation();
  const [previewFor, setPreviewFor] = useState<number | null>(null);
  const [pickFor, setPickFor] = useState<number | null>(null);
  const [showPreviews, setShowPreviews] = useState(true);
  const running = campaign.status === 'ACTIVE';
  const stepsLocked = !editable || running || campaign.status === 'COMPLETED';
  // The list holds only mailboxes you may use; the campaign's own may be a teammate's.
  const foreign = campaign.sender && !canUseMailbox(campaign.sender.ownerId) ? campaign.sender : null;
  const usesAi = steps.some((s) => s.aiPersonalize);
  // Previews use the campaign's first contact, or a made-up person while it has none.
  const person = campaign.enrollments.data[0]?.contact ?? SAMPLE_PERSON;
  const mailbox = senders.find((s) => s.id === senderId) ?? (senderId === campaign.senderId ? campaign.sender : null);
  const sender = { name: mailbox?.fromName ?? campaign.owner?.name ?? 'Your name', email: mailbox?.fromEmail };

  const dirty = useMemo(
    () =>
      name !== campaign.name ||
      senderId !== (campaign.senderId ?? '') ||
      aiBrief !== (campaign.aiBrief ?? '') ||
      JSON.stringify(schedule) !== JSON.stringify(initialSchedule) ||
      JSON.stringify(steps) !== JSON.stringify(stripIds(campaign.steps)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [name, senderId, aiBrief, steps, schedule, campaign],
  );

  const setStep = (i: number, patch: Partial<StepDraft>) => setSteps((all) => all.map((s, j) => (j === i ? { ...s, ...patch } : s)));
  const move = (i: number, d: -1 | 1) =>
    setSteps((all) => {
      const next = [...all];
      [next[i], next[i + d]] = [next[i + d]!, next[i]!];
      return next;
    });
  const addStep = () =>
    setSteps((all) => [
      ...all,
      {
        channel: 'EMAIL',
        linkedinKind: null,
        delayDays: all.length ? 3 : 0,
        subject: 'Re: quick question, {{firstName}}',
        body: 'Hi {{firstName|there}},\n\n\n\n{{senderName}}',
        aiPersonalize: false,
      },
    ]);

  const save = async () => {
    try {
      await update({
        id: campaign.id,
        name: name.trim(),
        senderId: senderId || null,
        aiBrief: aiBrief.trim() || null,
        ...schedule,
        ...(stepsLocked ? {} : { steps }),
      }).unwrap();
      toast.success('Campaign saved');
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  let day = 0;
  return (
    <div className="card p-5">
      <div className="mb-4 flex items-center justify-between gap-2">
        <h2 className="font-semibold text-slate-900">Setup</h2>
        {editable && (
          <button className="btn-primary btn-sm" disabled={!dirty || saving} onClick={save}>
            {saving ? <Spinner /> : <Save className="h-4 w-4" />} Save changes
          </button>
        )}
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Campaign name" htmlFor="ce-name">
          <input id="ce-name" className="input" value={name} disabled={!editable} onChange={(e) => setName(e.target.value)} />
        </Field>
        <Field label="Send emails from" htmlFor="ce-sender" hint={
            foreign && senderId === foreign.id
              ? "A teammate's mailbox. To change or start this campaign, choose your own."
              : senders.length
                ? undefined
                : 'Connect a mailbox in Email setup first.'
          }>
          <select id="ce-sender" className="input" value={senderId} disabled={!editable} onChange={(e) => setSenderId(e.target.value)}>
            <option value="">Choose a mailbox…</option>
            {foreign && (
              <option value={foreign.id} disabled>
                {foreign.fromEmail} (teammate's mailbox)
              </option>
            )}
            {senders.map((s) => (
              <option key={s.id} value={s.id} disabled={!s.active}>
                {s.label} ({s.fromEmail}){!s.active ? ' – off' : ''}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="mt-4">
        <Field
          label={usesAi ? 'Brief for the AI (used by every AI step)' : 'Brief for the AI (optional)'}
          htmlFor="ce-brief"
          hint="What you sell, who it's for, the offer and the call to action. The AI only uses facts from here and the CRM."
        >
          <textarea
            id="ce-brief"
            className="input"
            rows={3}
            value={aiBrief}
            disabled={!editable}
            onChange={(e) => setAiBrief(e.target.value)}
            maxLength={5000}
          />
        </Field>
      </div>

      <h3 className="mb-2 mt-6 text-sm font-semibold text-slate-900">When to send</h3>
      <ScheduleFields value={schedule} onChange={setSchedule} disabled={!editable} />

      <div className="mb-2 mt-6 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900">Steps</h3>
        <button className="btn-ghost btn-sm" onClick={() => setShowPreviews((v) => !v)} aria-pressed={showPreviews}>
          <Eye className="h-4 w-4" /> {showPreviews ? 'Hide previews' : 'Show previews'}
        </button>
      </div>
      {running && editable && <p className="mb-3 rounded-md bg-amber-50 p-2 text-xs text-amber-800">Pause the campaign to change its steps.</p>}
      <ol className="space-y-4">
        {steps.map((step, i) => {
          day += step.delayDays;
          const isEmail = step.channel === 'EMAIL';
          return (
            <li key={i} className="rounded-lg border border-slate-200">
              <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 bg-slate-50 px-3 py-2 text-sm">
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-white text-xs font-semibold ring-1 ring-slate-200">
                  {i + 1}
                </span>
                {isEmail ? <Mail className="h-4 w-4 text-brand-700" /> : <Linkedin className="h-4 w-4 text-sky-700" />}
                <span className="font-medium">
                  {isEmail ? 'Email' : step.linkedinKind === 'CONNECT' ? 'LinkedIn connection note' : 'LinkedIn message'}
                </span>
                <span className="text-slate-500">· day {day + 1}</span>
                {!stepsLocked && (
                  <span className="ml-auto flex items-center gap-1">
                    <button className="btn-ghost btn-sm" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move step up">
                      <ArrowUp className="h-4 w-4" />
                    </button>
                    <button className="btn-ghost btn-sm" disabled={i === steps.length - 1} onClick={() => move(i, 1)} aria-label="Move step down">
                      <ArrowDown className="h-4 w-4" />
                    </button>
                    <button className="btn-ghost btn-sm" onClick={() => setSteps((all) => all.filter((_, j) => j !== i))} aria-label="Remove step">
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </span>
                )}
              </div>
              <div className="space-y-3 p-3">
                <div className="flex flex-wrap items-end gap-3">
                  <Field label={i === 0 ? 'Wait before sending' : 'Wait after previous step'} htmlFor={`st-delay-${i}`}>
                    <div className="flex items-center gap-2">
                      <input
                        id={`st-delay-${i}`}
                        type="number"
                        min={0}
                        max={90}
                        className="input w-20"
                        value={step.delayDays}
                        disabled={stepsLocked}
                        onChange={(e) => setStep(i, { delayDays: Math.max(0, Math.min(90, Number(e.target.value) || 0)) })}
                      />
                      <span className="text-sm text-slate-500">days</span>
                    </div>
                  </Field>
                  {!isEmail && (
                    <Field label="Type" htmlFor={`st-kind-${i}`}>
                      <select
                        id={`st-kind-${i}`}
                        className="input"
                        value={step.linkedinKind ?? 'MESSAGE'}
                        disabled={stepsLocked}
                        onChange={(e) => setStep(i, { linkedinKind: e.target.value as 'CONNECT' | 'MESSAGE' })}
                      >
                        <option value="CONNECT">Connection note</option>
                        <option value="MESSAGE">Message</option>
                      </select>
                    </Field>
                  )}
                  {!stepsLocked && (
                    <button type="button" className="btn-secondary" onClick={() => setPickFor(i)}>
                      <LayoutTemplate className="h-4 w-4" /> Use a template
                    </button>
                  )}
                </div>
                {isEmail && (
                  <Field label="Subject" htmlFor={`st-subject-${i}`}>
                    <input
                      id={`st-subject-${i}`}
                      className="input"
                      value={step.subject ?? ''}
                      disabled={stepsLocked}
                      placeholder={step.aiPersonalize ? 'Leave empty to let the AI write it' : ''}
                      onChange={(e) => setStep(i, { subject: e.target.value })}
                    />
                  </Field>
                )}
                <MessageEditor
                  value={step.body}
                  onChange={(v) => setStep(i, { body: v })}
                  disabled={stepsLocked}
                  rows={isEmail ? 7 : 4}
                  limit={!isEmail && step.linkedinKind === 'CONNECT' && !step.aiPersonalize ? CONNECT_NOTE_LIMIT : undefined}
                />
                {isEmail && (
                  <StepAttachments value={step.attachments ?? []} onChange={(v) => setStep(i, { attachments: v })} disabled={stepsLocked} />
                )}
                {placeholdersIn(isEmail ? step.subject : null, step.body).length > 0 && (
                  <PlaceholderNote items={placeholdersIn(isEmail ? step.subject : null, step.body)} />
                )}
                <div className="flex flex-wrap items-center gap-3">
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={step.aiPersonalize}
                      disabled={stepsLocked}
                      onChange={(e) => setStep(i, { aiPersonalize: e.target.checked })}
                    />
                    <Sparkles className="h-4 w-4 text-brand-700" /> Personalise for each contact with AI
                  </label>
                  <button className="btn-ghost btn-sm ml-auto" onClick={() => setPreviewFor(i)}>
                    <Eye className="h-4 w-4" /> Preview for a contact
                  </button>
                </div>
                {showPreviews && (
                  <div>
                    <p className="mb-1.5 text-xs text-slate-500">
                      Preview{' '}
                      {person === SAMPLE_PERSON ? 'with a made-up contact, until you add contacts' : `as ${personName(person)} will see it`}
                    </p>
                    <EmailPreview
                      channel={step.channel}
                      subject={step.subject}
                      body={step.body}
                      person={person}
                      sender={sender}
                      attachments={step.attachments}
                      ai={step.aiPersonalize}
                    />
                  </div>
                )}
                {!isEmail && (
                  <p className="text-xs text-slate-500">
                    LinkedIn steps go to the contact owner's LinkedIn queue to send by hand. Contacts without a LinkedIn link skip this step.
                  </p>
                )}
              </div>
            </li>
          );
        })}
      </ol>
      {!stepsLocked && steps.length < 10 && (
        <div className="mt-4 flex flex-wrap gap-2">
          <button className="btn-secondary btn-sm" onClick={addStep}>
            <Plus className="h-4 w-4" /> Email step
          </button>
        </div>
      )}
      <p className="mt-4 text-xs text-slate-500">
        Everyone gets the steps in order. A contact gets no more steps once they reply (or you mark them as replied), they unsubscribe, or you stop them. Every
        email includes an unsubscribe link.
      </p>
      {previewFor !== null && steps[previewFor] && (
        <PreviewModal campaignId={campaign.id} stepIndex={previewFor} step={steps[previewFor]} person={person} sender={sender} onClose={() => setPreviewFor(null)} />
      )}
      {pickFor !== null && steps[pickFor] && (
        <TemplatePicker
          channel={steps[pickFor].channel}
          templates={templates}
          person={person}
          sender={sender}
          onPick={(t) => setStep(pickFor, { body: t.body, ...(steps[pickFor]?.channel === 'EMAIL' && t.subject ? { subject: t.subject } : {}) })}
          onClose={() => setPickFor(null)}
        />
      )}
    </div>
  );
}

function PreviewModal({
  campaignId,
  stepIndex,
  step,
  person,
  sender,
  onClose,
}: {
  campaignId: string;
  stepIndex: number;
  step: StepDraft;
  /** Shown until a contact is picked. */
  person: PreviewPerson;
  sender: { name: string; email?: string | null };
  onClose: () => void;
}) {
  const [contact, setContact] = useState<{ id: string | null; label: string | null }>({ id: null, label: null });
  const [preview, { data, isLoading, reset }] = usePreviewStepMutation();
  useEffect(() => {
    if (!contact.id) return;
    reset();
    preview({ id: campaignId, contactId: contact.id, stepIndex, step })
      .unwrap()
      .catch((e) => toast.error(getErrorMessage(e)));
    // Only re-run when a different contact is picked.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contact.id]);
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`Preview step ${stepIndex + 1}`}
      description={step.aiPersonalize ? 'Pick a contact and the AI writes their version (this uses AI credits).' : 'Pick a contact to see the message with their details.'}
    >
      <div className="min-h-[24rem] space-y-4">
        <Field label="Preview for" htmlFor="pv-contact">
          <ContactPicker id="pv-contact" value={contact.id} valueLabel={contact.label} onChange={(id, label) => setContact({ id, label })} />
        </Field>
        {isLoading && (
          <p className="flex items-center gap-2 text-sm text-slate-500">
            <Spinner /> {step.aiPersonalize ? 'AI is writing…' : 'Loading…'}
          </p>
        )}
        {!isLoading && !(contact.id && data) && (
          <EmailPreview
            channel={step.channel}
            subject={step.subject}
            body={step.body}
            person={person}
            sender={sender}
            attachments={step.attachments}
            ai={step.aiPersonalize}
          />
        )}
        {contact.id && data && (
          <EmailPreview
            channel={step.channel}
            subject={data.subject}
            body={data.body}
            person={{ firstName: contact.label ?? '' }}
            sender={sender}
            attachments={step.attachments}
          />
        )}
      </div>
    </Modal>
  );
}

function Enrollments({
  campaign,
  editable,
  canAdd,
  status,
  setStatus,
  onPage,
  pageSize,
  onPageSize,
  onAdd,
}: {
  campaign: CampaignDetail;
  editable: boolean;
  canAdd: boolean;
  status: EnrollmentStatus | '';
  setStatus: (s: EnrollmentStatus | '') => void;
  onPage: (p: number) => void;
  pageSize: number;
  onPageSize: (size: number) => void;
  onAdd: () => void;
}) {
  const { canEdit } = usePermissions();
  const [setEnrollment] = useSetEnrollmentStatusMutation();
  const [remove] = useRemoveEnrollmentMutation();
  const { data, meta } = campaign.enrollments;
  const total = campaign.steps.length;
  const act = async (p: Promise<unknown>) => {
    try {
      await p;
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };
  return (
    <div className="card overflow-hidden">
      <div className="flex items-center justify-between gap-2 border-b border-slate-100 p-4">
        <h2 className="font-semibold text-slate-900">Contacts</h2>
        <select className="input w-auto" value={status} onChange={(e) => setStatus(e.target.value as EnrollmentStatus | '')} aria-label="Status">
          <option value="">All ({campaign.stats.enrolled})</option>
          {Object.entries(enrollmentLabels).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
      </div>
      {!data.length ? (
        <EmptyState
          icon={Users}
          title={status ? 'No contacts with this status' : 'No contacts yet'}
          description={status ? undefined : 'Add contacts here, or tick them on the Contacts page and choose "Add to email campaign".'}
          action={
            !status && canAdd && campaign.status !== 'COMPLETED' ? (
              <button className="btn-primary" onClick={onAdd}>
                <UserPlus className="h-4 w-4" /> Add contacts
              </button>
            ) : undefined
          }
        />
      ) : (
        <>
          <ul className="table-scroll-box divide-y divide-slate-100">
            {data.map((e) => (
              <li key={e.id} className="p-3 text-sm">
                <div className="flex items-start gap-2">
                  <div className="min-w-0 flex-1">
                    {/* Someone assigned to a teammate after they were added stays in the campaign, without their page */}
                    {canEdit(e.contact.ownerId) ? (
                      <Link to={`/contacts/${e.contact.id}`} className="font-medium text-slate-900 hover:underline">
                        {personName(e.contact)}
                      </Link>
                    ) : (
                      <span className="font-medium text-slate-900">{personName(e.contact)}</span>
                    )}
                    <p className="truncate text-xs text-slate-500">
                      {[e.contact.email ?? 'no email', e.contact.company?.name].filter(Boolean).join(' · ')}
                    </p>
                  </div>
                  <EnrollmentBadge status={e.status} />
                </div>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
                  <span>
                    Step {Math.min(e.stepIndex + (e.status === 'ACTIVE' ? 1 : 0), total)} of {total}
                  </span>
                  {e.status === 'ACTIVE' && e.nextRunAt && campaign.status === 'ACTIVE' && <span>next {formatDue(e.nextRunAt).toLowerCase()}</span>}
                  {e.lastEmail && (
                    <span className={cn(e.lastEmail.clickedAt ? 'text-brand-700' : e.lastEmail.openedAt ? 'text-sky-700' : '')}>
                      {e.lastEmail.status === 'FAILED'
                        ? 'last email failed'
                        : e.lastEmail.clickedAt
                          ? 'clicked'
                          : e.lastEmail.openedAt
                            ? 'opened'
                            : 'not opened yet'}
                    </span>
                  )}
                  {editable && (
                    <span className="ml-auto flex gap-1">
                      {e.status === 'ACTIVE' || e.status === 'COMPLETED' ? (
                        <>
                          <button
                            className="btn-ghost btn-sm"
                            onClick={() => act(setEnrollment({ id: campaign.id, enrollmentId: e.id, status: 'REPLIED' }).unwrap())}
                          >
                            <Reply className="h-3.5 w-3.5" /> Replied
                          </button>
                          {e.status === 'ACTIVE' && (
                            <button
                              className="btn-ghost btn-sm"
                              onClick={() => act(setEnrollment({ id: campaign.id, enrollmentId: e.id, status: 'STOPPED' }).unwrap())}
                            >
                              Stop
                            </button>
                          )}
                        </>
                      ) : (
                        e.status !== 'UNSUBSCRIBED' && (
                          <button
                            className="btn-ghost btn-sm"
                            onClick={() => act(setEnrollment({ id: campaign.id, enrollmentId: e.id, status: 'ACTIVE' }).unwrap())}
                          >
                            Resume
                          </button>
                        )
                      )}
                      <button
                        className="btn-ghost btn-sm"
                        aria-label="Remove from campaign"
                        onClick={() => act(remove({ id: campaign.id, enrollmentId: e.id }).unwrap())}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </span>
                  )}
                </div>
                {e.lastError && <p className="mt-1 text-xs text-amber-700">{e.lastError}</p>}
              </li>
            ))}
          </ul>
          <Pagination meta={meta} onPage={onPage} pageSize={pageSize} onPageSize={onPageSize} />
        </>
      )}
    </div>
  );
}
