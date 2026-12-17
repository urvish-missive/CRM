import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, CalendarClock, ChevronDown, Power, Save, Search, Send, Sparkles, Users, Zap } from 'lucide-react';
import { toast } from 'sonner';
import { EmailEditor, STARTER_HTML } from '@/components/EmailEditor';
import { SendTestButton } from '@/components/SendTestButton';
import { Field, Modal, PageLoader, Spinner } from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { cn, formatDelay, formatNumber, getErrorMessage, toLocalInputValue } from '@/lib/utils';
import type { AttachmentRef, CampaignInput, TriggerType } from '@/types';
import { AttachmentsField } from '@/features/attachments/AttachmentsField';
import { useGetListsQuery } from '@/features/lists/listsApi';
import { useGetContactsQuery, useGetTagsQuery } from '@/features/contacts/contactsApi';
import { useGetTemplatesQuery } from '@/features/templates/templatesApi';
import { SenderSelect } from '@/features/senders/SenderSelect';
import { AiGenerateModal } from '@/features/ai/AiGenerateModal';
import { describeInterval, formatDuration, PacingField } from './PacingField';
import { TRIGGER_OPTIONS } from './trigger';
import {
  useCampaignActionMutation,
  useCreateCampaignMutation,
  useGetCampaignQuery,
  useScheduleCampaignMutation,
  useSendCampaignTestMutation,
  useUpdateCampaignMutation,
} from './campaignsApi';

type Mode = 'once' | 'automatic';
type AudienceMode = 'list' | 'people';
type DelayUnit = 'minutes' | 'hours' | 'days';
const UNIT_MINUTES: Record<DelayUnit, number> = { minutes: 1, hours: 60, days: 1440 };

const unitFor = (minutes: number): DelayUnit =>
  minutes > 0 && minutes % 1440 === 0 ? 'days' : minutes > 0 && minutes % 60 === 0 ? 'hours' : minutes > 0 ? 'minutes' : 'days';

const empty = {
  name: '',
  subject: '',
  previewText: '',
  html: STARTER_HTML,
  fromName: '',
  fromEmail: '',
  listId: '',
  templateId: '',
  senderId: '',
  sendIntervalSeconds: 0,
  triggerType: 'LIST_JOINED' as TriggerType,
  triggerValue: '',
  delayMinutes: 0,
};

const MODES = [
  { value: 'once', icon: Send, title: 'Send once', text: 'To everyone on a list, now or at a time you pick.' },
  { value: 'automatic', icon: Zap, title: 'Send automatically', text: 'To each person when they join a list, get a tag, or are added.' },
] as const;

