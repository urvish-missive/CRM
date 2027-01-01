import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Linkedin, Sparkles, X } from 'lucide-react';
import { toast } from 'sonner';
import { Field, Modal, Spinner } from '@/components/ui';
import { CompanyPicker, OwnerSelect } from '@/components/pickers';
import { usePermissions } from '@/hooks/usePermissions';
import { getErrorMessage, lifecycleHelp, lifecycleLabels } from '@/lib/utils';
import type { Contact, ContactInput, LifecycleStage, LinkedInStatus } from '@/types';
import { linkedinStatusLabels } from '@/features/email/outreach';
import { useCreateCompanyMutation } from '@/features/companies/companiesApi';
import type { CompanyInput } from '@/types';
import { useCreateContactMutation, useLazyLookupLinkedInQuery, useUpdateContactMutation, type LinkedInLookup } from './contactsApi';

const empty = {
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  jobTitle: '',
  source: '',
  linkedinUrl: '',
  notes: '',
};

export function ContactFormModal({
  open,
  onClose,
  contact,
  defaultCompany,
  onSaved,
}: {
  open: boolean;
  onClose: () => void;
  contact?: Contact | null;
  defaultCompany?: { id: string; name: string };
  onSaved?: (c: Contact) => void;
}) {
  const { user } = usePermissions();
  const [create, { isLoading: creating }] = useCreateContactMutation();
  const [update, { isLoading: updating }] = useUpdateContactMutation();
  const [form, setForm] = useState(empty);
  const [lifecycle, setLifecycle] = useState<LifecycleStage>('NEW_LEAD');
  const [linkedinStatus, setLinkedinStatus] = useState<LinkedInStatus>('NONE');
  const [doNotContact, setDoNotContact] = useState(false);
  const [ownerId, setOwnerId] = useState<string | null>(null);
  const [company, setCompany] = useState<{ id: string | null; name: string | null }>({ id: null, name: null });
  // A company found by the LinkedIn lookup that isn't in the CRM yet: created when the contact is saved.
  const [newCompany, setNewCompany] = useState<CompanyInput | null>(null);
  const [createCompany, { isLoading: creatingCompany }] = useCreateCompanyMutation();
  const [lookup, { isFetching: lookingUp }] = useLazyLookupLinkedInQuery();
  const [lookupInfo, setLookupInfo] = useState<{ tone: 'ok' | 'warn'; text: string; existing?: LinkedInLookup['existing'] } | null>(null);
  const [lastLookup, setLastLookup] = useState('');

  useEffect(() => {
    if (!open) return;
    setForm({
      firstName: contact?.firstName ?? '',
      lastName: contact?.lastName ?? '',
      email: contact?.email ?? '',
      phone: contact?.phone ?? '',
      jobTitle: contact?.jobTitle ?? '',
      source: contact?.source ?? '',
      linkedinUrl: contact?.linkedinUrl ?? '',
      notes: contact?.notes ?? '',
    });
    setLifecycle(contact?.lifecycle ?? 'NEW_LEAD');
    setLinkedinStatus(contact?.linkedinStatus ?? 'NONE');
    setDoNotContact(contact?.doNotContact ?? false);
    setOwnerId(contact ? contact.ownerId : (user?.id ?? null));
    setCompany({ id: contact?.companyId ?? defaultCompany?.id ?? null, name: contact?.company?.name ?? defaultCompany?.name ?? null });
    setNewCompany(null);
    setLookupInfo(null);
    setLastLookup('');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, contact]);

  const set = (k: keyof typeof empty) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) =>
    setForm((f) => ({ ...f, [k]: e.target.value }));

  /** Fill the empty fields from a LinkedIn profile link. */
  const fillFromLinkedIn = async (raw: string) => {
    const url = raw.trim();
    if (!/linkedin\.com\/(in|pub)\//i.test(url) || url === lastLookup) return;
    setLastLookup(url);
    setLookupInfo(null);
    try {
      const r = await lookup(url).unwrap();
      if (r.existing) {
        setLookupInfo({ tone: 'warn', text: `${[r.existing.firstName, r.existing.lastName].filter(Boolean).join(' ')} is already in your contacts.`, existing: r.existing });
        return;
      }
      if (r.taken) {
        setLookupInfo({ tone: 'warn', text: 'This person is already in the CRM but is not assigned to you. Ask an admin to assign them to you.' });
        return;
      }
      const d = r.result!;
      const filled: string[] = [];
      setForm((f) => {
        const next = { ...f, linkedinUrl: r.linkedinUrl };
        const put = (k: keyof typeof empty, v: string | null, label: string) => {
          if (v && !f[k].trim()) {
            next[k] = v;
            filled.push(label);
          }
        };
        put('firstName', d.firstName, 'name');
        put('lastName', d.lastName, 'name');
        put('email', d.email, 'email');
        put('phone', d.phone, 'phone');
        put('jobTitle', d.jobTitle, 'job title');
        put('source', 'LinkedIn', '');
        const where = [d.city, d.country].filter(Boolean).join(', ');
        if (where && !f.notes.trim()) next.notes = `Location: ${where}`;
        return next;
      });
      if (r.company && !company.id) {
        setCompany({ id: r.company.id, name: r.company.name });
        if (!r.company.id && d.company) setNewCompany({ ...d.company });
        filled.push('company');
      }
      const what = [...new Set(filled.filter(Boolean))];
      const head =
        d.source === 'apollo'
          ? `Filled from Apollo: ${what.join(', ') || 'nothing new'}.`
          : d.firstName
            ? 'Name filled from the link. Check the spelling.'
            : 'Could not tell the name from this link. Type it in.';
      setLookupInfo({ tone: d.source === 'apollo' && !d.note ? 'ok' : 'warn', text: [head, d.note].filter(Boolean).join(' ') });
    } catch (err) {
      setLookupInfo({ tone: 'warn', text: getErrorMessage(err) });
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.firstName.trim()) {
      toast.error('First name is required');
      return;
    }
    let companyId = company.id;
    if (!companyId && newCompany) {
      try {
        companyId = (await createCompany({ ...newCompany, ownerId }).unwrap()).id;
      } catch (err) {
        toast.error(`Could not add ${newCompany.name}: ${getErrorMessage(err)}`);
        return;
      }
    }
    const body: ContactInput = {
      firstName: form.firstName.trim(),
      lastName: form.lastName.trim() || null,
      email: form.email.trim() || null,
      phone: form.phone.trim() || null,
      jobTitle: form.jobTitle.trim() || null,
      source: form.source.trim() || null,
      linkedinUrl: form.linkedinUrl.trim() || null,
      notes: form.notes.trim() || null,
      lifecycle,
      linkedinStatus,
      doNotContact,
      ownerId,
      companyId,
    };
    try {
      const saved = contact ? await update({ id: contact.id, ...body }).unwrap() : await create(body).unwrap();
      toast.success(contact ? 'Contact updated' : 'Contact added');
      onSaved?.(saved);
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const busy = creating || updating || creatingCompany;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={contact ? 'Edit contact' : 'Add contact'}
      size="lg"
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="contact-form" className="btn-primary" disabled={busy}>
            {busy && <Spinner />} {contact ? 'Save' : 'Add contact'}
          </button>
        </>
      }
    >
      <form id="contact-form" onSubmit={submit} className="grid gap-4 sm:grid-cols-2">
        {!contact && (
          <div className="rounded-lg bg-brand-50 p-3 ring-1 ring-brand-100 sm:col-span-2">
            <label htmlFor="c-li-fill" className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-brand-900">
              <Sparkles className="h-4 w-4" /> Paste a LinkedIn profile link to fill this in
            </label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <Linkedin className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  id="c-li-fill"
                  className="input pl-9"
                  placeholder="https://www.linkedin.com/in/…"
                  value={form.linkedinUrl}
                  onChange={set('linkedinUrl')}
                  onPaste={(e) => {
                    const text = e.clipboardData.getData('text');
                    setTimeout(() => void fillFromLinkedIn(text), 0);
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      void fillFromLinkedIn(form.linkedinUrl);
                    }
                  }}
                  maxLength={500}
                />
              </div>
              <button
                type="button"
                className="btn-secondary"
                disabled={lookingUp || !form.linkedinUrl.trim()}
                onClick={() => {
                  setLastLookup('');
                  void fillFromLinkedIn(form.linkedinUrl).then(() => undefined);
                }}
              >
                {lookingUp ? <Spinner /> : <Sparkles className="h-4 w-4" />} Fill in
              </button>
            </div>
            {lookingUp && <p className="mt-1.5 text-xs text-slate-500">Looking up the profile…</p>}
            {lookupInfo && (
              <p className={lookupInfo.tone === 'ok' ? 'mt-1.5 text-xs text-emerald-700' : 'mt-1.5 text-xs text-amber-700'}>
                {lookupInfo.text}{' '}
                {lookupInfo.existing && (
                  <Link to={`/contacts/${lookupInfo.existing.id}`} className="font-medium underline" onClick={onClose}>
                    Open contact
                  </Link>
                )}
              </p>
            )}
          </div>
        )}
        <Field label="First name" htmlFor="c-first">
          <input id="c-first" className="input" value={form.firstName} onChange={set('firstName')} maxLength={100} autoFocus />
        </Field>
        <Field label="Last name" htmlFor="c-last">
          <input id="c-last" className="input" value={form.lastName} onChange={set('lastName')} maxLength={100} />
        </Field>
        <Field label="Email" htmlFor="c-email">
          <input id="c-email" type="email" className="input" value={form.email} onChange={set('email')} maxLength={191} />
        </Field>
        <Field label="Phone" htmlFor="c-phone">
          <input id="c-phone" type="tel" className="input" value={form.phone} onChange={set('phone')} maxLength={50} />
        </Field>
        <Field label="Company" htmlFor="c-company">
          {newCompany && !company.id ? (
            <div className="flex items-center justify-between gap-2 rounded-md bg-slate-50 px-3 py-2 text-sm ring-1 ring-slate-200">
              <span className="min-w-0 truncate">
                {newCompany.name} <span className="text-xs text-slate-500">· new, added when you save</span>
              </span>
              <button
                type="button"
                className="btn-ghost btn-sm"
                aria-label="Remove company"
                onClick={() => {
                  setNewCompany(null);
                  setCompany({ id: null, name: null });
                }}
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <CompanyPicker id="c-company" value={company.id} valueLabel={company.name} onChange={(id, name) => setCompany({ id, name })} />
          )}
        </Field>
        <Field label="Job title" htmlFor="c-title">
          <input id="c-title" className="input" value={form.jobTitle} onChange={set('jobTitle')} maxLength={120} />
        </Field>
        {contact && (
          <Field label="LinkedIn profile" htmlFor="c-linkedin" hint="e.g. linkedin.com/in/jane-doe">
          <input id="c-linkedin" className="input" value={form.linkedinUrl} onChange={set('linkedinUrl')} maxLength={500} placeholder="https://www.linkedin.com/in/…" />
        </Field>
        )}
        <Field label="LinkedIn status" htmlFor="c-li-status">
          <select id="c-li-status" className="input" value={linkedinStatus} onChange={(e) => setLinkedinStatus(e.target.value as LinkedInStatus)}>
            {Object.entries(linkedinStatusLabels).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        <label className="flex items-center gap-2 self-end pb-2 text-sm">
          <input type="checkbox" checked={doNotContact} onChange={(e) => setDoNotContact(e.target.checked)} />
          Do not contact (keeps them out of campaigns)
        </label>
        <Field label="Stage" htmlFor="c-lifecycle" hint={lifecycleHelp[lifecycle]}>
          <select id="c-lifecycle" className="input" value={lifecycle} onChange={(e) => setLifecycle(e.target.value as LifecycleStage)}>
            {Object.entries(lifecycleLabels).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
        </Field>
        <Field label="Owner" htmlFor="c-owner">
          <OwnerSelect id="c-owner" value={ownerId} onChange={setOwnerId} />
        </Field>
        <Field label="Source" htmlFor="c-source" hint="Where the lead came from, e.g. Website, Referral">
          <input id="c-source" className="input" value={form.source} onChange={set('source')} maxLength={100} list="contact-sources" />
          <datalist id="contact-sources">
            {['Website', 'Referral', 'Cold outreach', 'Event', 'LinkedIn', 'Partner', 'Inbound call'].map((s) => (
              <option key={s} value={s} />
            ))}
          </datalist>
        </Field>
        <div className="sm:col-span-2">
          <Field label="Notes" htmlFor="c-notes">
            <textarea id="c-notes" className="input min-h-[72px]" value={form.notes} onChange={set('notes')} />
          </Field>
        </div>
      </form>
    </Modal>
  );
}
