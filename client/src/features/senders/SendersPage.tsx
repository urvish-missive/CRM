import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { AtSign, CheckCircle2, Pencil, Plus, RefreshCw, Send, Star, Trash2, XCircle } from 'lucide-react';
import { Badge, EmptyState, Field, Modal, PageHeader, PageLoader, Spinner } from '@/components/ui';
import { cn, formatDate, getErrorMessage } from '@/lib/utils';
import type { Sender, SenderProvider } from '@/types';
import {
  useCreateSenderMutation,
  useDeleteSenderMutation,
  useGetSendersQuery,
  useMakeDefaultSenderMutation,
  useTestSenderMutation,
  useUpdateSenderMutation,
  useVerifySenderMutation,
} from './sendersApi';

interface Preset {
  label: string;
  host: string;
  port: number;
  secure: boolean;
  username?: string;
  help: string;
}

/** SMTP settings for the common providers, so people only type their credentials. */
export const PROVIDER_PRESETS: Record<SenderProvider, Preset> = {
  gmail: {
    label: 'Gmail / Google Workspace',
    host: 'smtp.gmail.com',
    port: 465,
    secure: true,
    help: 'Turn on 2-Step Verification, then create an App Password (Google Account → Security → App passwords) and paste it below. Your normal password will not work.',
  },
  outlook: {
    label: 'Outlook / Microsoft 365',
    host: 'smtp.office365.com',
    port: 587,
    secure: false,
    help: 'Use your full email as the username. If your account has MFA, create an app password. Your admin may need to enable "Authenticated SMTP" for the mailbox.',
  },
  zoho: {
    label: 'Zoho Mail',
    host: 'smtp.zoho.com',
    port: 465,
    secure: true,
    help: 'Use your Zoho email and an application-specific password (Zoho Accounts → Security → App Passwords).',
  },
  sendgrid: {
    label: 'SendGrid',
    host: 'smtp.sendgrid.net',
    port: 587,
    secure: false,
    username: 'apikey',
    help: 'The username is literally "apikey". The password is a SendGrid API key with Mail Send permission. The From address must be a verified sender in SendGrid.',
  },
  ses: {
    label: 'Amazon SES',
    host: 'email-smtp.us-east-1.amazonaws.com',
    port: 587,
    secure: false,
    help: 'Change the region in the host if needed. Use SMTP credentials created in the SES console (not your AWS access keys). The From address/domain must be verified.',
  },
  mailgun: {
    label: 'Mailgun',
    host: 'smtp.mailgun.org',
    port: 587,
    secure: false,
    help: 'Use the SMTP login and password from Mailgun → Sending → Domain settings → SMTP credentials. EU accounts use smtp.eu.mailgun.org.',
  },
  brevo: {
    label: 'Brevo (Sendinblue)',
    host: 'smtp-relay.brevo.com',
    port: 587,
    secure: false,
    help: 'Use your Brevo SMTP login and an SMTP key (Brevo → SMTP & API → SMTP).',
  },
  postmark: {
    label: 'Postmark',
    host: 'smtp.postmarkapp.com',
    port: 587,
    secure: false,
    help: 'Use a Server API token as both the username and the password. The From address must be a verified sender signature.',
  },
  smtp: {
    label: 'Other SMTP server',
    host: '',
    port: 587,
    secure: false,
    help: 'Port 465 uses SSL from the start (SSL on). Port 587 upgrades with STARTTLS (SSL off). For local testing with Mailpit use localhost, port 1025, SSL off, no username.',
  },
};