export default function CampaignEditorPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data: campaign, isLoading } = useGetCampaignQuery(id ?? '', { skip: !id });
  const { data: lists = [] } = useGetListsQuery();
  const { data: tags = [] } = useGetTagsQuery();
  const { data: templates = [] } = useGetTemplatesQuery();
  const [create, { isLoading: creating }] = useCreateCampaignMutation();
  const [update, { isLoading: updating }] = useUpdateCampaignMutation();
  const [action, { isLoading: acting }] = useCampaignActionMutation();
  const [schedule, { isLoading: scheduling }] = useScheduleCampaignMutation();
  const [sendTest] = useSendCampaignTestMutation();

  const [mode, setMode] = useState<Mode>('once');
  const [audienceMode, setAudienceMode] = useState<AudienceMode>('list');
  const [form, setForm] = useState(empty);
  const [recipientIds, setRecipientIds] = useState<string[]>([]);
  const [peopleSearch, setPeopleSearch] = useState('');
  const debouncedPeopleSearch = useDebounce(peopleSearch);
  const { data: contactsPage, isFetching: loadingContacts } = useGetContactsQuery(
    { page: 1, pageSize: 100, status: 'SUBSCRIBED', search: debouncedPeopleSearch },
    { skip: mode === 'automatic' || audienceMode !== 'people' },
  );
  const [delayUnit, setDelayUnit] = useState<DelayUnit>('days');
  const [attachments, setAttachments] = useState<AttachmentRef[]>([]);
  const [dirty, setDirty] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [confirmSend, setConfirmSend] = useState(false);
  const [scheduleOpen, setScheduleOpen] = useState(false);
  const [scheduledAt, setScheduledAt] = useState('');
  const [aiOpen, setAiOpen] = useState(false);

  useEffect(() => {
    if (!campaign) return;
    if (!['DRAFT', 'SCHEDULED', 'PAUSED'].includes(campaign.status)) {
      navigate(`/campaigns/${campaign.id}`, { replace: true });
      return;
    }
    setMode(campaign.triggerType ? 'automatic' : 'once');
    setAudienceMode(!campaign.listId && (campaign.recipients?.length ?? 0) > 0 ? 'people' : 'list');
    setRecipientIds(campaign.recipients?.map((r) => r.id) ?? []);
    setForm({
      name: campaign.name,
      subject: campaign.subject,
      previewText: campaign.previewText ?? '',
      html: campaign.html ?? '',
      fromName: campaign.fromName ?? '',
      fromEmail: campaign.fromEmail ?? '',
      listId: campaign.listId ?? '',
      templateId: campaign.templateId ?? '',
      senderId: campaign.senderId ?? '',
      sendIntervalSeconds: campaign.sendIntervalSeconds ?? 0,
      triggerType: campaign.triggerType ?? 'LIST_JOINED',
      triggerValue: campaign.triggerValue ?? '',
      delayMinutes: campaign.delayMinutes ?? 0,
    });
    setDelayUnit(unitFor(campaign.delayMinutes ?? 0));
    setAttachments(campaign.attachments ?? []);
    // Open the extra options straight away if any of them are in use.
    setMoreOpen(Boolean(campaign.previewText || campaign.fromName || campaign.fromEmail));
    setDirty(false);
  }, [campaign, navigate]);

  const set = <K extends keyof typeof form>(key: K, value: (typeof form)[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setDirty(true);
  };

  const loadTemplate = (templateId: string) => {
    const t = templates.find((x) => x.id === templateId);
    if (!t) return set('templateId', '');
    if (form.html !== STARTER_HTML && form.html.trim() && !confirm('Replace the current content with this template?')) return;
    setForm((f) => ({ ...f, templateId, html: t.html, subject: f.subject || t.subject }));
    // Bring the template's files along, without duplicates.
    if (t.attachments?.length) setAttachments((cur) => [...cur, ...t.attachments!.filter((a) => !cur.some((c) => c.id === a.id))]);
    setDirty(true);
  };

  const automatic = mode === 'automatic';
  // A campaign that has started keeps its type.
  const modeLocked = Boolean(campaign && campaign.status !== 'DRAFT');

  const payload = (): CampaignInput => ({
    name: form.name,
    subject: form.subject,
    html: form.html,
    previewText: form.previewText || null,
    fromName: form.fromName || null,
    fromEmail: form.fromEmail || null,
    templateId: form.templateId || null,
    senderId: form.senderId || null,
    listId: automatic || audienceMode !== 'list' ? null : form.listId || null,
    recipientIds: automatic ? [] : audienceMode === 'people' ? recipientIds : [],
    sendIntervalSeconds: automatic ? 0 : form.sendIntervalSeconds,
    triggerType: automatic ? form.triggerType : null,
    triggerValue: automatic && form.triggerType !== 'CONTACT_CREATED' ? form.triggerValue || null : null,
    delayMinutes: automatic ? form.delayMinutes : 0,
    attachmentIds: attachments.map((a) => a.id),
  });

  /** Saves and returns the campaign id. */
  const save = async (silent = false): Promise<string | null> => {
    if (!form.name.trim()) {
      toast.error('Give the campaign a name');
      return null;
    }
    try {
      if (id) {
        await update({ id, ...payload() }).unwrap();
        if (!silent) toast.success('Saved');
        setDirty(false);
        return id;
      }
      const c = await create(payload()).unwrap();
      if (!silent) toast.success('Saved as a draft');
      setDirty(false);
      navigate(`/campaigns/${c.id}/edit`, { replace: true });
      return c.id;
    } catch (err) {
      toast.error(getErrorMessage(err));
      return null;
    }
  };

  const start = async (kind: 'send' | 'activate') => {
    const cid = await save(true);
    if (!cid) return;
    try {
      const paused = campaign?.status === 'PAUSED';
      await action({ id: cid, action: kind === 'activate' && paused ? 'resume' : kind }).unwrap();
      toast.success(kind === 'send' ? 'Campaign is sending' : 'Campaign is live. New people will get it automatically.');
      navigate(`/campaigns/${cid}`);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setConfirmSend(false);
    }
  };

  const doSchedule = async () => {
    const cid = await save(true);
    if (!cid || !scheduledAt) return;
    try {
      await schedule({ id: cid, scheduledAt: new Date(scheduledAt).toISOString() }).unwrap();
      toast.success('Campaign scheduled');
      navigate(`/campaigns/${cid}`);
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  if (id && isLoading) return <PageLoader />;
  const selectedList = lists.find((l) => l.id === form.listId);
  const availableContacts = contactsPage?.data ?? [];
  const recipientCount = audienceMode === 'people' ? recipientIds.length : selectedList?.subscribedCount;
  const toggleRecipient = (contactId: string) => {
    setRecipientIds((cur) => (cur.includes(contactId) ? cur.filter((x) => x !== contactId) : [...cur, contactId]));
    setDirty(true);
  };
  const busy = creating || updating;
  const delayAmount = form.delayMinutes / UNIT_MINUTES[delayUnit];

  return (
    <>
      <Link to="/campaigns" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900">
        <ArrowLeft className="h-4 w-4" /> Campaigns
      </Link>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{id ? 'Edit campaign' : 'New campaign'}</h1>
        <div className="flex flex-wrap gap-2">
          {id && <SendTestButton disabled={dirty} onSend={(to) => sendTest({ id, to }).unwrap()} />}
          <button className="btn-secondary" onClick={() => save()} disabled={busy}>
            {busy ? <Spinner /> : <Save className="h-4 w-4" />} Save
          </button>
          {automatic ? (
            <button className="btn-primary" onClick={() => start('activate')} disabled={busy || acting}>
              {acting ? <Spinner /> : <Power className="h-4 w-4" />} Turn on
            </button>
          ) : (
            <>
              <button
                className="btn-secondary"
                onClick={() => {
                  setScheduledAt(toLocalInputValue(new Date(Date.now() + 60 * 60 * 1000)));
                  setScheduleOpen(true);
                }}
              >
                <CalendarClock className="h-4 w-4" /> Schedule
              </button>
              <button className="btn-primary" onClick={() => setConfirmSend(true)}>
                <Send className="h-4 w-4" /> Send now
              </button>
            </>
          )}
        </div>
      </div>

      <div className="card mb-4 grid gap-4 p-5 md:grid-cols-2">
        <Field label="Campaign name" hint="Only you see this">
          <input className="input" value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="Welcome email" />
        </Field>
        <Field label="Subject line" hint="Merge tags work here, e.g. Hi {{firstName}}!">
          <input className="input" value={form.subject} onChange={(e) => set('subject', e.target.value)} />
        </Field>
      </div>

      <div className="card mb-4 space-y-4 p-5">
        <p className="label !mb-0">Who gets it and when</p>
        <div className="grid gap-2 sm:grid-cols-2">
          {MODES.map((o) => (
            <button
              key={o.value}
              type="button"
              disabled={modeLocked && mode !== o.value}
              onClick={() => {
                setMode(o.value);
                setDirty(true);
              }}
              className={cn(
                'flex items-start gap-3 rounded-lg border p-3 text-left transition disabled:cursor-not-allowed disabled:opacity-50',
                mode === o.value ? 'border-brand-600 bg-brand-50 ring-1 ring-brand-600' : 'border-slate-200 hover:border-slate-300',
              )}
            >
              <o.icon className="mt-0.5 h-4 w-4 text-brand-700" />
              <span>
                <span className="block text-sm font-medium text-slate-900">{o.title}</span>
                <span className="block text-xs text-slate-500">{o.text}</span>
              </span>
            </button>
          ))}
        </div>

        {automatic ? (
          <>
            <div className="grid gap-4 md:grid-cols-3">
              <Field label="Send when">
                <select
                  className="input"
                  value={form.triggerType}
                  onChange={(e) => {
                    setForm((f) => ({ ...f, triggerType: e.target.value as TriggerType, triggerValue: '' }));
                    setDirty(true);
                  }}
                >
                  {TRIGGER_OPTIONS.map((t) => (
                    <option key={t.value} value={t.value}>
                      {t.label}
                    </option>
                  ))}
                </select>
              </Field>
              {form.triggerType === 'LIST_JOINED' && (
                <Field label="List">
                  <select className="input" value={form.triggerValue} onChange={(e) => set('triggerValue', e.target.value)}>
                    <option value="">Choose a list…</option>
                    {lists.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              {form.triggerType === 'TAG_ADDED' && (
                <Field label="Tag" hint={tags.length ? undefined : 'Tags appear here once you tag a contact.'}>
                  <select className="input" value={form.triggerValue} onChange={(e) => set('triggerValue', e.target.value)}>
                    <option value="">Choose a tag…</option>
                    {tags.map((t) => (
                      <option key={t.id} value={t.id}>
                        {t.name}
                      </option>
                    ))}
                  </select>
                </Field>
              )}
              <Field label="Wait before sending" hint={form.delayMinutes ? `Sends ${formatDelay(form.delayMinutes)} later` : 'Sends right away'}>
                <div className="flex gap-2">
                  <input
                    type="number"
                    min={0}
                    className="input w-24"
                    value={delayAmount}
                    onChange={(e) =>
                      set('delayMinutes', Math.max(0, Math.round((Number(e.target.value) || 0) * UNIT_MINUTES[delayUnit])))
                    }
                  />
                  <select
                    className="input"
                    value={delayUnit}
                    onChange={(e) => {
                      const unit = e.target.value as DelayUnit;
                      setDelayUnit(unit);
                      set('delayMinutes', Math.round(delayAmount * UNIT_MINUTES[unit]));
                    }}
                  >
                    <option value="minutes">minutes</option>
                    <option value="hours">hours</option>
                    <option value="days">days</option>
                  </select>
                </div>
              </Field>
            </div>
            <p className="text-xs text-slate-500">
              Each person gets this email once, starting from when you turn it on. People already on the list are not emailed.
              For a series, make one automatic campaign per email with a different wait (for example 0, 2 and 7 days).
            </p>
          </>
        ) : (
          <>
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setAudienceMode('list');
                    setDirty(true);
                  }}
                  className={cn(
                    'rounded-lg border px-3 py-1.5 text-sm font-medium transition',
                    audienceMode === 'list'
                      ? 'border-brand-600 bg-brand-50 text-brand-800 ring-1 ring-brand-600'
                      : 'border-slate-200 text-slate-600 hover:border-slate-300',
                  )}
                >
                  Send to a list
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAudienceMode('people');
                    setDirty(true);
                  }}
                  className={cn(
                    'inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-sm font-medium transition',
                    audienceMode === 'people'
                      ? 'border-brand-600 bg-brand-50 text-brand-800 ring-1 ring-brand-600'
                      : 'border-slate-200 text-slate-600 hover:border-slate-300',
                  )}
                >
                  <Users className="h-3.5 w-3.5" />
                  Choose people{recipientIds.length > 0 ? ` (${recipientIds.length})` : ''}
                </button>
              </div>

              {audienceMode === 'list' ? (
                <Field
                  label="Send to list"
                  hint={
                    selectedList
                      ? `${formatNumber(selectedList.subscribedCount)} subscribed people`
                      : lists.length === 0
                        ? 'No lists yet — create one in Lists or switch to "Choose people".'
                        : undefined
                  }
                >
                  <select className="input md:max-w-md" value={form.listId} onChange={(e) => set('listId', e.target.value)}>
                    <option value="">Choose a list…</option>
                    {lists.map((l) => (
                      <option key={l.id} value={l.id}>
                        {l.name} ({formatNumber(l.subscribedCount)})
                      </option>
                    ))}
                  </select>
                </Field>
              ) : (
                <div className="space-y-2 rounded-lg border border-slate-200 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="relative flex-1 min-w-[200px]">
                      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        className="input pl-9"
                        placeholder="Search subscribed people by name or email…"
                        value={peopleSearch}
                        onChange={(e) => setPeopleSearch(e.target.value)}
                      />
                    </div>
                    <div className="flex items-center gap-2 text-xs">
                      <span className="font-medium text-slate-600">{formatNumber(recipientIds.length)} selected</span>
                      {availableContacts.length > 0 && (
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          onClick={() => {
                            const shownIds = availableContacts.map((c) => c.id);
                            setRecipientIds((cur) => [...new Set([...cur, ...shownIds])]);
                            setDirty(true);
                          }}
                        >
                          Select all shown
                        </button>
                      )}
                      {recipientIds.length > 0 && (
                        <button
                          type="button"
                          className="btn-ghost btn-sm text-slate-500"
                          onClick={() => {
                            setRecipientIds([]);
                            setDirty(true);
                          }}
                        >
                          Clear
                        </button>
                      )}
                    </div>
                  </div>

                  {loadingContacts && availableContacts.length === 0 ? (
                    <div className="flex items-center gap-2 py-4 text-sm text-slate-500">
                      <Spinner /> Loading people…
                    </div>
                  ) : availableContacts.length === 0 ? (
                    <p className="py-4 text-sm text-slate-500">
                      {peopleSearch ? (
                        'No subscribed people match that search.'
                      ) : (
                        <>
                          No subscribed contacts yet.{' '}
                          <Link to="/contacts" className="font-medium text-brand-700 hover:underline">
                            Add or import contacts
                          </Link>
                          .
                        </>
                      )}
                    </p>
                  ) : (
                    <ul className="max-h-60 divide-y divide-slate-100 overflow-y-auto rounded-md border border-slate-100">
                      {availableContacts.map((person) => {
                        const checked = recipientIds.includes(person.id);
                        const fullName = [person.firstName, person.lastName].filter(Boolean).join(' ');
                        return (
                          <li key={person.id}>
                            <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-slate-50">
                              <input
                                type="checkbox"
                                className="h-4 w-4 rounded border-slate-300 text-brand-600 focus:ring-brand-500"
                                checked={checked}
                                onChange={() => toggleRecipient(person.id)}
                              />
                              <span className="min-w-0 flex-1">
                                <span className="block truncate font-medium text-slate-800">
                                  {fullName || person.email}
                                </span>
                                {fullName && (
                                  <span className="block truncate text-xs text-slate-500">
                                    {person.email}
                                    {person.company ? ` · ${person.company}` : ''}
                                  </span>
                                )}
                                {!fullName && person.company && (
                                  <span className="block truncate text-xs text-slate-500">{person.company}</span>
                                )}
                              </span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                  )}
                  {(contactsPage?.meta.total ?? 0) > availableContacts.length && (
                    <p className="text-xs text-slate-500">
                      Showing {availableContacts.length} of {formatNumber(contactsPage?.meta.total ?? 0)} subscribed people — use search to find others.
                    </p>
                  )}
                </div>
              )}
            </div>
            <PacingField
              bare
              value={form.sendIntervalSeconds}
              onChange={(v) => set('sendIntervalSeconds', v)}
              recipients={recipientCount}
            />
          </>
        )}
      </div>

      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-700">Email</h2>
        <div className="flex items-center gap-2">
          <select
            className="input h-8 w-auto py-0 text-sm"
            value={form.templateId}
            onChange={(e) => loadTemplate(e.target.value)}
            aria-label="Start from a template"
          >
            <option value="">Start from a template…</option>
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
          <button type="button" className="btn-secondary btn-sm" onClick={() => setAiOpen(true)}>
            <Sparkles className="h-3.5 w-3.5 text-violet-600" /> Write with AI
          </button>
        </div>
      </div>
      <EmailEditor
        html={form.html}
        subject={form.subject}
        previewText={form.previewText}
        senderId={form.senderId || null}
        fromName={form.fromName || null}
        fromEmail={form.fromEmail || null}
        onChange={(v) => set('html', v)}
      />

      <div className="mt-4">
        <AttachmentsField
          value={attachments}
          onChange={(next) => {
            setAttachments(next);
            setDirty(true);
          }}
        />
      </div>

      {/* Rarely needed settings stay out of the way. */}
      <div className="card mt-4">
        <button
          type="button"
          className="flex w-full items-center justify-between px-5 py-3 text-left text-sm font-medium text-slate-700"
          onClick={() => setMoreOpen((v) => !v)}
          aria-expanded={moreOpen}
        >
          More options: sender and preview text
          <ChevronDown className={cn('h-4 w-4 text-slate-400 transition', moreOpen && 'rotate-180')} />
        </button>
        {moreOpen && (
          <div className="grid gap-4 border-t border-slate-100 p-5 md:grid-cols-2">
            <Field label="Send from" htmlFor="sender">
              <SenderSelect id="sender" value={form.senderId} onChange={(v) => set('senderId', v ?? '')} />
            </Field>
            <Field label="Preview text" hint="Shown after the subject in most inboxes">
              <input className="input" value={form.previewText} onChange={(e) => set('previewText', e.target.value)} />
            </Field>
            <Field label="From name" hint="Optional. Leave blank to use the sender's name">
              <input className="input" value={form.fromName} onChange={(e) => set('fromName', e.target.value)} />
            </Field>
            <Field label="From email" hint="Optional. Must be an address your sender may send as">
              <input type="email" className="input" value={form.fromEmail} onChange={(e) => set('fromEmail', e.target.value)} />
            </Field>
          </div>
        )}
      </div>

      <AiGenerateModal
        open={aiOpen}
        onClose={() => setAiOpen(false)}
        useLabel="Use in campaign"
        onUse={(d) => {
          setForm((f) => ({ ...f, html: d.html, subject: d.subject, previewText: d.previewText, name: f.name || d.name }));
          setDirty(true);
          toast.success('AI draft added. Review it, then save.');
        }}
      />

      <Modal
        open={confirmSend}
        onClose={() => setConfirmSend(false)}
        title="Send this campaign now?"
        size="sm"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setConfirmSend(false)}>
              Cancel
            </button>
            <button className="btn-primary" onClick={() => start('send')} disabled={acting || busy}>
              {(acting || busy) && <Spinner />} Send now
            </button>
          </>
        }
      >
        <p className="text-sm text-slate-600">
          “{form.subject || 'No subject'}” will go to{' '}
          <strong>
            {audienceMode === 'people'
              ? recipientIds.length > 0
                ? `${formatNumber(recipientIds.length)} selected ${recipientIds.length === 1 ? 'person' : 'people'}`
                : 'no people (select at least one first)'
              : selectedList
                ? `${formatNumber(selectedList.subscribedCount)} people on ${selectedList.name}`
                : 'no list (choose one first)'}
          </strong>
          . Sending can be paused but not undone.
        </p>
        {form.sendIntervalSeconds > 0 && Boolean(recipientCount) && (
          <p className="mt-2 text-sm text-slate-600">
            One by one: {describeInterval(form.sendIntervalSeconds)}, finishing in about{' '}
            <strong>{formatDuration(Math.max(0, (recipientCount ?? 0) - 1) * form.sendIntervalSeconds)}</strong>.
          </p>
        )}
      </Modal>

      <Modal
        open={scheduleOpen}
        onClose={() => setScheduleOpen(false)}
        title="Schedule campaign"
        size="sm"
        footer={
          <>
            <button className="btn-secondary" onClick={() => setScheduleOpen(false)}>
              Cancel
            </button>
            <button className="btn-primary" onClick={doSchedule} disabled={scheduling || busy || !scheduledAt}>
              {(scheduling || busy) && <Spinner />} Schedule
            </button>
          </>
        }
      >
        <Field label="Send at" hint={`Your timezone: ${Intl.DateTimeFormat().resolvedOptions().timeZone}`}>
          <input
            type="datetime-local"
            className="input"
            value={scheduledAt}
            min={toLocalInputValue(new Date())}
            onChange={(e) => setScheduledAt(e.target.value)}
          />
        </Field>
      </Modal>
    </>
  );
}
