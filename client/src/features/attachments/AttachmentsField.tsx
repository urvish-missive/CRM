import { useRef, useState, type DragEvent } from 'react';
import {
  ExternalLink,
  File as FileIcon,
  FileArchive,
  FileAudio,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileVideo,
  FolderOpen,
  Paperclip,
  Trash2,
  UploadCloud,
  X,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { Modal, Spinner } from '@/components/ui';
import { cn, formatDate, getErrorMessage } from '@/lib/utils';
import type { Attachment, AttachmentRef } from '@/types';
import { useDeleteAttachmentMutation, useGetAttachmentsQuery, useUploadAttachmentsMutation } from './attachmentsApi';

/** Mirrors the server allowlist (the server is the real check). */
export const ACCEPTED_EXTENSIONS = [
  'jpg', 'jpeg', 'png', 'gif', 'webp',
  'pdf', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx', 'odt', 'ods', 'odp', 'rtf', 'txt', 'csv', 'ics',
  'mp3', 'wav', 'm4a', 'mp4', 'mov', 'webm',
  'zip',
];
export const ACCEPT_ATTR = ACCEPTED_EXTENSIONS.map((e) => `.${e}`).join(',');
const MAX_FILE_MB = 10;
const MAX_TOTAL_BYTES = 15 * 1024 * 1024;
const MAX_ATTACHED = 10;

export const formatBytes = (n: number) =>
  n < 1024 ? `${n} B` : n < 1024 * 1024 ? `${(n / 1024).toFixed(0)} KB` : `${(n / 1024 / 1024).toFixed(1)} MB`;

export function fileIcon(mime: string, name = ''): LucideIcon {
  if (mime.startsWith('image/')) return FileImage;
  if (mime.startsWith('audio/')) return FileAudio;
  if (mime.startsWith('video/')) return FileVideo;
  if (mime === 'application/zip') return FileArchive;
  if (/sheet|excel|csv/.test(mime) || /\.(xlsx?|ods|csv)$/i.test(name)) return FileSpreadsheet;
  if (/pdf|word|document|presentation|powerpoint|rtf|text/.test(mime)) return FileText;
  return FileIcon;
}

const iconTone = (mime: string) =>
  mime === 'application/pdf'
    ? 'bg-red-50 text-red-600'
    : mime.startsWith('image/')
      ? 'bg-sky-50 text-sky-600'
      : /sheet|excel|csv/.test(mime)
        ? 'bg-emerald-50 text-emerald-600'
        : /audio|video/.test(mime)
          ? 'bg-violet-50 text-violet-600'
          : 'bg-slate-100 text-slate-600';

/** Client-side checks so people get instant feedback before uploading. */
export function checkFiles(files: File[]): File[] {
  const ok: File[] = [];
  for (const f of files) {
    const ext = f.name.split('.').pop()?.toLowerCase() ?? '';
    if (!ACCEPTED_EXTENSIONS.includes(ext)) toast.error(`${f.name}: .${ext} files aren't allowed`);
    else if (f.size > MAX_FILE_MB * 1024 * 1024) toast.error(`${f.name} is larger than ${MAX_FILE_MB} MB`);
    else ok.push(f);
  }
  return ok;
}

/**
 * Files sent with the email. Upload new files (drag and drop or browse) or pick ones uploaded
 * before. `value` is the list of attached files; `onChange` receives the new list.
 */
export function AttachmentsField({
  value,
  onChange,
  disabled,
}: {
  value: AttachmentRef[];
  onChange: (next: AttachmentRef[]) => void;
  disabled?: boolean;
}) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [upload, { isLoading: uploading }] = useUploadAttachmentsMutation();
  const { data: library = [] } = useGetAttachmentsQuery();

  const total = value.reduce((s, a) => s + a.size, 0);
  const urlOf = (id: string) => library.find((a) => a.id === id)?.url;

  const add = (files: AttachmentRef[]) => {
    const next = [...value, ...files.filter((f) => !value.some((v) => v.id === f.id))];
    if (next.length > MAX_ATTACHED) return toast.error(`You can attach up to ${MAX_ATTACHED} files`);
    if (next.reduce((s, a) => s + a.size, 0) > MAX_TOTAL_BYTES) {
      return toast.error('Attachments must stay under 15 MB per email. For bigger files, insert a download link in the email instead.');
    }
    onChange(next);
  };

  const uploadFiles = async (raw: File[]) => {
    const files = checkFiles(raw);
    if (!files.length) return;
    try {
      const created = await upload(files).unwrap();
      add(created);
      toast.success(`${created.length} file${created.length > 1 ? 's' : ''} attached`);
    } catch (err) {
      toast.error(getErrorMessage(err, 'Upload failed'));
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDragging(false);
    if (!disabled) void uploadFiles([...e.dataTransfer.files]);
  };

  return (
    <div className="card p-5">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
            <Paperclip className="h-4 w-4" /> Attachments
          </p>
          <p className="text-xs text-slate-500">
            PDFs, photos, documents, spreadsheets, audio, video or zip. Sent with every email.
          </p>
        </div>
        <button type="button" className="btn-secondary btn-sm" onClick={() => setLibraryOpen(true)} disabled={disabled}>
          <FolderOpen className="h-3.5 w-3.5" /> Choose from my files
        </button>
      </div>

      {value.length > 0 && (
        <ul className="mb-3 divide-y divide-slate-100 rounded-lg border border-slate-200">
          {value.map((a) => {
            const Icon = fileIcon(a.mimeType, a.originalName);
            const url = urlOf(a.id);
            return (
              <li key={a.id} className="flex items-center gap-3 px-3 py-2">
                <span className={cn('rounded-md p-1.5', iconTone(a.mimeType))}>
                  <Icon className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-slate-800">{a.originalName}</p>
                  <p className="text-xs text-slate-500">{formatBytes(a.size)}</p>
                </div>
                {url && (
                  <a href={url} target="_blank" rel="noreferrer" className="btn-ghost btn-sm" title="Open">
                    <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                )}
                <button
                  type="button"
                  className="btn-ghost btn-sm hover:text-red-600"
                  onClick={() => onChange(value.filter((v) => v.id !== a.id))}
                  disabled={disabled}
                  aria-label={`Remove ${a.originalName}`}
                  title="Remove from this email"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <div
        role="button"
        tabIndex={0}
        onClick={() => !disabled && inputRef.current?.click()}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && inputRef.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={() => setDragging(false)}
        onDrop={onDrop}
        className={cn(
          'flex cursor-pointer flex-col items-center justify-center rounded-lg border-2 border-dashed px-4 py-5 text-center transition',
          dragging ? 'border-brand-500 bg-brand-50' : 'border-slate-200 hover:border-slate-300 hover:bg-slate-50',
          disabled && 'pointer-events-none opacity-60',
        )}
      >
        {uploading ? <Spinner className="h-5 w-5 text-brand-700" /> : <UploadCloud className="h-5 w-5 text-slate-400" />}
        <p className="mt-1.5 text-sm text-slate-600">
          {uploading ? 'Uploading…' : (
            <>
              <span className="font-medium text-brand-700">Click to upload</span> or drag files here
            </>
          )}
        </p>
        <p className="mt-0.5 text-xs text-slate-400">Up to {MAX_FILE_MB} MB per file · {MAX_ATTACHED} files · 15 MB per email</p>
        <input
          ref={inputRef}
          type="file"
          multiple
          accept={ACCEPT_ATTR}
          className="hidden"
          onChange={(e) => {
            void uploadFiles([...(e.target.files ?? [])]);
            e.target.value = '';
          }}
        />
      </div>

      {value.length > 0 && (
        <div className="mt-3">
          <div className="h-1.5 overflow-hidden rounded-full bg-slate-100">
            <div
              className={cn('h-full rounded-full', total > MAX_TOTAL_BYTES * 0.8 ? 'bg-amber-500' : 'bg-brand-600')}
              style={{ width: `${Math.min(100, (total / MAX_TOTAL_BYTES) * 100)}%` }}
            />
          </div>
          <p className="mt-1 text-xs text-slate-500">
            {value.length} file{value.length > 1 ? 's' : ''} · {formatBytes(total)} of 15 MB
          </p>
        </div>
      )}

      <FileLibraryModal
        open={libraryOpen}
        onClose={() => setLibraryOpen(false)}
        selectedIds={value.map((v) => v.id)}
        onPick={(picked) => {
          add(picked);
          setLibraryOpen(false);
        }}
      />
    </div>
  );
}

/** Every file the user has uploaded: pick some to attach, or delete ones no longer needed. */
export function FileLibraryModal({
  open,
  onClose,
  selectedIds,
  onPick,
  imagesOnly = false,
  title = 'My files',
  actionLabel = 'Attach',
}: {
  open: boolean;
  onClose: () => void;
  selectedIds?: string[];
  onPick: (files: Attachment[]) => void;
  imagesOnly?: boolean;
  title?: string;
  actionLabel?: string;
}) {
  const { data = [], isLoading } = useGetAttachmentsQuery(undefined, { skip: !open });
  const [remove] = useDeleteAttachmentMutation();
  const [chosen, setChosen] = useState<string[]>([]);
  const files = imagesOnly ? data.filter((a) => a.isImage) : data;
  const available = files.filter((a) => !selectedIds?.includes(a.id));

  const toggle = (id: string) => setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : [...c, id]));

  const onDelete = async (a: Attachment) => {
    const uses = (a.usedBy?.campaigns ?? 0) + (a.usedBy?.templates ?? 0);
    const warn = uses ? ` It is attached to ${uses} campaign/template${uses > 1 ? 's' : ''} and will be removed from them.` : '';
    if (!confirm(`Delete "${a.originalName}" permanently?${warn} Images already shown in sent emails will stop loading.`)) return;
    try {
      await remove(a.id).unwrap();
      setChosen((c) => c.filter((x) => x !== a.id));
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={title}
      description="Files you've uploaded before."
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button
            className="btn-primary"
            disabled={!chosen.length}
            onClick={() => {
              onPick(files.filter((a) => chosen.includes(a.id)));
              setChosen([]);
            }}
          >
            {actionLabel} {chosen.length ? `(${chosen.length})` : ''}
          </button>
        </>
      }
    >
      {isLoading ? (
        <div className="flex justify-center py-10">
          <Spinner className="h-5 w-5" />
        </div>
      ) : !available.length ? (
        <p className="py-10 text-center text-sm text-slate-500">
          {files.length ? 'All your files are already attached.' : `No ${imagesOnly ? 'images' : 'files'} uploaded yet.`}
        </p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {available.map((a) => {
            const Icon = fileIcon(a.mimeType, a.originalName);
            const checked = chosen.includes(a.id);
            return (
              <li key={a.id} className="flex items-center gap-3 py-2">
                <input
                  type="checkbox"
                  className="rounded border-slate-300"
                  checked={checked}
                  onChange={() => toggle(a.id)}
                  aria-label={`Select ${a.originalName}`}
                />
                {a.isImage ? (
                  <img src={a.url} alt="" className="h-10 w-10 rounded-md border border-slate-200 object-cover" />
                ) : (
                  <span className={cn('flex h-10 w-10 items-center justify-center rounded-md', iconTone(a.mimeType))}>
                    <Icon className="h-5 w-5" />
                  </span>
                )}
                <button type="button" className="min-w-0 flex-1 text-left" onClick={() => toggle(a.id)}>
                  <p className="truncate text-sm font-medium text-slate-800">{a.originalName}</p>
                  <p className="text-xs text-slate-500">
                    {formatBytes(a.size)} · {formatDate(a.createdAt, false)}
                    {a.usedBy && a.usedBy.campaigns + a.usedBy.templates > 0 &&
                      ` · used in ${a.usedBy.campaigns + a.usedBy.templates}`}
                  </p>
                </button>
                <a href={a.url} target="_blank" rel="noreferrer" className="btn-ghost btn-sm" title="Open">
                  <ExternalLink className="h-3.5 w-3.5" />
                </a>
                <button className="btn-ghost btn-sm hover:text-red-600" onClick={() => onDelete(a)} title="Delete file">
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </Modal>
  );
}
