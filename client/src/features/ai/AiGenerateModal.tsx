import { useState } from 'react';
import { RefreshCw, Sparkles, Wand2 } from 'lucide-react';
import { toast } from 'sonner';
import { Field, Modal, Spinner } from '@/components/ui';
import { getErrorMessage } from '@/lib/utils';
import type { AiDraft, AiGenerateInput } from '@/types';
import { useGenerateEmailMutation } from './aiApi';

const EMAIL_TYPES: { value: NonNullable<AiGenerateInput['emailType']>; label: string }[] = [
  { value: 'newsletter', label: 'Newsletter' },
  { value: 'promotion', label: 'Promotion / sale' },
  { value: 'welcome', label: 'Welcome' },
  { value: 'announcement', label: 'Announcement / launch' },
  { value: 'event', label: 'Event / webinar invite' },
  { value: 're-engagement', label: 'Re-engagement' },
  { value: 'follow-up', label: 'Follow-up' },
  { value: 'other', label: 'Other' },
];
const TONES = ['friendly', 'professional', 'enthusiastic', 'casual', 'formal', 'urgent'] as const;

const INITIAL: Required<AiGenerateInput> = {
  topic: '',
  description: '',
  emailType: 'newsletter',
  tone: 'friendly',
  length: 'medium',
  audience: '',
  brandName: '',
  brandColor: '#0f766e',
  ctaText: '',
  ctaUrl: '',
};

/**
 * Describe an email (topic + details) and Claude writes the copy and the responsive HTML.
 * `onUse` receives the draft; the caller decides whether it becomes a template or campaign content.
 */
export function AiGenerateModal({
  open,
  onClose,
  onUse,
  useLabel = 'Use this email',
}: {
  open: boolean;
  onClose: () => void;
  onUse: (draft: AiDraft) => void | Promise<void>;
  useLabel?: string;
}) {
  const [form, setForm] = useState(INITIAL);
  const [generate, { data: draft, isLoading, reset }] = useGenerateEmailMutation();
  const [using, setUsing] = useState(false);
  const set = <K extends keyof typeof form>(k: K, v: (typeof form)[K]) => setForm((f) => ({ ...f, [k]: v }));

  const run = async () => {
    if (form.topic.trim().length < 3) return toast.error('Describe the topic in a few words');
    try {
      await generate(form).unwrap();
    } catch (err) {
      toast.error(getErrorMessage(err, 'AI generation failed'), { duration: 12000 });
    }
  };

  const use = async () => {
    if (!draft) return;
    setUsing(true);
    try {
      await onUse(draft);
      reset();
      onClose();
    } finally {
      setUsing(false);
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="xl"
      title="Write an email with AI"
      description="Describe what you want to say. AI writes the subject, copy and a mobile-friendly HTML layout."
      footer={
        draft ? (
          <>
            <button className="btn-secondary" onClick={() => reset()} disabled={isLoading}>
              Edit brief
            </button>
            <button className="btn-secondary" onClick={run} disabled={isLoading}>
              {isLoading ? <Spinner /> : <RefreshCw className="h-4 w-4" />} Regenerate
            </button>
            <button className="btn-primary" onClick={use} disabled={isLoading || using}>
              {using && <Spinner />} {useLabel}
            </button>
          </>
        ) : (
          <>
            <button className="btn-secondary" onClick={onClose}>
              Cancel
            </button>
            <button className="btn-primary" onClick={run} disabled={isLoading}>
              {isLoading ? <Spinner /> : <Wand2 className="h-4 w-4" />} {isLoading ? 'Writing… (up to a minute)' : 'Generate email'}
            </button>
          </>
        )
      }
    >
      {draft ? (
        <div className="space-y-3">
          <div className="rounded-lg border border-slate-200 bg-slate-50 px-4 py-3 text-sm">
            <p>
              <span className="text-slate-500">Subject:</span> <strong className="text-slate-900">{draft.subject}</strong>
            </p>
            <p className="mt-0.5 text-slate-500">
              <span>Preview text:</span> {draft.previewText}
            </p>
          </div>
          <iframe
            title="AI draft preview"
            sandbox=""
            srcDoc={draft.html}
            className="h-[calc(100vh-19rem)] min-h-[280px] w-full rounded-lg border border-slate-200 bg-white"
          />
          <p className="text-xs text-slate-500">
            Merge tags like {'{{firstName}}'} are filled in per recipient when sending. Review facts, dates and links before sending.
          </p>
        </div>
      ) : (
        <div className="grid gap-x-4 gap-y-3 md:grid-cols-3">
          <div className="md:col-span-3">
            <Field label="Topic" hint="e.g. Black Friday sale on all plans, or Our new mobile app is live">
              <input className="input" autoFocus value={form.topic} onChange={(e) => set('topic', e.target.value)} />
            </Field>
          </div>
          <div className="md:col-span-3">
            <Field label="Description / key details" hint="Offers, dates, features, anything the email must mention">
              <textarea
                rows={3} className="input resize-y"
                value={form.description}
                onChange={(e) => set('description', e.target.value)}
                placeholder="40% off annual plans from 27–30 Nov. Code BF40. Mention free onboarding call for teams."
              />
            </Field>
          </div>
          <Field label="Email type">
            <select className="input" value={form.emailType} onChange={(e) => set('emailType', e.target.value as typeof form.emailType)}>
              {EMAIL_TYPES.map((t) => (
                <option key={t.value} value={t.value}>
                  {t.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Tone">
            <select className="input capitalize" value={form.tone} onChange={(e) => set('tone', e.target.value as typeof form.tone)}>
              {TONES.map((t) => (
                <option key={t} value={t}>
                  {t[0]!.toUpperCase() + t.slice(1)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Length">
            <select className="input" value={form.length} onChange={(e) => set('length', e.target.value as typeof form.length)}>
              <option value="short">Short</option>
              <option value="medium">Medium</option>
              <option value="long">Long</option>
            </select>
          </Field>
          <Field label="Audience (optional)">
            <input className="input" value={form.audience} onChange={(e) => set('audience', e.target.value)} placeholder="Small business owners" />
          </Field>
          <Field label="Brand name (optional)">
            <input className="input" value={form.brandName} onChange={(e) => set('brandName', e.target.value)} placeholder="Acme" />
          </Field>
          <Field label="Brand colour">
            <div className="flex gap-2">
              <input
                type="color"
                className="h-9 w-12 cursor-pointer rounded-md border border-slate-300"
                value={form.brandColor}
                onChange={(e) => set('brandColor', e.target.value)}
              />
              <input className="input font-mono" value={form.brandColor} onChange={(e) => set('brandColor', e.target.value)} />
            </div>
          </Field>
          <Field label="Button text (optional)">
            <input className="input" value={form.ctaText} onChange={(e) => set('ctaText', e.target.value)} placeholder="Shop the sale" />
          </Field>
          <div className="md:col-span-2">
          <Field label="Button link (optional)">
            <input className="input" value={form.ctaUrl} onChange={(e) => set('ctaUrl', e.target.value)} placeholder="https://acme.com/sale" />
          </Field>
          </div>
          {isLoading && (
            <p className="flex items-center gap-2 text-sm text-brand-700 md:col-span-3">
              <Sparkles className="h-4 w-4 animate-pulse" /> Writing your email…
            </p>
          )}
        </div>
      )}
    </Modal>
  );
}
