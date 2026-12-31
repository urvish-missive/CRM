import { useState } from 'react';
import { AlertTriangle, Copy, Download, Eye, EyeOff, Globe, RefreshCw } from 'lucide-react';
import { withLoader } from '@/app/loading';
import { toast } from 'sonner';
import { Spinner } from '@/components/ui';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { useAppSelector } from '@/app/hooks';
import { getErrorMessage } from '@/lib/utils';
import { useCreateFormKeyMutation, useGetFormsQuery, useTurnOffFormsMutation } from './settingsApi';

const copy = async (text: string, what: string) => {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${what} copied`);
  } catch {
    toast.error('Could not copy. Select the text and copy it by hand.');
  }
};

/** Settings → Website forms: connect a WordPress Contact Form 7 form so submissions become leads. */
export function WebsiteFormsSection({ Section }: { Section: React.ComponentType<{ title: string; description?: string; children: React.ReactNode }> }) {
  const { data, isLoading } = useGetFormsQuery();
  const [createKey, { isLoading: creating }] = useCreateFormKeyMutation();
  const [turnOff, { isLoading: stopping }] = useTurnOffFormsMutation();
  const [showKey, setShowKey] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const token = useAppSelector((s) => s.auth.token);

  const enable = async () => {
    try {
      await createKey().unwrap();
      toast.success('Website forms turned on');
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const regenerate = async () => {
    const ok = await confirmDialog({
      title: 'Make a new form key?',
      message: 'The old key stops working straight away. Download the plugin again, or paste the new key in WordPress under Settings → CRM Forms.',
      confirmLabel: 'Make new key',
    });
    if (ok) await enable();
  };

  const disable = async () => {
    const ok = await confirmDialog({
      title: 'Turn off website forms?',
      message: 'New form submissions will be refused until you turn this on again. Leads already received stay.',
      confirmLabel: 'Turn off',
    });
    if (!ok) return;
    try {
      await turnOff().unwrap();
      toast.success('Website forms turned off');
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const download = async () => {
    setDownloading(true);
    try {
      const res = await withLoader(fetch(`${import.meta.env.VITE_API_URL || '/api'}/workspace/forms/wordpress-plugin`, {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
      }));
      if (!res.ok) throw new Error('Could not build the plugin');
      const url = URL.createObjectURL(await res.blob());
      const a = document.createElement('a');
      a.href = url;
      a.download = 'crm-forms.zip';
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setDownloading(false);
    }
  };

  return (
    <Section title="Website forms" description="Leads from your WordPress contact form land here automatically, as new contacts with the message saved as a note.">
      {isLoading || !data ? (
        <Spinner />
      ) : !data.enabled ? (
        <div className="flex flex-wrap items-center gap-3">
          <button className="btn-primary" onClick={() => void enable()} disabled={creating}>
            {creating ? <Spinner /> : <Globe className="h-4 w-4" />} Connect my website
          </button>
          <span className="text-sm text-slate-500">Works with Contact Form 7.</span>
        </div>
      ) : (
        <div className="space-y-5">
          {data.local && (
            <div className="flex gap-2 rounded-lg bg-amber-50 p-3 text-sm text-amber-800 ring-1 ring-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                This CRM is running on your computer ({new URL(data.endpoint).host}), so your website can't reach it yet. Set it up now; leads start
                arriving once the CRM is online and you download the plugin again with its public address.
              </p>
            </div>
          )}

          <ol className="space-y-4 text-sm text-slate-700">
            <li>
              <p className="font-medium text-slate-900">1. Download the WordPress plugin</p>
              <p className="mb-2 text-slate-500">Your CRM address and key are already inside it.</p>
              <button className="btn-primary" onClick={() => void download()} disabled={downloading}>
                {downloading ? <Spinner /> : <Download className="h-4 w-4" />} Download crm-forms.zip
              </button>
            </li>
            <li>
              <p className="font-medium text-slate-900">2. Install it in WordPress</p>
              <p className="text-slate-500">
                Plugins → Add New → Upload Plugin → choose <span className="font-mono text-xs">crm-forms.zip</span> → Install Now → Activate.
              </p>
            </li>
            <li>
              <p className="font-medium text-slate-900">3. Send a test</p>
              <p className="text-slate-500">
                In WordPress go to Settings → CRM Forms and click <em>Send a test lead</em>, or fill in your contact form. The person shows up in Contacts
                with the source "Website: form name".
              </p>
            </li>
          </ol>

          <div className="grid gap-3 rounded-lg bg-slate-50 p-4 ring-1 ring-slate-200">
            <p className="text-xs font-medium uppercase tracking-wide text-slate-400">For setting it up by hand</p>
            <div>
              <p className="mb-1 text-xs text-slate-500">CRM address</p>
              <div className="flex gap-2">
                <input className="input font-mono text-xs" readOnly value={data.endpoint} onFocus={(e) => e.target.select()} />
                <button className="btn-secondary btn-sm" onClick={() => void copy(data.endpoint, 'Address')} aria-label="Copy address">
                  <Copy className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div>
              <p className="mb-1 text-xs text-slate-500">Form key (keep it private)</p>
              <div className="flex gap-2">
                <input
                  className="input font-mono text-xs"
                  readOnly
                  type={showKey ? 'text' : 'password'}
                  value={data.key ?? ''}
                  onFocus={(e) => e.target.select()}
                />
                <button className="btn-secondary btn-sm" onClick={() => setShowKey((s) => !s)} aria-label={showKey ? 'Hide key' : 'Show key'}>
                  {showKey ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
                <button className="btn-secondary btn-sm" onClick={() => void copy(data.key ?? '', 'Key')} aria-label="Copy key">
                  <Copy className="h-4 w-4" />
                </button>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-3 text-sm">
            <span className="text-slate-500">
              {data.received} lead{data.received === 1 ? '' : 's'} received from website forms so far.
            </span>
            <button className="btn-ghost btn-sm ml-auto" onClick={() => void regenerate()} disabled={creating}>
              <RefreshCw className="h-4 w-4" /> New key
            </button>
            <button className="btn-ghost btn-sm text-red-600" onClick={() => void disable()} disabled={stopping}>
              Turn off
            </button>
          </div>
        </div>
      )}
    </Section>
  );
}
