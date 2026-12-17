import { useEffect, useMemo, useRef, useState } from 'react';
import { Code2, Eye, FolderOpen, ImagePlus, Link2, Monitor, Smartphone } from 'lucide-react';
import { toast } from 'sonner';
import { usePreviewTemplateMutation } from '@/features/templates/templatesApi';
import { useGetContactsQuery } from '@/features/contacts/contactsApi';
import { useUploadAttachmentsMutation } from '@/features/attachments/attachmentsApi';
import { ACCEPT_ATTR, checkFiles, FileLibraryModal, formatBytes } from '@/features/attachments/AttachmentsField';
import { Spinner } from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { cn, contactName, getErrorMessage } from '@/lib/utils';
import type { Attachment } from '@/types';

const escapeHtml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const escapeAttr = (s: string) => escapeHtml(s).replace(/"/g, '&quot;');

const MERGE_TAGS = ['firstName', 'lastName', 'fullName', 'email', 'company', 'unsubscribeUrl'];

interface EmailEditorProps {
  html: string;
  subject: string;
  previewText?: string | null;
  /** Sender account used for the From line (null = default sender). */
  senderId?: string | null;
  /** Campaign-level overrides of the sender's From name/email. */
  fromName?: string | null;
  fromEmail?: string | null;
  onChange: (html: string) => void;
}

/**
 * HTML editor with merge-tag shortcuts and a live, server-rendered preview.
 * The preview header mimics an inbox (From / To / Subject / preview text) and can be
 * rendered as any real contact, or as the sample contact.
 */
export function EmailEditor({ html, subject, previewText, senderId, fromName, fromEmail, onChange }: EmailEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [mode, setMode] = useState<'split' | 'code' | 'preview'>('split');
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [contactId, setContactId] = useState('');
  const [preview, { data, error }] = usePreviewTemplateMutation();
  const { data: contacts } = useGetContactsQuery({ pageSize: 50, status: 'SUBSCRIBED' });

  // Debounce a stable string key: an object literal would change identity every render.
  const requestKey = JSON.stringify({ html, subject, previewText: previewText ?? null, contactId: contactId || null, senderId: senderId ?? null });
  const debouncedKey = useDebounce(requestKey, 500);
  const request = useMemo(() => JSON.parse(debouncedKey) as Parameters<typeof preview>[0], [debouncedKey]);

  useEffect(() => {
    if (request.html.trim()) void preview(request);
  }, [request, preview]);

  /** Insert at the cursor; with no code view open, insert before </body>. */
  const insertSnippet = (snippet: string) => {
    const el = textareaRef.current;
    if (!el) {
      const i = html.search(/<\/body>/i);
      return onChange(i >= 0 ? html.slice(0, i) + snippet + html.slice(i) : html + snippet);
    }
    const { selectionStart: s, selectionEnd: e } = el;
    onChange(html.slice(0, s) + snippet + html.slice(e));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(s + snippet.length, s + snippet.length);
    });
  };
  const insertTag = (tag: string) => insertSnippet(`{{${tag}}}`);

  // Images go into the body; any other file becomes a download link.
  const imageInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [libraryOpen, setLibraryOpen] = useState(false);
  const [upload, { isLoading: uploading }] = useUploadAttachmentsMutation();

  const snippetFor = (a: Attachment) =>
    a.isImage
      ? `\n<img src="${a.url}" alt="${escapeAttr(a.originalName.replace(/\.[^.]+$/, ''))}" width="600" style="display:block;width:100%;max-width:600px;height:auto;border:0;margin:16px 0;">\n`
      : `\n<p style="margin:16px 0;"><a href="${a.url}" style="color:#0f766e;font-weight:bold;text-decoration:underline;">Download ${escapeHtml(a.originalName)}</a> <span style="color:#64748b;font-size:13px;">(${formatBytes(a.size)})</span></p>\n`;

  const uploadAndInsert = async (raw: File[]) => {
    const files = checkFiles(raw);
    if (!files.length) return;
    try {
      const created = await upload(files).unwrap();
      insertSnippet(created.map(snippetFor).join(''));
      toast.success(created.every((a) => a.isImage) ? 'Image inserted' : 'Download link inserted');
    } catch (err) {
      toast.error(getErrorMessage(err, 'Upload failed'));
    }
  };

  const from = {
    name: fromName || data?.from.name || '',
    address: fromEmail || data?.from.address || '',
  };
  const renderedSubject = subject.trim() ? data?.subject || subject : '';

  return (
    <div className="card overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 bg-slate-50 px-3 py-2">
        <div className="flex flex-wrap items-center gap-1">
          <span className="mr-1 text-xs font-medium text-slate-500">Insert:</span>
          {MERGE_TAGS.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => insertTag(t)}
              className="rounded-md border border-slate-200 bg-white px-1.5 py-0.5 font-mono text-[11px] text-slate-600 hover:border-brand-500 hover:text-brand-700"
            >
              {`{{${t}}}`}
            </button>
          ))}
          <span className="mx-1 h-4 w-px bg-slate-200" />
          <button
            type="button"
            className="btn-ghost btn-sm"
            onClick={() => imageInputRef.current?.click()}
            disabled={uploading}
            title="Upload a photo and place it in the email"
          >
            {uploading ? <Spinner className="h-3.5 w-3.5" /> : <ImagePlus className="h-3.5 w-3.5" />} Image
          </button>
          <button
            type="button"
            className="btn-ghost btn-sm"
            onClick={() => fileInputRef.current?.click()}
            disabled={uploading}
            title="Upload a file (PDF, document, video…) and insert a download link"
          >
            <Link2 className="h-3.5 w-3.5" /> File link
          </button>
          <button type="button" className="btn-ghost btn-sm" onClick={() => setLibraryOpen(true)} title="Insert a file you uploaded before">
            <FolderOpen className="h-3.5 w-3.5" /> My files
          </button>
          <input
            ref={imageInputRef}
            type="file"
            accept=".jpg,.jpeg,.png,.gif,.webp"
            multiple
            className="hidden"
            onChange={(e) => {
              void uploadAndInsert([...(e.target.files ?? [])]);
              e.target.value = '';
            }}
          />
          <input
            ref={fileInputRef}
            type="file"
            accept={ACCEPT_ATTR}
            multiple
            className="hidden"
            onChange={(e) => {
              void uploadAndInsert([...(e.target.files ?? [])]);
              e.target.value = '';
            }}
          />
        </div>
        <div className="flex items-center gap-1">
          {mode !== 'code' && (
            <>
              <button
                type="button"
                className={cn('btn-ghost btn-sm', device === 'desktop' && 'bg-white text-slate-900')}
                onClick={() => setDevice('desktop')}
                aria-label="Desktop preview"
              >
                <Monitor className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                className={cn('btn-ghost btn-sm', device === 'mobile' && 'bg-white text-slate-900')}
                onClick={() => setDevice('mobile')}
                aria-label="Mobile preview"
              >
                <Smartphone className="h-3.5 w-3.5" />
              </button>
              <span className="mx-1 h-4 w-px bg-slate-200" />
            </>
          )}
          {(['code', 'split', 'preview'] as const).map((m) => (
            <button
              key={m}
              type="button"
              onClick={() => setMode(m)}
              className={cn('btn-ghost btn-sm capitalize', mode === m && 'bg-white text-slate-900 shadow-sm')}
            >
              {m === 'code' ? <Code2 className="h-3.5 w-3.5" /> : m === 'preview' ? <Eye className="h-3.5 w-3.5" /> : null}
              {m}
            </button>
          ))}
        </div>
      </div>

      <div className={cn('grid', mode === 'split' && 'lg:grid-cols-2')}>
        {mode !== 'preview' && (
          <textarea
            ref={textareaRef}
            value={html}
            onChange={(e) => onChange(e.target.value)}
            spellCheck={false}
            placeholder="<html>…</html>"
            className="h-[620px] w-full resize-none border-0 bg-slate-950 p-4 font-mono text-xs leading-relaxed text-slate-100 focus:outline-none focus:ring-0"
          />
        )}
        {mode !== 'code' && (
          <div className="flex h-[620px] flex-col bg-slate-100">
            {/* Inbox-style message header */}
            <div className="space-y-1 border-b border-slate-200 bg-white px-4 py-3 text-xs">
              <div className="flex items-center justify-between gap-2">
                <span className="text-slate-500">Preview as</span>
                <select
                  className="max-w-[60%] rounded-md border border-slate-200 bg-white px-2 py-1 text-xs text-slate-700 focus:border-brand-500 focus:outline-none"
                  value={contactId}
                  onChange={(e) => setContactId(e.target.value)}
                  aria-label="Preview as contact"
                >
                  <option value="">Sample contact (Jane Doe)</option>
                  {contacts?.data.map((c) => (
                    <option key={c.id} value={c.id}>
                      {contactName(c) ? `${contactName(c)} <${c.email}>` : c.email}
                    </option>
                  ))}
                </select>
              </div>
              <p className="truncate">
                <span className="inline-block w-14 text-slate-400">From</span>
                {from.address ? (
                  <>
                    <span className="font-medium text-slate-800">{from.name}</span>{' '}
                    <span className="text-slate-500">&lt;{from.address}&gt;</span>
                  </>
                ) : (
                  <span className="text-slate-400">…</span>
                )}
              </p>
              <p className="truncate">
                <span className="inline-block w-14 text-slate-400">To</span>
                {data ? (
                  <>
                    {data.to.name && <span className="font-medium text-slate-800">{data.to.name} </span>}
                    <span className="text-slate-500">&lt;{data.to.email}&gt;</span>
                  </>
                ) : (
                  <span className="text-slate-400">…</span>
                )}
              </p>
              <p className="truncate">
                <span className="inline-block w-14 text-slate-400">Subject</span>
                {renderedSubject ? (
                  <span className="font-semibold text-slate-900">{renderedSubject}</span>
                ) : (
                  <span className="italic text-slate-400">(no subject yet)</span>
                )}
              </p>
              {previewText?.trim() && (
                <p className="truncate">
                  <span className="inline-block w-14 text-slate-400">Preview</span>
                  <span className="text-slate-500">{previewText}</span>
                </p>
              )}
            </div>
            {error ? (
              <div className="m-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{getErrorMessage(error)}</div>
            ) : (
              <div className="flex flex-1 justify-center overflow-auto p-4">
                <iframe
                  title="Email preview"
                  sandbox=""
                  srcDoc={data?.html ?? html}
                  className={cn(
                    'h-full rounded-md bg-white shadow-sm transition-all',
                    device === 'mobile' ? 'w-[375px]' : 'w-full',
                  )}
                />
              </div>
            )}
          </div>
        )}
      </div>
      <FileLibraryModal
        open={libraryOpen}
        onClose={() => setLibraryOpen(false)}
        title="Insert from my files"
        actionLabel="Insert"
        onPick={(files) => {
          insertSnippet(files.map(snippetFor).join(''));
          setLibraryOpen(false);
        }}
      />
    </div>
  );
}

export const STARTER_HTML = `<!doctype html>
<html>
  <body style="margin:0;background:#f1f5f9;font-family:Arial,Helvetica,sans-serif;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      <tr>
        <td align="center" style="padding:32px 16px;">
          <table role="presentation" width="600" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;border-radius:12px;">
            <tr>
              <td style="padding:32px 40px 8px;font-size:22px;font-weight:bold;color:#0f172a;">Hi {{firstName}},</td>
            </tr>
            <tr>
              <td style="padding:8px 40px 32px;font-size:15px;line-height:24px;color:#334155;">
                <p>Write your message here.</p>
                <p style="margin:28px 0;">
                  <a href="https://example.com" style="background:#0f766e;color:#ffffff;padding:12px 22px;border-radius:8px;text-decoration:none;font-weight:bold;">Call to action</a>
                </p>
              </td>
            </tr>
            <tr>
              <td style="padding:16px 40px;border-top:1px solid #e2e8f0;font-size:12px;color:#94a3b8;text-align:center;">
                You're receiving this because you subscribed. <a href="{{unsubscribeUrl}}" style="color:#64748b;">Unsubscribe</a>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>
  </body>
</html>`;
