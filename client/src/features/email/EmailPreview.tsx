import { useEffect, useState, type ReactNode } from 'react';
import { FileText, Linkedin, Sparkles } from 'lucide-react';
import { Avatar, Modal } from '@/components/ui';
import { useAppSelector } from '@/app/hooks';
import { cn } from '@/lib/utils';
import type { MessageTemplate, StepAttachment, StepChannel } from '@/types';
import { useGetAttachmentsQuery } from './emailApi';
import { templateLibrary } from './templateLibrary';

export interface PreviewPerson {
  firstName: string;
  lastName?: string | null;
  email?: string | null;
  jobTitle?: string | null;
  company?: { name: string } | null;
}

/** Stand-in used until the campaign has a contact. */
export const SAMPLE_PERSON: PreviewPerson = {
  firstName: 'Alex',
  lastName: 'Smith',
  email: 'alex.smith@example.com',
  jobTitle: 'Marketing Manager',
  company: { name: 'Acme Inc' },
};

/** Same rules as the server's mergeFields (services/render.ts): fallback after "|", unknown fields left visible. */
function mergeFields(text: string, p: PreviewPerson, senderName: string) {
  const values: Record<string, string> = {
    firstName: p.firstName ?? '',
    lastName: p.lastName ?? '',
    fullName: [p.firstName, p.lastName].filter(Boolean).join(' '),
    company: p.company?.name ?? '',
    jobTitle: p.jobTitle ?? '',
    senderName,
  };
  return text.replace(/\{\{\s*(\w+)\s*(?:\|([^}]*))?\}\}/g, (match, key: string, fallback?: string) =>
    key in values ? values[key] || (fallback ?? '').trim() : match,
  );
}

/** Links look like links; [[parts to replace]] are highlighted. */
function rich(text: string): ReactNode[] {
  return text.split(/(https?:\/\/[^\s<]+[^\s<.,;:!?)\]'"]|\[\[[^\]]{1,80}\]\])/g).map((part, i) => {
    if (/^https?:\/\//.test(part))
      return (
        <a key={i} href={part} target="_blank" rel="noreferrer noopener" className="break-all text-blue-700 underline">
          {part}
        </a>
      );
    if (part.startsWith('[['))
      return (
        <mark key={i} className="rounded bg-amber-100 px-0.5 text-amber-900">
          {part}
        </mark>
      );
    return part;
  });
}

/** An uploaded image. It needs the login token, so it is fetched rather than linked. */
function InlineImage({ id, name }: { id: string; name: string }) {
  const token = useAppSelector((s) => s.auth.token);
  const [src, setSrc] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let url: string | null = null;
    let gone = false;
    setFailed(false);
    fetch(`${import.meta.env.VITE_API_URL || '/api'}/email/attachments/${id}`, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
      .then((r) => (r.ok ? r.blob() : Promise.reject(new Error('failed'))))
      .then((blob) => {
        if (gone) return;
        url = URL.createObjectURL(blob);
        setSrc(url);
      })
      .catch(() => !gone && setFailed(true));
    return () => {
      gone = true;
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, token]);
  if (failed) return <p className="text-xs text-slate-500">Could not load {name}</p>;
  return src ? <img src={src} alt={name} className="max-w-full" /> : <div className="h-24 animate-pulse rounded bg-slate-100" />;
}

