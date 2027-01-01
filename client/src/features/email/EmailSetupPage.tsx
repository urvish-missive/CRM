import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, FileText, Mail, Pencil, Plus, Send, Server, Trash2, XCircle } from 'lucide-react';
import { toast } from 'sonner';
import { Badge, EmptyState, Field, HelpTip, Modal, OwnerCell, PageHeader, PageLoader, PasswordInput, Spinner } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { cn, formatDate, getErrorMessage } from '@/lib/utils';
import type { MessageTemplate, SenderAccount, SenderInput } from '@/types';
import {
  useCreateSenderMutation,
  useDeleteSenderMutation,
  useDeleteTemplateMutation,
  useGetSendersQuery,
  useGetTemplatesQuery,
  useTestSenderMutation,
  useUpdateSenderMutation,
} from './emailApi';
import { TemplateFormModal } from './TemplateFormModal';
import { MailboxReplies } from './MailboxReplies';
import { confirmDialog } from '@/components/ui/ConfirmDialog';

type Tab = 'senders' | 'templates';

/** Page 2 of email: the mailboxes emails are sent from, and reusable email texts. */
export default function EmailSetupPage() {
  const [tab, setTab] = useState<Tab>(() => (new URLSearchParams(location.search).get('tab') === 'templates' ? 'templates' : 'senders'));
  return (
    <div>
      <Link to="/email" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="h-4 w-4" /> Email campaigns
      </Link>
      <PageHeader title="Email setup" description="Mailboxes your campaigns send from, and saved email templates." />
      <div className="mb-4 flex rounded-lg bg-slate-100 p-0.5 sm:inline-flex">
        {(
          [
            ['senders', 'Accounts', Server],
            ['templates', 'Templates', FileText],
          ] as const
        ).map(([id, label, Icon]) => (
          <button
            key={id}
            onClick={() => setTab(id)}
            className={cn('flex flex-1 items-center justify-center gap-2 rounded-md px-4 py-1.5 text-sm font-medium', tab === id ? 'bg-white shadow-sm' : 'text-slate-600')}
          >
            <Icon className="h-4 w-4" /> {label}
          </button>
        ))}
      </div>
      {tab === 'senders' ? <Senders /> : <Templates />}
    </div>
  );
}

// ---------------- Sending accounts ----------------

