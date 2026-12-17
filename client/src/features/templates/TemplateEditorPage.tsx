import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Save, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { EmailEditor, STARTER_HTML } from '@/components/EmailEditor';
import { SendTestButton } from '@/components/SendTestButton';
import { Field, PageLoader, Spinner } from '@/components/ui';
import { getErrorMessage } from '@/lib/utils';
import { AiGenerateModal } from '@/features/ai/AiGenerateModal';
import { AttachmentsField } from '@/features/attachments/AttachmentsField';
import type { AttachmentRef } from '@/types';
import {
  useCreateTemplateMutation,
  useGetTemplateQuery,
  useSendTemplateTestMutation,
  useUpdateTemplateMutation,
} from './templatesApi';

export default function TemplateEditorPage() {
  const { id } = useParams();
  const navigate = useNavigate();
  const { data: template, isLoading } = useGetTemplateQuery(id ?? '', { skip: !id });
  const [create, { isLoading: creating }] = useCreateTemplateMutation();
  const [update, { isLoading: updating }] = useUpdateTemplateMutation();
  const [sendTest] = useSendTemplateTestMutation();

  const [name, setName] = useState('');
  const [subject, setSubject] = useState('');
  const [html, setHtml] = useState(STARTER_HTML);
  const [dirty, setDirty] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);
  const [attachments, setAttachments] = useState<AttachmentRef[]>([]);

  useEffect(() => {
    if (template) {
      setName(template.name);
      setSubject(template.subject);
      setHtml(template.html);
      setAttachments(template.attachments ?? []);
      setDirty(false);
    }
  }, [template]);

  const save = async () => {
    if (!name.trim() || !subject.trim()) {
      toast.error('Name and subject are required');
      return;
    }
    const attachmentIds = attachments.map((a) => a.id);
    try {
      if (id) {
        await update({ id, name, subject, html, attachmentIds }).unwrap();
        toast.success('Template saved');
      } else {
        const t = await create({ name, subject, html, attachmentIds }).unwrap();
        toast.success('Template created');
        navigate(`/templates/${t.id}`, { replace: true });
      }
      setDirty(false);
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  if (id && isLoading) return <PageLoader />;
  const busy = creating || updating;
  const change = <T,>(setter: (v: T) => void) => (v: T) => {
    setter(v);
    setDirty(true);
  };

  return (
    <>
      <Link to="/templates" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900">
        <ArrowLeft className="h-4 w-4" /> Templates
      </Link>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-semibold tracking-tight">{id ? 'Edit template' : 'New template'}</h1>
        <div className="flex gap-2">
          <button className="btn-secondary" onClick={() => setAiOpen(true)}>
            <Sparkles className="h-4 w-4 text-violet-600" /> Write with AI
          </button>
          {id && <SendTestButton disabled={dirty} onSend={(to) => sendTest({ id, to }).unwrap()} />}
          <button className="btn-primary" onClick={save} disabled={busy}>
            {busy ? <Spinner /> : <Save className="h-4 w-4" />} Save
          </button>
        </div>
      </div>

      <div className="card mb-4 grid gap-4 p-5 md:grid-cols-2">
        <Field label="Template name">
          <input className="input" value={name} onChange={(e) => change(setName)(e.target.value)} placeholder="Welcome email" />
        </Field>
        <Field label="Subject line" hint="Merge tags work here too, e.g. Hi {{firstName}}!">
          <input className="input" value={subject} onChange={(e) => change(setSubject)(e.target.value)} />
        </Field>
      </div>

      <EmailEditor html={html} subject={subject} onChange={change(setHtml)} />

      <div className="card mt-4 p-5">
        <AttachmentsField value={attachments} onChange={change(setAttachments)} />
        <p className="mt-2 text-xs text-slate-500">
          Sent with every email that uses this template, including test emails.
        </p>
      </div>

      <AiGenerateModal
        open={aiOpen}
        onClose={() => setAiOpen(false)}
        useLabel="Replace content"
        onUse={(d) => {
          setHtml(d.html);
          setSubject(d.subject);
          if (!name.trim()) setName(d.name);
          setDirty(true);
          toast.success('AI draft added. Review it, then save.');
        }}
      />
    </>
  );
}
