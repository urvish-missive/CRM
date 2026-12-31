import { useState } from 'react';
import { toast } from 'sonner';
import { CheckCircle2, Upload } from 'lucide-react';
import { Modal, Spinner } from '@/components/ui';
import { formatNumber, getErrorMessage } from '@/lib/utils';
import type { ImportResult } from '@/types';
import { useImportContactsMutation } from './contactsApi';

export function ImportContactsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const [importContacts, { isLoading }] = useImportContactsMutation();
  const [file, setFile] = useState<File | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);

  const close = () => {
    setFile(null);
    setResult(null);
    onClose();
  };

  const submit = async () => {
    if (!file) return;
    try {
      const r = await importContacts(file).unwrap();
      setResult(r);
      toast.success(`Imported ${formatNumber(r.created + r.updated)} contacts`);
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <Modal
      open={open}
      onClose={close}
      size="lg"
      title="Import contacts"
      description="Upload an Excel file (.xlsx, every sheet is imported) or a CSV. Importing the same file again updates contacts instead of adding duplicates."
      footer={
        result ? (
          <button className="btn-primary" onClick={close}>
            Done
          </button>
        ) : (
          <>
            <button className="btn-secondary" onClick={close}>
              Cancel
            </button>
            <button className="btn-primary" onClick={submit} disabled={!file || isLoading}>
              {isLoading ? <Spinner /> : <Upload className="h-4 w-4" />} {isLoading ? 'Importing…' : 'Import'}
            </button>
          </>
        )
      }
    >
      {result ? (
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-emerald-700">
            <CheckCircle2 className="h-5 w-5" /> <span className="font-medium">Import complete</span>
          </div>
          {result.sheets.some((s) => s.name) && (
            <p className="text-sm text-slate-600">
              Read {result.sheets.map((s) => `${s.name} (${formatNumber(s.rows)} rows)`).join(', ')}.
            </p>
          )}
          <dl className="grid grid-cols-2 gap-3 text-center sm:grid-cols-4">
            {[
              ['Contacts added', result.created],
              ['Contacts updated', result.updated],
              ['Company-only rows', result.companiesOnly],
              ['Skipped', result.skipped],
            ].map(([label, n]) => (
              <div key={label} className="rounded-lg bg-slate-50 p-3">
                <dt className="text-xs text-slate-500">{label}</dt>
                <dd className="text-lg font-semibold">{formatNumber(Number(n))}</dd>
              </div>
            ))}
          </dl>
          {result.companiesOnly > 0 && (
            <p className="text-xs text-slate-500">Rows with a company but no person were saved under Companies.</p>
          )}
          {result.errors.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-medium text-red-700">Not imported</p>
              <ul className="max-h-32 overflow-y-auto rounded-lg bg-red-50 p-3 text-xs text-red-700">
                {result.errors.map((e, i) => (
                  <li key={i}>
                    {e.row}: {e.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
          {result.warnings.length > 0 && (
            <div>
              <p className="mb-1 text-xs font-medium text-amber-800">Imported, with a value left out</p>
              <ul className="max-h-32 overflow-y-auto rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
                {result.warnings.map((e, i) => (
                  <li key={i}>
                    {e.row}: {e.message}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 px-6 py-8 text-center hover:border-brand-500 hover:bg-brand-50/40">
            <Upload className="mb-2 h-6 w-6 text-slate-400" />
            <span className="text-sm font-medium text-slate-700">{file ? file.name : 'Choose an Excel or CSV file'}</span>
            <span className="mt-1 text-xs text-slate-500">Up to 10 MB and 20,000 rows</span>
            <input
              type="file"
              accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              className="sr-only"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </label>
          <div className="space-y-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
            <p className="font-medium text-slate-700">What gets picked up</p>
            <p>
              <span className="font-medium">People:</span> Name or First/Last name, Email (also mailto: links), Phone or
              Mobile, Job title or Designation, LinkedIn (a profile link or just the profile id), Lead source, Notes.
            </p>
            <p>
              <span className="font-medium">Companies:</span> Company name, Website, Industry or Category, Company size,
              City, State, Country. Without a Country column, the country comes from the city or the sheet name, such as
              "India Leads". A row with only a company is saved as a company.
            </p>
            <p>
              <span className="font-medium">Outreach history:</span> "LinkedIn connection status" (sent, accepted) sets
              each contact's LinkedIn status, so nobody gets a second connection request. A "Lead status" of Not
              interested marks them <em>do not contact</em>, and Interested moves them to Qualified. Email sent and
              follow-up dates are saved on the contact's timeline. A "Date" or "Date added" column becomes the contact's
              Added date.
            </p>
            <p>
              Placeholders such as NA or Not found are ignored. Contacts are matched by email, then LinkedIn profile,
              then name and company. Imported contacts are owned by you.
            </p>
          </div>
        </div>
      )}
    </Modal>
  );
}
