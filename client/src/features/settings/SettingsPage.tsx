import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Trash2, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Field, PageHeader, PasswordInput, Spinner } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { useAppSelector } from '@/app/hooks';
import { selectWorkspace } from '@/features/auth/authSlice';
import { useUpdateProfileMutation } from '@/features/auth/authApi';
import { getErrorMessage } from '@/lib/utils';
import { DeleteAccountSection } from './DeleteAccountSection';
import { WebsiteFormsSection } from './WebsiteFormsSection';
import {
  useGetSampleDataQuery,
  useRemoveSampleDataMutation,
  useUpdateWorkspaceMutation,
} from './settingsApi';
import { confirmDialog } from '@/components/ui/ConfirmDialog';

export default function SettingsPage() {
  const { isAdmin } = usePermissions();
  return (
    <div>
      <PageHeader title="Settings" />
      <div className="space-y-6">
        <ProfileSection />
        {isAdmin && <WorkspaceSection />}
        {isAdmin && <WebsiteFormsSection Section={Section} />}
        {isAdmin && <DataSection />}
        <DeleteAccountSection Section={Section} />
      </div>
    </div>
  );
}

function Section({ title, description, children }: { title: string; description?: string; children: React.ReactNode }) {
  return (
    <section className="card grid w-full gap-6 p-6 lg:grid-cols-[18rem_minmax(0,1fr)]">
      <div>
        <h2 className="text-base font-semibold text-slate-900">{title}</h2>
        {description && <p className="mt-1 text-sm text-slate-500">{description}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

function ProfileSection() {
  const { user } = usePermissions();
  const [update, { isLoading }] = useUpdateProfileMutation();
  const [name, setName] = useState(user?.name ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [currentPassword, setCurrent] = useState('');
  const [newPassword, setNew] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const emailChanged = email.trim().toLowerCase() !== (user?.email ?? '');
      await update({
        name: name.trim(),
        ...(emailChanged && { email: email.trim() }),
        ...((newPassword || emailChanged) && { currentPassword }),
        ...(newPassword && { newPassword }),
      }).unwrap();
      toast.success(emailChanged ? 'Saved. Sign in with your new email from now on.' : newPassword ? 'Profile and password updated' : 'Profile updated');
      setCurrent('');
      setNew('');
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <Section title="Your profile" description="Your name, the email you sign in with, and your password.">
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" htmlFor="p-name">
          <input id="p-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={100} />
        </Field>
        <Field label="Sign-in email" htmlFor="p-email">
          <input id="p-email" type="email" autoComplete="email" className="input" value={email} onChange={(e) => setEmail(e.target.value)} maxLength={191} />
        </Field>
        <Field label="Current password" htmlFor="p-cur" hint="Needed to change your email or password">
          <PasswordInput id="p-cur" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrent(e.target.value)} />
        </Field>
        <Field label="New password" htmlFor="p-new" hint="At least 8 characters">
          <PasswordInput id="p-new" autoComplete="new-password" value={newPassword} onChange={(e) => setNew(e.target.value)} />
        </Field>
        <div className="sm:col-span-2">
          <button className="btn-primary" disabled={isLoading}>
            {isLoading && <Spinner />} Save profile
          </button>
        </div>
      </form>
    </Section>
  );
}

function WorkspaceSection() {
  const workspace = useAppSelector(selectWorkspace);
  const [update, { isLoading }] = useUpdateWorkspaceMutation();
  const [name, setName] = useState(workspace?.name ?? '');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      await update({ name: name.trim() }).unwrap();
      toast.success('Workspace updated');
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <Section title="Workspace" description="Shared by everyone on your team.">
      <form onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Company name" htmlFor="w-name">
          <input id="w-name" className="input" value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
        </Field>
        <div className="sm:col-span-2">
          <button className="btn-primary" disabled={isLoading}>
            {isLoading && <Spinner />} Save workspace
          </button>
        </div>
      </form>
    </Section>
  );
}

function DataSection() {
  const { data: counts } = useGetSampleDataQuery();
  const [remove, { isLoading }] = useRemoveSampleDataMutation();
  const total = counts ? counts.companies + counts.contacts + counts.teammates : 0;

  const run = async () => {
    if (!counts) return;
    const ok = await confirmDialog({
      title: 'Delete the sample data for good?',
      message: `${counts.contacts} contacts, ${counts.companies} companies (with their notes) and ${counts.teammates} demo teammates.\n\nYour own account and anything you imported or added yourself stay. This cannot be undone.`,
      confirmLabel: 'Delete sample data',
    });
    if (!ok) return;
    try {
      const r = await remove().unwrap();
      toast.success(`Removed ${r.contacts} contacts, ${r.companies} companies and ${r.teammates} demo teammates`);
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <Section title="Data" description="Bring in your own prospects and clear out the demo records the app started with.">
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="flex flex-col justify-between gap-3 rounded-lg p-4 ring-1 ring-slate-200">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Import contacts</h3>
            <p className="mt-1 text-sm text-slate-500">
              Upload an Excel (.xlsx) or CSV file. Every sheet is read, and existing contacts are updated, not duplicated.
            </p>
          </div>
          <Link to="/contacts?import=1" className="btn-primary self-start">
            <Upload className="h-4 w-4" /> Upload a file
          </Link>
        </div>
        <div className="flex flex-col justify-between gap-3 rounded-lg p-4 ring-1 ring-slate-200">
          <div>
            <h3 className="text-sm font-semibold text-slate-900">Remove sample data</h3>
            <p className="mt-1 text-sm text-slate-500">
              {!counts
                ? 'Checking for sample records…'
                : total === 0
                  ? 'No sample data left. Everything here is your own.'
                  : `${counts.contacts} contacts, ${counts.companies} companies and ${counts.teammates} demo teammates came with the demo. Your own account and your imports stay.`}
            </p>
          </div>
          <button className="btn-danger self-start" onClick={run} disabled={isLoading || !counts || total === 0}>
            {isLoading ? <Spinner /> : <Trash2 className="h-4 w-4" />} Remove sample data
          </button>
        </div>
      </div>
    </Section>
  );
}
