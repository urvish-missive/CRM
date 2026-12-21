import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Field, Modal, Spinner } from '@/components/ui';
import { OwnerSelect } from '@/components/pickers';
import { usePermissions } from '@/hooks/usePermissions';
import { getErrorMessage } from '@/lib/utils';
import type { Company, CompanyInput } from '@/types';
import { useCreateCompanyMutation, useUpdateCompanyMutation } from './companiesApi';

const fields = ['name', 'domain', 'industry', 'size', 'phone', 'city', 'country', 'notes'] as const;
type Form = Record<(typeof fields)[number], string>;

export const companySizes = ['1-10', '11-50', '51-200', '201-500', '501-1000', '1000+'];

export function CompanyFormModal({
  open,
  onClose,
  company,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  company?: Company | null;
  onSaved?: (c: Company) => void;
}) {
  const { user } = usePermissions();
  const [create, { isLoading: creating }] = useCreateCompanyMutation();
  const [update, { isLoading: updating }] = useUpdateCompanyMutation();
  const [form, setForm] = useState<Form>(Object.fromEntries(fields.map((f) => [f, ''])) as Form);
  const [ownerId, setOwnerId] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setForm(Object.fromEntries(fields.map((f) => [f, company?.[f] ?? ''])) as Form);
    setOwnerId(company ? company.ownerId : (user?.id ?? null));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, company]);

  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim()) {
      toast.error('Company name is required');
      return;
    }
    const body = Object.fromEntries(fields.map((f) => [f, form[f].trim() || null])) as unknown as CompanyInput;
    body.domain = body.domain?.replace(/^https?:\/\//, '').replace(/\/.*$/, '') || null;
    body.ownerId = ownerId;
    try {
      const saved = company ? await update({ id: company.id, ...body }).unwrap() : await create(body).unwrap();
      toast.success(company ? 'Company updated' : 'Company added');
      onSaved?.(saved);
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const busy = creating || updating;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={company ? 'Edit company' : 'Add company'}
      size="lg"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="company-form" className="btn-primary" disabled={busy}>
            {busy && <Spinner />} {company ? 'Save' : 'Add company'}
          </button>
        </>
      }
    >
      <form id="company-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        <Field label="Name" htmlFor="co-name">
          <input id="co-name" className="input" value={form.name} onChange={set('name')} maxLength={150} autoFocus />
        </Field>
        <Field label="Website" htmlFor="co-domain">
          <input id="co-domain" className="input" value={form.domain} onChange={set('domain')} placeholder="example.com" maxLength={150} />
        </Field>
        <Field label="Industry" htmlFor="co-industry">
          <input id="co-industry" className="input" value={form.industry} onChange={set('industry')} maxLength={100} />
        </Field>
        <Field label="Employees" htmlFor="co-size">
          <select id="co-size" className="input" value={form.size} onChange={set('size')}>
            <option value="">—</option>
            {companySizes.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Phone" htmlFor="co-phone">
          <input id="co-phone" className="input" value={form.phone} onChange={set('phone')} maxLength={50} />
        </Field>
        <Field label="Owner" htmlFor="co-owner">
          <OwnerSelect id="co-owner" value={ownerId} onChange={setOwnerId} />
        </Field>
        <Field label="City" htmlFor="co-city">
          <input id="co-city" className="input" value={form.city} onChange={set('city')} maxLength={100} />
        </Field>
        <Field label="Country" htmlFor="co-country">
          <input id="co-country" className="input" value={form.country} onChange={set('country')} maxLength={100} />
        </Field>
        <div className="sm:col-span-2">
          <Field label="Notes" htmlFor="co-notes">
            <textarea id="co-notes" className="input min-h-[72px]" value={form.notes} onChange={set('notes')} />
          </Field>
        </div>
      </form>
    </Modal>
  );
}