/** The message as the person will receive it: fields filled in, images, attachments and the unsubscribe line. */
export function EmailPreview({
  channel,
  subject,
  body,
  person = SAMPLE_PERSON,
  sender,
  attachments,
  ai,
}: {
  channel: StepChannel;
  subject?: string | null;
  body: string;
  person?: PreviewPerson;
  sender: { name: string; email?: string | null };
  attachments?: StepAttachment[] | null;
  /** The AI rewrites this text for each contact, so the preview is only the starting point. */
  ai?: boolean;
}) {
  const files = attachments ?? [];
  const { data: metas = [] } = useGetAttachmentsQuery(
    files.map((a) => a.id),
    { skip: !files.length },
  );
  const nameOf = (id: string) => metas.find((m) => m.id === id)?.filename ?? 'File';
  const text = mergeFields(body, person, sender.name).trim();
  const title = mergeFields(subject ?? '', person, sender.name).trim();
  const to = [person.firstName, person.lastName].filter(Boolean).join(' ');
  const attached = files.filter((a) => !a.inline);

  const note = ai && (
    <p className="flex items-center gap-1.5 border-b border-slate-100 bg-slate-50 px-4 py-2 text-xs text-slate-600">
      <Sparkles className="h-3.5 w-3.5 shrink-0" /> The AI rewrites this for each contact. This is the text it starts from.
    </p>
  );

  if (channel === 'LINKEDIN')
    return (
      <div className="overflow-hidden rounded-lg border border-slate-200 bg-white" data-testid="message-preview">
        {note}
        <div className="flex gap-3 p-4 text-sm">
          <Avatar name={sender.name} className="h-8 w-8 text-xs" />
          <div className="min-w-0">
            <p className="flex items-center gap-1.5 font-medium text-slate-900">
              {sender.name} <Linkedin className="h-3.5 w-3.5 text-[#0a66c2]" />
            </p>
            <p className="mt-1 whitespace-pre-line break-words text-slate-800">{text ? rich(text) : <Empty />}</p>
          </div>
        </div>
      </div>
    );

  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 bg-white" data-testid="message-preview">
      {note}
      <div className="border-b border-slate-100 px-4 py-3">
        <p className={cn('break-words text-base font-semibold', title ? 'text-slate-900' : 'text-slate-400')}>
          {title ? rich(title) : ai ? '(the AI writes the subject)' : '(no subject)'}
        </p>
        <div className="mt-2 flex items-center gap-2.5">
          <Avatar name={sender.name} className="h-8 w-8 text-xs" />
          <div className="min-w-0 text-xs text-slate-500">
            <p className="truncate">
              <span className="text-sm font-medium text-slate-900">{sender.name}</span> {sender.email && `<${sender.email}>`}
            </p>
            <p className="truncate">
              to {to} {person.email && `<${person.email}>`}
            </p>
          </div>
        </div>
      </div>
      <div className="px-4 py-4 text-[15px] leading-relaxed text-gray-800" style={{ fontFamily: 'Arial, Helvetica, sans-serif' }}>
        {text ? (
          text.split(/\n{2,}/).map((para, i) => (
            <p key={i} className="mb-3.5 whitespace-pre-line break-words">
              {rich(para)}
            </p>
          ))
        ) : (
          <Empty />
        )}
        {files
          .filter((a) => a.inline)
          .map((a) => (
            <div key={a.id} className="my-4">
              <InlineImage id={a.id} name={nameOf(a.id)} />
            </div>
          ))}
        <p className="mt-7 text-xs text-gray-500">
          If you'd rather not hear from me, <span className="underline">unsubscribe</span>.
        </p>
      </div>
      {attached.length > 0 && (
        <ul className="flex flex-wrap gap-2 border-t border-slate-100 px-4 py-3">
          {attached.map((a) => (
            <li key={a.id} className="flex max-w-full items-center gap-1.5 rounded-md bg-slate-50 px-2.5 py-1.5 text-xs text-slate-700 ring-1 ring-slate-200">
              <FileText className="h-3.5 w-3.5 shrink-0 text-slate-500" /> <span className="truncate">{nameOf(a.id)}</span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

const Empty = () => <span className="text-slate-400">Nothing written yet.</span>;

interface Choice {
  id: string;
  name: string;
  group: string;
  subject: string | null;
  body: string;
}

/** Pick a template with its preview beside the list. Nothing changes until "Use this template". */
export function TemplatePicker({
  channel,
  templates,
  person,
  sender,
  onPick,
  onClose,
}: {
  channel: StepChannel;
  templates: MessageTemplate[];
  person?: PreviewPerson;
  sender: { name: string; email?: string | null };
  onPick: (t: { subject: string | null; body: string }) => void;
  onClose: () => void;
}) {
  const choices: Choice[] = [
    ...templates.filter((t) => t.channel === channel).map((t) => ({ ...t, group: 'Your templates' })),
    ...templateLibrary.filter((t) => t.channel === channel).map((t) => ({ ...t, id: `lib:${t.key}`, group: t.category as string })),
  ];
  const [id, setId] = useState(choices[0]?.id);
  const chosen = choices.find((c) => c.id === id);
  const groups = [...new Set(choices.map((c) => c.group))];
  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title="Choose a template"
      description="Using a template replaces the text in this step. You can edit it afterwards."
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn-primary"
            disabled={!chosen}
            onClick={() => {
              if (chosen) onPick(chosen);
              onClose();
            }}
          >
            Use this template
          </button>
        </>
      }
    >
      <div className="grid gap-5 md:grid-cols-[16rem_minmax(0,1fr)]">
        <div className="max-h-48 space-y-4 overflow-y-auto md:max-h-[60vh]">
          {groups.map((g) => (
            <div key={g}>
              <p className="mb-1 px-2 text-xs font-medium text-slate-500">{g}</p>
              {choices
                .filter((c) => c.group === g)
                .map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    aria-pressed={c.id === id}
                    onClick={() => setId(c.id)}
                    className={cn(
                      'block w-full rounded-md px-2 py-1.5 text-left text-sm',
                      c.id === id ? 'bg-brand-50 font-medium text-brand-700' : 'text-slate-700 hover:bg-slate-50',
                    )}
                  >
                    {c.name}
                  </button>
                ))}
            </div>
          ))}
        </div>
        <div className="md:max-h-[60vh] md:overflow-y-auto">
          {chosen && <EmailPreview channel={channel} subject={chosen.subject} body={chosen.body} person={person} sender={sender} />}
        </div>
      </div>
    </Modal>
  );
}
