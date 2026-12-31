import { useRef, useState } from 'react';
import { FileText, Image as ImageIcon, Paperclip, X } from 'lucide-react';
import { withLoader } from '@/app/loading';
import { toast } from 'sonner';
import { Spinner } from '@/components/ui';
import { useAppSelector } from '@/app/hooks';
import { getErrorMessage } from '@/lib/utils';
import type { AttachmentMeta, StepAttachment } from '@/types';
import { useGetAttachmentsQuery, useUploadAttachmentMutation } from './emailApi';

export const MAX_FILES = 5;
const MAX_MB = 10;
const ACCEPT = '.pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.odt,.ods,.txt,.csv,.rtf,.zip,.png,.jpg,.jpeg,.gif,.webp';

const size = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
const isImage = (m?: AttachmentMeta) => Boolean(m?.mimeType.startsWith('image/'));

/** Files on one email step: upload, show inside the email (images) or attach, remove. */
export function StepAttachments({
  value,
  onChange,
  disabled,
}: {
  value: StepAttachment[];
  onChange: (v: StepAttachment[]) => void;
  disabled?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [upload, { isLoading }] = useUploadAttachmentMutation();
  const ids = value.map((a) => a.id);
  const { data: metas = [] } = useGetAttachmentsQuery(ids, { skip: !ids.length });
  const [justUploaded, setJustUploaded] = useState<Record<string, AttachmentMeta>>({});
  const meta = (id: string) => metas.find((m) => m.id === id) ?? justUploaded[id];
  const token = useAppSelector((s) => s.auth.token);

  const pick = async (files: FileList | null) => {
    if (!files?.length) return;
    let next = [...value];
    for (const file of Array.from(files)) {
      if (next.length >= MAX_FILES) {
        toast.error(`Up to ${MAX_FILES} files per email`);
        break;
      }
      if (file.size > MAX_MB * 1024 * 1024) {
        toast.error(`${file.name} is larger than ${MAX_MB} MB`);
        continue;
      }
      try {
        const saved = await upload(file).unwrap();
        setJustUploaded((m) => ({ ...m, [saved.id]: saved }));
        // Images show inside the email by default; documents are attached.
        next = [...next, { id: saved.id, inline: saved.mimeType.startsWith('image/') }];
        onChange(next);
      } catch (err) {
        toast.error(`${file.name}: ${getErrorMessage(err)}`);
      }
    }
    if (input.current) input.current.value = '';
  };

  const open = async (id: string) => {
    const m = meta(id);
    const res = await withLoader(fetch(`${import.meta.env.VITE_API_URL || '/api'}/email/attachments/${id}`, {
      headers: token ? { Authorization: `Bearer ${token}` } : {},
    }));
    if (!res.ok) return toast.error('Could not open the file');
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = url;
    if (!isImage(m)) a.download = m?.filename ?? 'file';
    a.target = '_blank';
    a.rel = 'noopener';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  };

  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <ul className="space-y-1.5">
          {value.map((a, i) => {
            const m = meta(a.id);
            const image = isImage(m);
            return (
              <li key={a.id} className="flex flex-wrap items-center gap-2 rounded-md bg-slate-50 px-2.5 py-1.5 text-sm ring-1 ring-slate-200">
                {image ? <ImageIcon className="h-4 w-4 text-slate-500" /> : <FileText className="h-4 w-4 text-slate-500" />}
                <button type="button" className="min-w-0 truncate text-left text-brand-700 hover:underline" onClick={() => void open(a.id)}>
                  {m?.filename ?? 'File'}
                </button>
                {m && <span className="text-xs text-slate-400">{size(m.size)}</span>}
                {image && (
                  <label className="ml-auto flex items-center gap-1.5 text-xs text-slate-600">
                    <input
                      type="checkbox"
                      checked={a.inline}
                      disabled={disabled}
                      onChange={(e) => onChange(value.map((x, j) => (j === i ? { ...x, inline: e.target.checked } : x)))}
                    />
                    Show inside the email
                  </label>
                )}
                {!disabled && (
                  <button
                    type="button"
                    className={image ? 'btn-ghost btn-sm' : 'btn-ghost btn-sm ml-auto'}
                    onClick={() => onChange(value.filter((_, j) => j !== i))}
                    aria-label={`Remove ${m?.filename ?? 'file'}`}
                  >
                    <X className="h-4 w-4" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}
      {!disabled && value.length < MAX_FILES && (
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" className="btn-secondary btn-sm" disabled={isLoading} onClick={() => input.current?.click()}>
            {isLoading ? <Spinner /> : <Paperclip className="h-4 w-4" />} Attach files or images
          </button>
          <span className="text-xs text-slate-500">
            PDF, Word, Excel, PowerPoint, CSV, ZIP or images · up to {MAX_MB} MB each, {MAX_FILES} per email
          </span>
          <input ref={input} type="file" multiple accept={ACCEPT} className="hidden" onChange={(e) => void pick(e.target.files)} />
        </div>
      )}
    </div>
  );
}
