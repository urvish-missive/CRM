import { useState } from 'react';
import { Linkedin, Mail, Plus, Save, Trash2 } from 'lucide-react';
import { Field } from '@/components/ui';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import type { CampaignStep, MessageTemplate } from '@/types';
import { useGetTemplatesQuery } from './emailApi';
import { EmailPreview, SAMPLE_PERSON, type PreviewPerson } from './EmailPreview';
import { MessageEditor, emailName } from './outreach';
import { StepAttachments } from './StepAttachments';
import { placeholdersIn, templateLibrary } from './templateLibrary';
import { PlaceholderNote, ReadyMadeOptions, TemplateFormModal } from './TemplateFormModal';

export type EmailDraft = Omit<CampaignStep, 'id'>;

/** CampaignStep.delayDays of a follow-up that waits until someone presses "Send". */
export const SEND_BY_HAND = -1;
export const MAX_EMAILS = 10;

export const newEmail = (delayDays: number): EmailDraft => ({ channel: 'EMAIL', linkedinKind: null, delayDays, subject: '', body: '', attachments: [] });
export const toDrafts = (steps: CampaignStep[]): EmailDraft[] =>
  steps.map((s) => ({ channel: s.channel, linkedinKind: s.linkedinKind, delayDays: s.delayDays, subject: s.subject, body: s.body, attachments: s.attachments ?? [] }));
export const isComplete = (e: EmailDraft) =>
  Boolean(e.body.trim()) && (e.channel !== 'EMAIL' || Boolean(e.subject?.trim())) && !placeholdersIn(e.subject, e.body).length;

/** The first email and its follow-ups, each with its own template. */
export function EmailsEditor({
  emails,
  onChange,
  sender,
  people = [],
  reached = 0,
  disabled,
}: {
  emails: EmailDraft[];
  onChange: (emails: EmailDraft[]) => void;
  sender: { name: string; email?: string | null };
  /** People to show the preview for. */
  people?: (PreviewPerson & { id: string })[];
  /** This many emails were already sent to someone, so they stay. */
  reached?: number;
  disabled?: boolean;
}) {
  const { data: templates = [] } = useGetTemplatesQuery({ channel: 'EMAIL' });
  const [personId, setPersonId] = useState('');
  const [saving, setSaving] = useState<EmailDraft | null>(null);
  const person = people.find((p) => p.id === personId) ?? people[0] ?? SAMPLE_PERSON;
  const set = (i: number, patch: Partial<EmailDraft>) => onChange(emails.map((e, j) => (j === i ? { ...e, ...patch } : e)));

  return (
    <div>
      {people.length > 0 && (
        <label className="mb-3 flex items-center justify-end gap-2 text-sm text-slate-500">
          Preview as
          <select className="input w-auto max-w-[14rem] py-1" value={person === SAMPLE_PERSON ? '' : (person as { id: string }).id} onChange={(e) => setPersonId(e.target.value)}>
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {[p.firstName, p.lastName].filter(Boolean).join(' ')}
              </option>
            ))}
          </select>
        </label>
      )}
      <ol className="space-y-4">
        {emails.map((email, i) => (
          <li key={i} className="overflow-hidden rounded-lg border border-slate-200">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-slate-100 bg-slate-50 px-4 py-2.5 text-sm">
              {email.channel === 'EMAIL' ? <Mail className="h-4 w-4 text-brand-700" /> : <Linkedin className="h-4 w-4 text-sky-700" />}
              <span className="font-semibold text-slate-900">
                {emailName(i)}
                {email.channel === 'LINKEDIN' && ' (LinkedIn message, sent by hand)'}
              </span>
              {i > 0 && <When index={i} value={email.delayDays} disabled={disabled} onChange={(delayDays) => set(i, { delayDays })} />}
              {!disabled && i > 0 && i >= reached && (
                <button className="btn-ghost btn-sm ml-auto text-red-600" onClick={() => onChange(emails.filter((_, j) => j !== i))} aria-label={`Remove ${emailName(i)}`} title="Remove">
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </div>
            <div className="grid gap-5 p-4 xl:grid-cols-2">
              <div className="space-y-3">
                {email.channel === 'EMAIL' && (
                  <>
                    {!disabled && <TemplateSelect index={i} email={email} templates={templates} onPick={(t) => set(i, t)} />}
                    <Field label="Subject" htmlFor={`em-subject-${i}`}>
                      <input id={`em-subject-${i}`} className="input" maxLength={255} value={email.subject ?? ''} disabled={disabled} onChange={(e) => set(i, { subject: e.target.value })} />
                    </Field>
                  </>
                )}
                <Field label="Message" htmlFor={`em-body-${i}`}>
                  <MessageEditor id={`em-body-${i}`} value={email.body} onChange={(body) => set(i, { body })} disabled={disabled} rows={9} />
                </Field>
                {placeholdersIn(email.subject, email.body).length > 0 && <PlaceholderNote items={placeholdersIn(email.subject, email.body)} />}
                {email.channel === 'EMAIL' && (
                  <>
                    <StepAttachments value={email.attachments ?? []} onChange={(attachments) => set(i, { attachments })} disabled={disabled} />
                    {!disabled && email.body.trim() && !matching(email, templates) && (
                      <button type="button" className="btn-ghost btn-sm" onClick={() => setSaving(email)}>
                        <Save className="h-4 w-4" /> Save as a template
                      </button>
                    )}
                  </>
                )}
              </div>
              <div>
                <p className="mb-1.5 text-sm font-medium text-slate-700">Preview</p>
                <EmailPreview channel={email.channel} subject={email.subject} body={email.body} person={person} sender={sender} attachments={email.attachments} />
              </div>
            </div>
          </li>
        ))}
      </ol>
      {!disabled && emails.length < MAX_EMAILS && (
        <button type="button" className="btn-secondary mt-4" onClick={() => onChange([...emails, newEmail(emails.length ? 3 : 0)])}>
          <Plus className="h-4 w-4" /> {emails.length ? `Add follow-up ${emails.length}` : 'Write the first email'}
        </button>
      )}
      {saving && <TemplateFormModal text={saving} onClose={() => setSaving(null)} />}
    </div>
  );
}

