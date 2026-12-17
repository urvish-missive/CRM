import { useState } from 'react';
import { toast } from 'sonner';
import { CheckCircle2, Upload } from 'lucide-react';
import { Field, Modal, Spinner } from '@/components/ui';
import { formatNumber, getErrorMessage } from '@/lib/utils';
import type { ImportResult } from '@/types';
import { useGetListsQuery } from '@/features/lists/listsApi';
import { useImportContactsMutation } from './contactsApi';

export function ImportContactsModal({
  open,
  onClose,
  defaultListId,
}: {
  open: boolean;
  onClose: () => void;
  defaultListId?: string;
}) {
  const { data: lists = [] } = useGetListsQuery();
  const [importContacts, { isLoading }] = useImportContactsMutation();
  const [file, setFile] = useState<File | null>(null);
  const [listId, setListId] = useState(defaultListId ?? '');
  const [tags, setTags] = useState('');
  const [result, setResult] = useState<ImportResult | null>(null);

  const close = () => {
    setFile(null);
    setResult(null);
    setTags('');
    onClose();
  };

  const submit = async () => {
    if (!file) return;
    try {
      const r = await importContacts({ file, listId: listId || undefined, tags: tags || undefined }).unwrap();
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
      title="Import contacts"
      description="Upload a CSV with an email column. first_name, last_name, company and tags columns are picked up automatically; any other column is stored as a custom attribute."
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
              {isLoading ? <Spinner /> : <Upload className="h-4 w-4" />} Import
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
          <dl className="grid grid-cols-3 gap-3 text-center">
            {[
              ['Created', result.created],
              ['Updated', result.updated],
              ['Skipped', result.skipped],
            ].map(([label, n]) => (
              <div key={label} className="rounded-lg bg-slate-50 p-3">
                <dt className="text-xs text-slate-500">{label}</dt>
                <dd className="text-lg font-semibold">{formatNumber(Number(n))}</dd>
              </div>
            ))}
          </dl>
          {result.errors.length > 0 && (
            <ul className="max-h-40 overflow-y-auto rounded-lg bg-red-50 p-3 text-xs text-red-700">
              {result.errors.map((e) => (
                <li key={e.row}>
                  Row {e.row}: {e.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          <label className="flex cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed border-slate-300 px-6 py-8 text-center hover:border-brand-500 hover:bg-brand-50/40">
            <Upload className="mb-2 h-6 w-6 text-slate-400" />
            <span className="text-sm font-medium text-slate-700">{file ? file.name : 'Choose a CSV file'}</span>
            <span className="mt-1 text-xs text-slate-500">Up to 10 MB</span>
            <input
              type="file"
              accept=".csv,text/csv"
              className="sr-only"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            />
          </label>
          <Field label="Add to list (optional)">
            <select className="input" value={listId} onChange={(e) => setListId(e.target.value)}>
              <option value="">Don't add to a list</option>
              {lists.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Tag everyone with (optional)" hint="Comma separated">
            <input className="input" value={tags} onChange={(e) => setTags(e.target.value)} placeholder="imported, q4-event" />
          </Field>
        </div>
      )}
    </Modal>
  );
}