const schema = z.object({
  provider: z.enum(['gmail', 'outlook', 'zoho', 'sendgrid', 'ses', 'mailgun', 'brevo', 'postmark', 'smtp']),
  label: z.string().trim().min(1, 'Give this sender a name').max(100),
  fromName: z.string().trim().min(1, 'Required').max(100),
  fromEmail: z.string().trim().email('Enter a valid email'),
  replyTo: z.union([z.literal(''), z.string().trim().email('Enter a valid email')]),
  host: z.string().trim().min(1, 'Required'),
  port: z.coerce.number().int().min(1).max(65535),
  secure: z.boolean(),
  username: z.string().trim().max(191),
  password: z.string().max(1000),
});
type FormValues = z.infer<typeof schema>;

function SenderFormModal({ open, onClose, sender }: { open: boolean; onClose: () => void; sender: Sender | null }) {
  const [create, { isLoading: creating }] = useCreateSenderMutation();
  const [update, { isLoading: updating }] = useUpdateSenderMutation();
  const {
    register,
    handleSubmit,
    reset,
    setValue,
    watch,
    formState: { errors },
  } = useForm<FormValues>({ resolver: zodResolver(schema) });

  useEffect(() => {
    if (!open) return;
    reset(
      sender
        ? {
            provider: sender.provider,
            label: sender.label,
            fromName: sender.fromName,
            fromEmail: sender.fromEmail,
            replyTo: sender.replyTo ?? '',
            host: sender.host,
            port: sender.port,
            secure: sender.secure,
            username: sender.username ?? '',
            password: '',
          }
        : {
            provider: 'gmail',
            label: '',
            fromName: '',
            fromEmail: '',
            replyTo: '',
            host: PROVIDER_PRESETS.gmail.host,
            port: PROVIDER_PRESETS.gmail.port,
            secure: PROVIDER_PRESETS.gmail.secure,
            username: '',
            password: '',
          },
    );
  }, [open, sender, reset]);

  const provider = watch('provider');
  const fromEmail = watch('fromEmail');
  const preset = PROVIDER_PRESETS[provider ?? 'gmail'];

  const pickProvider = (p: SenderProvider) => {
    const pr = PROVIDER_PRESETS[p];
    setValue('provider', p);
    setValue('host', pr.host);
    setValue('port', pr.port);
    setValue('secure', pr.secure);
    if (pr.username) setValue('username', pr.username);
  };

  const onSubmit = handleSubmit(async (v) => {
    const body = {
      ...v,
      replyTo: v.replyTo || null,
      // Mailbox providers log in with the email address itself.
      username: v.username || (['gmail', 'outlook', 'zoho'].includes(v.provider) ? v.fromEmail : null),
      password: v.password || undefined,
    };
    try {
      const saved = sender ? await update({ id: sender.id, ...body }).unwrap() : await create(body).unwrap();
      if (saved.status === 'VERIFIED') toast.success('Connected and verified');
      else toast.error(`Saved, but the connection failed: ${saved.lastError ?? 'unknown error'}`, { duration: 10000 });
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  });

  const busy = creating || updating;

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={sender ? 'Edit sender' : 'Connect a sender email'}
      description="Emails are sent through this account's SMTP server. Credentials are encrypted at rest."
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="sender-form" className="btn-primary" disabled={busy}>
            {busy && <Spinner />} {sender ? 'Save & verify' : 'Connect & verify'}
          </button>
        </>
      }
    >
      <form id="sender-form" onSubmit={onSubmit} className="space-y-4">
        <div>
          <p className="label">Provider</p>
          <div className="grid grid-cols-3 gap-2">
            {(Object.keys(PROVIDER_PRESETS) as SenderProvider[]).map((p) => (
              <button
                key={p}
                type="button"
                onClick={() => pickProvider(p)}
                className={cn(
                  'rounded-lg border px-2 py-2 text-xs font-medium transition',
                  provider === p
                    ? 'border-brand-600 bg-brand-50 text-brand-800 ring-1 ring-brand-600'
                    : 'border-slate-200 text-slate-600 hover:border-slate-300',
                )}
              >
                {PROVIDER_PRESETS[p].label}
              </button>
            ))}
          </div>
          <p className="mt-2 rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-800">{preset.help}</p>
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Sender name (internal)" error={errors.label?.message}>
            <input className="input" placeholder="Marketing Gmail" {...register('label')} />
          </Field>
          <Field label="From name" error={errors.fromName?.message} hint="What recipients see">
            <input className="input" placeholder="Acme Team" {...register('fromName')} />
          </Field>
          <Field label="From email" error={errors.fromEmail?.message}>
            <input className="input" type="email" placeholder="hello@acme.com" {...register('fromEmail')} />
          </Field>
          <Field label="Reply-to (optional)" error={errors.replyTo?.message}>
            <input className="input" type="email" placeholder="support@acme.com" {...register('replyTo')} />
          </Field>
        </div>

        <details className="rounded-lg border border-slate-200 p-3" open={provider === 'smtp' || provider === 'ses'}>
          <summary className="cursor-pointer text-sm font-medium text-slate-700">SMTP server settings</summary>
          <div className="mt-3 grid gap-4 sm:grid-cols-3">
            <div className="sm:col-span-2">
              <Field label="Host" error={errors.host?.message}>
                <input className="input" {...register('host')} />
              </Field>
            </div>
            <Field label="Port" error={errors.port?.message}>
              <input className="input" type="number" {...register('port')} />
            </Field>
          </div>
          <label className="mt-3 flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" className="rounded border-slate-300" {...register('secure')} />
            Use SSL/TLS from the start (port 465)
          </label>
        </details>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field
            label="Username"
            error={errors.username?.message}
            hint={['gmail', 'outlook', 'zoho'].includes(provider) ? `Defaults to ${fromEmail || 'the from email'}` : undefined}
          >
            <input className="input" autoComplete="off" {...register('username')} />
          </Field>
          <Field
            label={provider === 'sendgrid' || provider === 'postmark' ? 'API key / token' : 'Password / app password'}
            error={errors.password?.message}
            hint={sender?.hasPassword ? 'Leave empty to keep the saved password' : undefined}
          >
            <input className="input" type="password" autoComplete="new-password" {...register('password')} />
          </Field>
        </div>
      </form>
    </Modal>
  );
}

