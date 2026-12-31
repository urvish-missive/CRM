import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, ExternalLink, Minus, Upload } from 'lucide-react';
import { toast } from 'sonner';
import { Spinner } from '@/components/ui';
import { cn, getErrorMessage } from '@/lib/utils';
import { useSyncConnectionsMutation } from './linkedinApi';

const Out = ({ href, children }: { href: string; children: string }) => (
  <a href={href} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-brand-700 hover:underline">
    {children} <ExternalLink className="h-3 w-3" />
  </a>
);

const parts: { what: string; how: string; auto: boolean }[] = [
  { what: 'Write each note and message', how: 'Templates or AI, from campaigns and automation rules', auto: true },
  { what: 'Decide who is next and when', how: 'Campaign steps with waits, and rules', auto: true },
  { what: 'Send the request or message', how: 'You: one click copies it and opens the profile', auto: false },
  { what: 'Know who accepted', how: 'Sync your connections above, about once a week', auto: true },
  { what: 'Follow up after they accept', how: 'The rule "Message new connections" prepares it', auto: true },
  { what: 'Bring in leads from LinkedIn ads', how: 'Lead Gen Forms through Zapier or Make', auto: true },
];

/** LinkedIn page → Connect: sync connections from LinkedIn's own export, and how the pieces fit together. */
export function LinkedInConnect() {
  const input = useRef<HTMLInputElement>(null);
  const [addNew, setAddNew] = useState(false);
  const [sync, { isLoading, data: result }] = useSyncConnectionsMutation();

  const upload = async (file: File | undefined) => {
    if (!file) return;
    try {
      const r = await sync({ file, addNew }).unwrap();
      toast.success(`${r.newlyConnected} newly connected${r.added ? `, ${r.added} added` : ''}`);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      if (input.current) input.current.value = '';
    }
  };

  return (
    <div className="space-y-6">
      <section className="card p-5">
        <h2 className="font-semibold text-slate-900">Sync your connections</h2>
        <p className="mt-1 text-sm text-slate-600">Upload the connections file from LinkedIn. Leads who accepted your request are marked as connected, and your rules take it from there.</p>
        <ol className="mt-4 list-decimal space-y-2 pl-5 text-sm text-slate-700">
          <li>
            On LinkedIn open <Out href="https://www.linkedin.com/mypreferences/d/download-my-data">Get a copy of your data</Out>.
          </li>
          <li>Choose the option for specific data, tick only Connections, and request the archive.</li>
          <li>LinkedIn emails you a link when it is ready. Download the zip and open it.</li>
          <li>
            Upload the file called <span className="font-mono text-xs">Connections.csv</span> here.
          </li>
        </ol>
        <label className="mt-4 flex items-start gap-2 text-sm text-slate-700">
          <input type="checkbox" className="mt-0.5" checked={addNew} onChange={(e) => setAddNew(e.target.checked)} />
          <span>
            Also add connections who are not in the CRM yet as new leads
            <span className="block text-xs text-slate-500">Leave this off if your connections include friends and colleagues.</span>
          </span>
        </label>
        <input ref={input} type="file" accept=".csv,text/csv" className="hidden" aria-label="Connections file" onChange={(e) => void upload(e.target.files?.[0])} />
        <button className="btn-primary mt-4" disabled={isLoading} onClick={() => input.current?.click()}>
          {isLoading ? <Spinner /> : <Upload className="h-4 w-4" />} Upload Connections.csv
        </button>
        {result && (
          <p role="status" className="mt-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800 ring-1 ring-emerald-200">
            In the file: {result.inFile}. Already in your CRM: {result.matched}. Newly marked as connected: {result.newlyConnected}.{' '}
            {result.added ? `Added as new leads: ${result.added}.` : `Not in the CRM: ${result.notInCrm}.`}
          </p>
        )}
      </section>

      <section className="card p-5">
        <h2 className="font-semibold text-slate-900">What runs by itself</h2>
        <ul className="mt-3 divide-y divide-slate-100 text-sm">
          {parts.map((p) => (
            <li key={p.what} className="flex items-start gap-3 py-2.5">
              <span className={cn('mt-0.5 rounded-full p-0.5', p.auto ? 'bg-emerald-100 text-emerald-700' : 'bg-amber-100 text-amber-700')}>
                {p.auto ? <Check className="h-3.5 w-3.5" aria-label="Handled by the CRM" /> : <Minus className="h-3.5 w-3.5" aria-label="Done by you" />}
              </span>
              <span className="min-w-0">
                <span className="block font-medium text-slate-900">{p.what}</span>
                <span className="block text-slate-500">{p.how}</span>
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-sm text-slate-600">
          Sending stays with you because LinkedIn only lets approved partners send through its system, and tools that click for you can get an account restricted.{' '}
          <Out href="https://www.linkedin.com/help/linkedin/answer/a1341387">LinkedIn's rules</Out>
        </p>
        <Link to="/automations" className="btn-secondary mt-4">
          Set up automation rules
        </Link>
      </section>

      <section className="card p-5">
        <h2 className="font-semibold text-slate-900">Leads from LinkedIn ads</h2>
        <p className="mt-1 text-sm text-slate-600">If you advertise with LinkedIn Lead Gen Forms, new leads can land here by themselves through Zapier or Make.</p>
        <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm text-slate-700">
          <li>
            An admin turns on website forms in <Link to="/settings" className="text-brand-700 hover:underline">Settings</Link>, which gives you the CRM address and key.
          </li>
          <li>In Zapier or Make, start with "New lead in LinkedIn Lead Gen Forms".</li>
          <li>
            Add a webhook step that sends a POST with JSON to the CRM address, with the header <span className="font-mono text-xs">X-CRM-Key</span> set to your key.
          </li>
          <li>
            Use this body, and fill in the values from the lead:
            <pre className="mt-2 overflow-x-auto rounded-lg bg-slate-50 p-3 text-xs ring-1 ring-slate-200">{`{
  "source": "LinkedIn Lead Gen Form",
  "fields": {
    "first name": "", "last name": "", "email": "",
    "phone": "", "company": "", "job title": ""
  }
}`}</pre>
          </li>
        </ol>
        <p className="mt-3 text-sm text-slate-500">This works once the CRM is online. Zapier and Make can't reach a CRM that runs on your own computer.</p>
      </section>
    </div>
  );
}
