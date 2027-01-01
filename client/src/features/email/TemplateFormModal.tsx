import { useState } from 'react';
import { toast } from 'sonner';
import { Field, Modal, Spinner } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { getErrorMessage } from '@/lib/utils';
import type { MessageTemplate } from '@/types';
import { useCreateTemplateMutation, useUpdateTemplateMutation } from './emailApi';
import { EmailPreview } from './EmailPreview';
import { MessageEditor } from './outreach';
import { placeholdersIn, templateLibrary } from './templateLibrary';

/** Write or change an email template: name, subject and message, with the finished email beside it. */
export function TemplateFormModal({
  onClose,
  template,
  text,
}: {
  onClose: () => void;
  /** The template to change; left out for a new one. */
  template?: MessageTemplate | null;
  /** Text to start a new template with. */
  text?: { subject: string | null; body: string };
}) {
  const { user } = usePermissions();
  const [name, setName] = useState(template?.name ?? '');
  const [subject, setSubject] = useState(template?.subject ?? text?.subject ?? '');
  const [body, setBody] = useState(template?.body ?? text?.body ?? '');
  const [create, { isLoading: creating }] = useCreateTemplateMutation();
  const [update, { isLoading: updating }] = useUpdateTemplateMutation();
  const busy = creating || updating;
  const todo = placeholdersIn(subject, body);

  const startFrom = (key: string) => {
    const t = templateLibrary.find((x) => x.key === key);
    if (!t) return;
    setSubject(t.subject ?? '');
    setBody(t.body);
    if (!name.trim()) setName(t.name);
  };

  const submit = async () => {
    const data = { name: name.trim(), channel: 'EMAIL' as const, subject: subject.trim() || null, body };
    try {
      if (template) await update({ id: template.id, ...data }).unwrap();
      else await create(data).unwrap();
      toast.success('Template saved');
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={template ? 'Edit template' : 'New template'}
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn-primary" onClick={submit} disabled={busy || !name.trim() || !subject.trim() || !body.trim()}>
            {busy && <Spinner />} Save template
          </button>
        </>
      }
    >
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-4">
          {!template && !text && (
            <Field label="Start from" htmlFor="tp-from">
              <select id="tp-from" className="input" defaultValue="" onChange={(e) => startFrom(e.target.value)}>
                <option value="">Empty, I write it myself</option>
                <ReadyMadeOptions />
              </select>
            </Field>
          )}
          <Field label="Name" htmlFor="tp-name">
            <input id="tp-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="e.g. First email, or Follow-up 1" />
          </Field>
          <Field label="Subject" htmlFor="tp-subject">
            <input id="tp-subject" className="input" value={subject} onChange={(e) => setSubject(e.target.value)} maxLength={255} />
          </Field>
          <Field label="Message" htmlFor="tp-body">
            <MessageEditor id="tp-body" value={body} onChange={setBody} rows={10} />
          </Field>
          {todo.length > 0 && <PlaceholderNote items={todo} />}
        </div>
        <div>
          <p className="mb-1.5 text-sm font-medium text-slate-700">Preview</p>
          <EmailPreview channel="EMAIL" subject={subject} body={body} sender={{ name: user?.name ?? 'Your name' }} />
        </div>
      </div>
    </Modal>
  );
}

/** The ready-made templates as groups of options. */
export function ReadyMadeOptions({ prefix = '' }: { prefix?: string }) {
  return (
    <>
      {[...new Set(templateLibrary.map((t) => t.category))].map((category) => (
        <optgroup key={category} label={`Ready-made: ${category}`}>
          {templateLibrary
            .filter((t) => t.category === category && t.channel === 'EMAIL')
            .map((t) => (
              <option key={t.key} value={prefix + t.key}>
                {t.name}
              </option>
            ))}
        </optgroup>
      ))}
    </>
  );
}

export function PlaceholderNote({ items }: { items: string[] }) {
  return (
    <p className="rounded-md bg-amber-50 p-2 text-xs text-amber-800">
      Replace these with your own words: {items.join(', ')}. A campaign won't start while any are left.
    </p>
  );
}