function TestSenderModal({ sender, onClose }: { sender: Sender | null; onClose: () => void }) {
  const [to, setTo] = useState('');
  const [send, { isLoading }] = useTestSenderMutation();
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!sender) return;
    try {
      await send({ id: sender.id, to }).unwrap();
      toast.success(`Test email sent to ${to}`);
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err), { duration: 10000 });
    }
  };
  return (
    <Modal
      open={Boolean(sender)}
      onClose={onClose}
      size="sm"
      title="Send a test email"
      description={sender ? `From ${sender.fromName} <${sender.fromEmail}>` : undefined}
      footer={
        <button type="submit" form="test-sender" className="btn-primary" disabled={isLoading || !to}>
          {isLoading && <Spinner />} Send test
        </button>
      }
    >
      <form id="test-sender" onSubmit={submit}>
        <Field label="Send to">
          <input className="input" type="email" required value={to} onChange={(e) => setTo(e.target.value)} placeholder="you@example.com" />
        </Field>
      </form>
    </Modal>
  );
}

export default function SendersPage() {
  const { data: senders, isLoading } = useGetSendersQuery();
  const [verify, { isLoading: verifying, originalArgs: verifyingId }] = useVerifySenderMutation();
  const [makeDefault] = useMakeDefaultSenderMutation();
  const [remove] = useDeleteSenderMutation();
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Sender | null>(null);
  const [testing, setTesting] = useState<Sender | null>(null);

  const openForm = (s: Sender | null) => {
    setEditing(s);
    setFormOpen(true);
  };

  const onVerify = async (s: Sender) => {
    try {
      const r = await verify(s.id).unwrap();
      if (r.status === 'VERIFIED') toast.success('Connection verified');
      else toast.error(r.lastError ?? 'Verification failed', { duration: 10000 });
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const onDelete = async (s: Sender) => {
    if (!confirm(`Remove sender "${s.label}"? Campaigns using it will fall back to your default sender.`)) return;
    try {
      await remove(s.id).unwrap();
      toast.success('Sender removed');
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <>
      <PageHeader
        title="Sender emails"
        description="Connect the mailboxes or email services your campaigns send from."
        actions={
          <button className="btn-primary" onClick={() => openForm(null)}>
            <Plus className="h-4 w-4" /> Connect sender
          </button>
        }
      />

      {isLoading ? (
        <PageLoader />
      ) : !senders?.length ? (
        <div className="card">
          <EmptyState
            icon={AtSign}
            title="No sender connected yet"
            description="Until you connect one, emails go through the server's default SMTP settings (Mailpit in development)."
            action={
              <button className="btn-primary" onClick={() => openForm(null)}>
                <Plus className="h-4 w-4" /> Connect your first sender
              </button>
            }
          />
        </div>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {senders.map((s) => (
            <div key={s.id} className="card p-5">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h3 className="truncate font-semibold text-slate-900">{s.label}</h3>
                    {s.isDefault && (
                      <Badge tone="teal">
                        <Star className="h-3 w-3" /> Default
                      </Badge>
                    )}
                  </div>
                  <p className="mt-0.5 truncate text-sm text-slate-600">
                    {s.fromName} &lt;{s.fromEmail}&gt;
                  </p>
                  <p className="mt-0.5 text-xs text-slate-400">
                    {PROVIDER_PRESETS[s.provider].label} · {s.host}:{s.port}
                    {s.secure ? ' · SSL' : ''}
                  </p>
                </div>
                {s.status === 'VERIFIED' ? (
                  <Badge tone="green">
                    <CheckCircle2 className="h-3 w-3" /> Verified
                  </Badge>
                ) : s.status === 'FAILED' ? (
                  <Badge tone="red">
                    <XCircle className="h-3 w-3" /> Failed
                  </Badge>
                ) : (
                  <Badge>Unverified</Badge>
                )}
              </div>
              {s.status === 'FAILED' && s.lastError && (
                <p className="mt-3 rounded-md bg-red-50 px-3 py-2 text-xs text-red-700">{s.lastError}</p>
              )}
              {s.verifiedAt && s.status === 'VERIFIED' && (
                <p className="mt-2 text-xs text-slate-400">Last verified {formatDate(s.verifiedAt)}</p>
              )}
              <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-100 pt-3">
                <button className="btn-secondary btn-sm" onClick={() => onVerify(s)} disabled={verifying}>
                  {verifying && verifyingId === s.id ? <Spinner /> : <RefreshCw className="h-3.5 w-3.5" />} Verify
                </button>
                <button className="btn-secondary btn-sm" onClick={() => setTesting(s)}>
                  <Send className="h-3.5 w-3.5" /> Send test
                </button>
                {!s.isDefault && (
                  <button
                    className="btn-secondary btn-sm"
                    onClick={() =>
                      makeDefault(s.id)
                        .unwrap()
                        .then(() => toast.success(`${s.label} is now the default sender`))
                        .catch((e) => toast.error(getErrorMessage(e)))
                    }
                  >
                    <Star className="h-3.5 w-3.5" /> Make default
                  </button>
                )}
                <button className="btn-ghost btn-sm" onClick={() => openForm(s)}>
                  <Pencil className="h-3.5 w-3.5" /> Edit
                </button>
                <button className="btn-ghost btn-sm text-red-600 hover:bg-red-50 hover:text-red-700" onClick={() => onDelete(s)}>
                  <Trash2 className="h-3.5 w-3.5" /> Remove
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <SenderFormModal open={formOpen} onClose={() => setFormOpen(false)} sender={editing} />
      <TestSenderModal sender={testing} onClose={() => setTesting(null)} />
    </>
  );
}
