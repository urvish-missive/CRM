import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Building2, Globe, MapPin, Pencil, Phone, Plus, Trash2, Users } from 'lucide-react';
import { toast } from 'sonner';
import { Detail, LifecycleBadge, OwnerCell, PageLoader } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { cn, getErrorMessage, personName } from '@/lib/utils';
import { ActivityPanel } from '@/features/activities/ActivityPanel';
import { useGetContactsQuery } from '@/features/contacts/contactsApi';
import { ContactFormModal } from '@/features/contacts/ContactFormModal';
import { useDeleteCompanyMutation, useGetCompanyQuery } from './companiesApi';
import { CompanyFormModal } from './CompanyFormModal';
import { confirmDialog } from '@/components/ui/ConfirmDialog';

export default function CompanyDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { canEdit } = usePermissions();
  const { data: company, isLoading, error } = useGetCompanyQuery(id);
  const { data: contacts } = useGetContactsQuery({ companyId: id, pageSize: 100 });
  const [remove] = useDeleteCompanyMutation();
  const [tab, setTab] = useState<'activity' | 'contacts'>('activity');
  const [editing, setEditing] = useState(false);
  const [contactOpen, setContactOpen] = useState(false);

  if (isLoading) return <PageLoader />;
  if (error || !company) return <p className="card p-6 text-sm text-red-600">{getErrorMessage(error, 'Company not found')}</p>;

  const mine = canEdit(company.ownerId);
  // A company without an owner can be completed by whoever has a contact there.
  const editable = mine || !company.ownerId;

  const del = async () => {
    if (!(await confirmDialog({ title: `Delete ${company.name}?`, message: 'Its contacts are kept but unlinked from the company. This cannot be undone.' }))) return;
    try {
      await remove(company.id).unwrap();
      toast.success('Company deleted');
      navigate('/companies');
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const tabs = [
    { key: 'activity', label: 'Activity' },
    { key: 'contacts', label: `Contacts (${company.contactCount})` },
  ] as const;

  return (
    <div>
      <Link to="/companies" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="h-4 w-4" /> Companies
      </Link>

      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-center gap-4">
          <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-slate-100 text-slate-500">
            <Building2 className="h-7 w-7" />
          </div>
          <div>
            <h1 className="text-2xl font-semibold tracking-tight">{company.name}</h1>
            <p className="text-sm text-slate-500">
              {[company.industry, company.size && `${company.size} employees`].filter(Boolean).join(' · ') || '—'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn-secondary" onClick={() => setContactOpen(true)}>
            <Plus className="h-4 w-4" /> Contact
          </button>
          {editable && (
            <>
              <button className="btn-secondary" onClick={() => setEditing(true)}>
                <Pencil className="h-4 w-4" /> Edit
              </button>
              {mine && (
                <button className="btn-ghost" onClick={del} aria-label="Delete company">
                  <Trash2 className="h-4 w-4" />
                </button>
              )}
            </>
          )}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <aside className="card h-fit space-y-4 p-5 text-sm">
          <Detail label="Website" icon={Globe}>
            {company.domain ? (
              <a href={`https://${company.domain}`} target="_blank" rel="noreferrer noopener" className="text-brand-700 hover:underline">
                {company.domain}
              </a>
            ) : (
              '—'
            )}
          </Detail>
          <Detail label="Phone" icon={Phone}>
            {company.phone ?? '—'}
          </Detail>
          <Detail label="Location" icon={MapPin}>
            {[company.city, company.country].filter(Boolean).join(', ') || '—'}
          </Detail>
          <Detail label="Owner">
            <OwnerCell owner={company.owner} />
          </Detail>
          {company.notes && (
            <Detail label="Notes">
              <p className="whitespace-pre-wrap">{company.notes}</p>
            </Detail>
          )}
        </aside>

        <div className="lg:col-span-2">
          <div className="mb-4 flex gap-1 border-b border-slate-200">
            {tabs.map((t) => (
              <button
                key={t.key}
                onClick={() => setTab(t.key)}
                className={cn(
                  '-mb-px border-b-2 px-3 py-2 text-sm font-medium',
                  tab === t.key ? 'border-brand-600 text-brand-800' : 'border-transparent text-slate-500 hover:text-slate-800',
                )}
              >
                {t.label}
              </button>
            ))}
          </div>

          {tab === 'activity' && <ActivityPanel links={{ companyId: company.id }} />}

          {tab === 'contacts' &&
            (contacts?.data.length ? (
              <ul className="card divide-y divide-slate-100">
                {contacts.data.map((c) => (
                  <li key={c.id} className="flex items-center justify-between gap-3 px-4 py-3">
                    <div className="min-w-0">
                      <Link to={`/contacts/${c.id}`} className="font-medium hover:text-brand-700 hover:underline">
                        {personName(c)}
                      </Link>
                      <p className="truncate text-xs text-slate-500">{[c.jobTitle, c.email].filter(Boolean).join(' · ')}</p>
                    </div>
                    <LifecycleBadge stage={c.lifecycle} />
                  </li>
                ))}
              </ul>
            ) : (
              <div className="card flex flex-col items-center px-4 py-10 text-center text-sm text-slate-500">
                <Users className="mb-2 h-6 w-6 text-slate-400" /> No contacts at {company.name} yet.
              </div>
            ))}

        </div>
      </div>

      <CompanyFormModal open={editing} onClose={() => setEditing(false)} company={company} />
      <ContactFormModal open={contactOpen} onClose={() => setContactOpen(false)} defaultCompany={{ id: company.id, name: company.name }} />
    </div>
  );
}