function Senders() {
  const { isAdmin, user } = usePermissions();
  const { data: senders = [], isLoading } = useGetSendersQuery();
  const [editing, setEditing] = useState<SenderAccount | null | 'new'>(null);
  const [testing, setTesting] = useState<SenderAccount | null>(null);
  const [remove] = useDeleteSenderMutation();

  if (isLoading) return <PageLoader />;
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-500">
          {isAdmin ? "You see every mailbox in the team. Everyone else sees only their own." : 'Only you and your admins can see the mailboxes you connect.'} Most providers need an
          "app password", not your normal password.
        </p>
        <button className="btn-primary" onClick={() => setEditing('new')}>
          <Plus className="h-4 w-4" /> Connect mailbox
        </button>
      </div>
      {!senders.length ? (
        <div className="card">
          <EmptyState
            icon={Mail}
            title="No mailboxes connected"
            description="Campaign emails are sent from a real mailbox (Gmail, Outlook, Hostinger email or any SMTP server)."
            action={
              <button className="btn-primary" onClick={() => setEditing('new')}>
                <Plus className="h-4 w-4" /> Connect mailbox
              </button>
            }
          />
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {senders.map((s) => (
            <div key={s.id} className="card p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="font-semibold text-slate-900">{s.label}</h3>
                    {!s.active ? (
                      <Badge tone="gray">Off</Badge>
                    ) : s.lastError ? (
                      <Badge tone="red">
                        <XCircle className="h-3 w-3" /> Connection failed
                      </Badge>
                    ) : s.lastTestedAt ? (
                      <Badge tone="green">
                        <CheckCircle2 className="h-3 w-3" /> Working
                      </Badge>
                    ) : (
                      <Badge tone="amber">Not tested</Badge>
                    )}
                  </div>
                  <p className="truncate text-sm text-slate-600">
                    {s.fromName} &lt;{s.fromEmail}&gt;
                  </p>
                  <p className="text-xs text-slate-400">
                    {s.host}:{s.port}
                    {s.secure ? ' (SSL)' : ''}
                  </p>
                </div>
                <OwnerCell owner={s.owner} />
              </div>
              {s.lastError && <p className="mt-3 rounded-md bg-red-50 p-2 text-xs text-red-700">{s.lastError}</p>}
              <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
                <span>
                  {s.sentToday} of {s.dailyLimit} sent today
                </span>
                {s.lastTestedAt && <span>Tested {formatDate(s.lastTestedAt)}</span>}
              </div>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-100">
                <div className="h-full rounded-full bg-brand-600" style={{ width: `${Math.min(100, (s.sentToday / s.dailyLimit) * 100)}%` }} />
              </div>
              <MailboxReplies sender={s} editable />
              <div className="mt-4 flex gap-2">
                <button className="btn-secondary btn-sm" onClick={() => setTesting(s)}>
                  <Send className="h-4 w-4" /> Test
                </button>
                <button className="btn-secondary btn-sm" onClick={() => setEditing(s)}>
                  <Pencil className="h-4 w-4" /> Edit
                </button>
                <button
                  className="btn-ghost btn-sm ml-auto"
                  aria-label="Remove mailbox"
                  onClick={async () => {
                    if (!(await confirmDialog({ title: `Remove ${s.label}?`, message: 'Campaigns using it will need another mailbox.', confirmLabel: 'Remove' }))) return;
                    try {
                      await remove(s.id).unwrap();
                      toast.success('Mailbox removed');
                    } catch (err) {
                      toast.error(getErrorMessage(err));
                    }
                  }}
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
      <SenderFormModal key={editing === 'new' ? 'new' : editing?.id} open={editing !== null} sender={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />
      {testing && <TestSenderModal sender={testing} defaultTo={user?.email ?? ''} onClose={() => setTesting(null)} />}
    </div>
  );
}

const presets = [
  { id: 'custom', label: 'Other SMTP server', host: '', port: 587, secure: false, note: '' },
  { id: 'gmail', label: 'Gmail / Google Workspace', host: 'smtp.gmail.com', port: 465, secure: true, note: 'Use an app password: Google Account → Security → 2-Step Verification → App passwords.' },
  { id: 'outlook', label: 'Outlook / Microsoft 365', host: 'smtp.office365.com', port: 587, secure: false, note: 'SMTP sending (SMTP AUTH) must be allowed for the mailbox in Microsoft 365 admin.' },
  { id: 'hostinger', label: 'Hostinger email', host: 'smtp.hostinger.com', port: 465, secure: true, note: 'Use the email account password from hPanel → Emails.' },
  { id: 'zoho', label: 'Zoho Mail', host: 'smtp.zoho.com', port: 465, secure: true, note: 'Use an app-specific password if two-factor sign-in is on.' },
];

function SenderFormModal({ open, onClose, sender }: { open: boolean; onClose: () => void; sender: SenderAccount | null }) {
  const { user } = usePermissions();
  const [form, setForm] = useState<SenderInput>(() => ({
    label: sender?.label ?? '',
    fromName: sender?.fromName ?? user?.name ?? '',
    fromEmail: sender?.fromEmail ?? '',
    replyTo: sender?.replyTo ?? '',
    host: sender?.host ?? '',
    port: sender?.port ?? 587,
    secure: sender?.secure ?? false,
    username: sender?.username ?? '',
    password: '',
    dailyLimit: sender?.dailyLimit ?? 200,
    active: sender?.active ?? true,
  }));
  const [preset, setPreset] = useState('custom');
  const [create, { isLoading: creating }] = useCreateSenderMutation();
  const [update, { isLoading: updating }] = useUpdateSenderMutation();
  const set = <K extends keyof SenderInput>(k: K, v: SenderInput[K]) => setForm((f) => ({ ...f, [k]: v }));
  const note = presets.find((p) => p.id === preset)?.note;

  const submit = async () => {
    const body: SenderInput = {
      ...form,
      label: form.label.trim() || form.fromEmail,
      replyTo: form.replyTo?.trim() || null,
      username: form.username?.trim() || form.fromEmail,
      ...(sender && !form.password ? { password: undefined } : {}),
    };
    try {
      if (sender) await update({ id: sender.id, ...body }).unwrap();
      else await create(body).unwrap();
      toast.success(sender ? 'Mailbox saved' : 'Mailbox connected. Send a test to check it works.');
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={sender ? `Edit ${sender.label}` : 'Connect a mailbox'}
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn-primary" onClick={submit} disabled={creating || updating}>
            {(creating || updating) && <Spinner />} Save
          </button>
        </>
      }
    >
      <div className="grid gap-4 sm:grid-cols-2">
        {!sender && (
          <div className="sm:col-span-2">
            <Field label="Email provider" htmlFor="s-preset">
              <select
                id="s-preset"
                className="input"
                value={preset}
                onChange={(e) => {
                  const p = presets.find((x) => x.id === e.target.value)!;
                  setPreset(p.id);
                  if (p.host) setForm((f) => ({ ...f, host: p.host, port: p.port, secure: p.secure }));
                }}
              >
                {presets.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </Field>
            {note && <p className="mt-2 rounded-md bg-sky-50 p-2 text-xs text-sky-800">{note}</p>}
          </div>
        )}
        <Field label="From name" htmlFor="s-fromname">
          <input id="s-fromname" className="input" value={form.fromName} onChange={(e) => set('fromName', e.target.value)} />
        </Field>
        <Field label="From email" htmlFor="s-fromemail">
          <input id="s-fromemail" type="email" className="input" value={form.fromEmail} onChange={(e) => set('fromEmail', e.target.value)} />
        </Field>
        <Field label="SMTP server" htmlFor="s-host">
          <input id="s-host" className="input" value={form.host} onChange={(e) => set('host', e.target.value)} placeholder="smtp.example.com" />
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Port" htmlFor="s-port">
            <input id="s-port" type="number" className="input" value={form.port} onChange={(e) => set('port', Number(e.target.value))} />
          </Field>
          <Field label="Security" htmlFor="s-secure">
            <select id="s-secure" className="input" value={form.secure ? 'ssl' : 'tls'} onChange={(e) => set('secure', e.target.value === 'ssl')}>
              <option value="ssl">SSL (465)</option>
              <option value="tls">STARTTLS (587)</option>
            </select>
          </Field>
        </div>
        <Field label="Username" htmlFor="s-user" hint="Usually the full email address">
          <input id="s-user" className="input" value={form.username ?? ''} onChange={(e) => set('username', e.target.value)} placeholder={form.fromEmail} />
        </Field>
        <Field label="Password" htmlFor="s-pass" hint={sender?.hasPassword ? 'Leave empty to keep the saved password' : 'Stored encrypted'} help={<AppPasswordHelp />}>
          <PasswordInput id="s-pass" autoComplete="new-password" value={form.password} onChange={(e) => set('password', e.target.value)} />
        </Field>
        <Field label="Reply-to (optional)" htmlFor="s-reply">
          <input id="s-reply" type="email" className="input" value={form.replyTo ?? ''} onChange={(e) => set('replyTo', e.target.value)} />
        </Field>
        <Field label="Daily sending limit" htmlFor="s-limit" hint="Keep it low for new mailboxes (30-50/day) to stay out of spam">
          <input id="s-limit" type="number" min={1} max={5000} className="input" value={form.dailyLimit} onChange={(e) => set('dailyLimit', Number(e.target.value))} />
        </Field>
        <Field label="Name in the CRM" htmlFor="s-label">
          <input id="s-label" className="input" value={form.label} onChange={(e) => set('label', e.target.value)} placeholder={form.fromEmail || 'e.g. Priya – Gmail'} />
        </Field>
        {sender && (
          <label className="flex items-center gap-2 self-end pb-2 text-sm">
            <input type="checkbox" checked={form.active} onChange={(e) => set('active', e.target.checked)} /> Mailbox is on
          </label>
        )}
      </div>
    </Modal>
  );
}

function TestSenderModal({ sender, defaultTo, onClose }: { sender: SenderAccount; defaultTo: string; onClose: () => void }) {
  const [to, setTo] = useState(defaultTo);
  const [test, { isLoading }] = useTestSenderMutation();
  const run = async (sendEmail: boolean) => {
    try {
      await test({ id: sender.id, to: sendEmail ? to : undefined }).unwrap();
      toast.success(sendEmail ? `Connected. Test email sent to ${to}.` : 'Connected successfully');
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err), { duration: 10000 });
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="sm"
      title={`Test ${sender.label}`}
      footer={
        <>
          <button className="btn-secondary" disabled={isLoading} onClick={() => run(false)}>
            Check login only
          </button>
          <button className="btn-primary" disabled={isLoading || !to} onClick={() => run(true)}>
            {isLoading && <Spinner />} Send test
          </button>
        </>
      }
    >
      <Field label="Send a test email to" htmlFor="t-to">
        <input id="t-to" type="email" className="input" value={to} onChange={(e) => setTo(e.target.value)} />
      </Field>
    </Modal>
  );
}

// ---------------- Templates ----------------

function Templates() {
  const { canEditTemplate } = usePermissions();
  const { data: templates = [], isLoading } = useGetTemplatesQuery({ channel: 'EMAIL' });
  const [editing, setEditing] = useState<MessageTemplate | null | 'new'>(null);
  const [remove] = useDeleteTemplateMutation();

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-slate-500">Write an email once, then choose it for the first email or a follow-up of any campaign. Your team shares these.</p>
        <button className="btn-primary" onClick={() => setEditing('new')}>
          <Plus className="h-4 w-4" /> New template
        </button>
      </div>
      {isLoading ? (
        <PageLoader />
      ) : !templates.length ? (
        <div className="card">
          <EmptyState
            icon={FileText}
            title="No templates yet"
            description="Write your own, or start from a ready-made one."
            action={
              <button className="btn-primary" onClick={() => setEditing('new')}>
                <Plus className="h-4 w-4" /> New template
              </button>
            }
          />
        </div>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {templates.map((t) => (
            <div key={t.id} className="card flex flex-col p-5">
              <h3 className="font-semibold text-slate-900">{t.name}</h3>
              {t.subject && <p className="mt-1 text-sm font-medium text-slate-700">{t.subject}</p>}
              <p className="mt-2 line-clamp-4 flex-1 whitespace-pre-line text-sm text-slate-600">{t.body}</p>
              <div className="mt-3 flex items-center gap-2 text-xs text-slate-500">
                {t.createdBy?.name} · {formatDate(t.updatedAt, false)}
                {canEditTemplate(t.createdById) && (
                  <span className="ml-auto flex gap-1">
                    <button className="btn-ghost btn-sm" onClick={() => setEditing(t)} aria-label={`Edit ${t.name}`} title="Edit">
                      <Pencil className="h-4 w-4" />
                    </button>
                    <button
                      className="btn-ghost btn-sm text-red-600"
                      aria-label={`Delete ${t.name}`}
                      title="Delete"
                      onClick={async () => {
                        if (!(await confirmDialog({ title: `Delete "${t.name}"?`, message: 'Campaigns that used it keep their text. This cannot be undone.' }))) return;
                        try {
                          await remove(t.id).unwrap();
                        } catch (err) {
                          toast.error(getErrorMessage(err));
                        }
                      }}
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      {editing && <TemplateFormModal template={editing === 'new' ? null : editing} onClose={() => setEditing(null)} />}
    </div>
  );
}

/** How to get the password Gmail needs here, shown from the icon next to the password field. */
function AppPasswordHelp() {
  const link = (href: string) => (
    <a href={href} target="_blank" rel="noopener noreferrer" className="break-all font-medium text-brand-700 hover:underline">
      {href.replace('https://', '')}
    </a>
  );
  return (
    <HelpTip label="How to get a Gmail app password">
      <p className="mb-2 text-sm font-semibold text-slate-900">Gmail: get the app password</p>
      <ol className="list-decimal space-y-1.5 pl-4">
        <li>Sign in to the Google account you want to send from, and open {link('https://myaccount.google.com/security')}.</li>
        <li>
          Turn on <b>2-Step Verification</b> if it's off. App passwords aren't available without it.
        </li>
        <li>Open {link('https://myaccount.google.com/apppasswords')}.</li>
        <li>
          Type a name, such as <b>Missive CRM</b>, and click <b>Create</b>.
        </li>
        <li>Copy the 16-letter password. Google shows it only once.</li>
      </ol>
    </HelpTip>
  );
}