/** When a follow-up goes out: some days after the email before it, or by hand. Never to people who replied. */
function When({ index, value, onChange, disabled }: { index: number; value: number; onChange: (v: number) => void; disabled?: boolean }) {
  const byHand = value < 0;
  return (
    <span className="flex flex-wrap items-center gap-2 text-slate-600">
      <select
        className="input w-auto py-1"
        aria-label={`When to send ${emailName(index)}`}
        value={byHand ? 'hand' : 'auto'}
        disabled={disabled}
        onChange={(e) => onChange(e.target.value === 'hand' ? SEND_BY_HAND : 3)}
      >
        <option value="auto">Send automatically</option>
        <option value="hand">I send it myself</option>
      </select>
      {byHand ? (
        'from the People list, if there is no reply'
      ) : (
        <>
          after
          <input
            type="number"
            min={0}
            max={90}
            className="input w-16 py-1"
            aria-label="Days to wait"
            value={value}
            disabled={disabled}
            onChange={(e) => onChange(Math.max(0, Math.min(90, Number(e.target.value) || 0)))}
          />
          days, if there is no reply
        </>
      )}
    </span>
  );
}

const same = (e: EmailDraft, t: { subject: string | null; body: string }) => (e.subject ?? '') === (t.subject ?? '') && e.body === t.body;

/** The template an email's text still is, as a value of the dropdown. */
function matching(email: EmailDraft, templates: MessageTemplate[]) {
  const mine = templates.find((t) => same(email, t));
  if (mine) return mine.id;
  const ready = templateLibrary.find((t) => same(email, t));
  return ready ? `lib:${ready.key}` : '';
}

function TemplateSelect({
  index,
  email,
  templates,
  onPick,
}: {
  index: number;
  email: EmailDraft;
  templates: MessageTemplate[];
  onPick: (t: { subject: string | null; body: string }) => void;
}) {
  const current = matching(email, templates);
  const pick = async (value: string) => {
    const t = value.startsWith('lib:') ? templateLibrary.find((x) => x.key === value.slice(4)) : templates.find((x) => x.id === value);
    const own = !current && Boolean(email.body.trim());
    if (own && !(await confirmDialog({ title: 'Replace your text?', message: `The subject and message of ${emailName(index).toLowerCase()} are replaced.`, confirmLabel: 'Replace' }))) return;
    onPick(t ? { subject: t.subject, body: t.body } : { subject: '', body: '' });
  };
  return (
    <Field label="Template" htmlFor={`em-template-${index}`}>
      <select id={`em-template-${index}`} className="input" value={current} onChange={(e) => void pick(e.target.value)}>
        <option value="">{email.body.trim() ? 'My own text' : 'Choose a template, or write below'}</option>
        {templates.length > 0 && (
          <optgroup label="Your templates">
            {templates.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </optgroup>
        )}
        <ReadyMadeOptions prefix="lib:" />
      </select>
    </Field>
  );
}
