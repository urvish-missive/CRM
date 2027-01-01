import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { Linkedin, Pencil, Plus, Search, Trash2, Upload, Users } from 'lucide-react';
import { toast } from 'sonner';
import { Badge, EmptyState, PageHeader, PageLoader, Pagination, Spinner, lifecycleSelectClass } from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { usePageSize } from '@/hooks/usePageSize';
import { usePermissions } from '@/hooks/usePermissions';
import { cn, formatDate, getErrorMessage, lifecycleHelp, lifecycleLabels, personName } from '@/lib/utils';
import type { BulkContactAction, Contact, LifecycleStage } from '@/types';
import { useGetTeamQuery } from '@/features/team/teamApi';
import {
  useBulkContactsMutation,
  useDeleteContactMutation,
  useGetContactCountriesQuery,
  useGetContactSourcesQuery,
  useGetContactsQuery,
  useUpdateContactMutation,
  type ContactSort,
} from './contactsApi';
import { OwnerFilter } from '@/components/pickers';
import { AddToCampaignModal } from '@/features/email/AddToCampaignModal';
import { CampaignFilter, CampaignTags } from '@/features/email/outreach';
import { ContactFormModal } from './ContactFormModal';
import { WhatsAppLink } from './WhatsAppLink';
import { ImportContactsModal } from './ImportContactsModal';
import { SortHeader, type SortDir } from '@/components/ui/SortHeader';
import { confirmDialog } from '@/components/ui/ConfirmDialog';

export default function ContactsPage() {
  const { canEdit, editAll, isAdmin } = usePermissions();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = usePageSize();
  const [search, setSearch] = useState('');
  const [source, setSource] = useState('');
  const [ownerId, setOwnerId] = useState('');
  const [country, setCountry] = useState('');
  const [campaign, setCampaign] = useState('');
  const navigate = useNavigate();
  const [sort, setSort] = useState<{ by: ContactSort; dir: SortDir }>({ by: 'added', dir: 'desc' });
  const changeSort = (next: typeof sort) => {
    setSort(next);
    setPage(1);
  };
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [addingToCampaign, setAddingToCampaign] = useState(false);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<Contact | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [updateContact] = useUpdateContactMutation();
  const [deleteContact] = useDeleteContactMutation();
  // Settings → Data links here with ?import=1 to open the import dialog straight away.
  // The dashboard links here with ?lifecycle=STAGE to show one stage.
  const [searchParams, setSearchParams] = useSearchParams();
  const [importOpen, setImportOpen] = useState(searchParams.get('import') === '1');
  const [lifecycle, setLifecycle] = useState<LifecycleStage | ''>(() => {
    const v = searchParams.get('lifecycle');
    return v && v in lifecycleLabels ? (v as LifecycleStage) : '';
  });
  useEffect(() => {
    if (searchParams.has('import') || searchParams.has('lifecycle')) setSearchParams({}, { replace: true });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const debouncedSearch = useDebounce(search);
  const { data: team = [] } = useGetTeamQuery();
  const { data: sources = [] } = useGetContactSourcesQuery();
  const { data: countries = [] } = useGetContactCountriesQuery();
  // Keep the chosen source and country listed even when their last contact was just changed or deleted.
  const sourceOptions = source && !sources.includes(source) ? [source, ...sources] : sources;
  const countryOptions = country && !countries.includes(country) ? [country, ...countries] : countries;

  const { data, isLoading, isFetching, error } = useGetContactsQuery({
    page,
    pageSize,
    search: debouncedSearch,
    lifecycle,
    source,
    country,
    ownerId,
    campaign,
    sort: sort.by,
    dir: sort.dir,
  });
  const [bulk, { isLoading: bulkBusy }] = useBulkContactsMutation();

  useEffect(() => {
    setPage(1);
    setSelected(new Set());
  }, [debouncedSearch, lifecycle, source, country, ownerId, campaign]);

  const rows = useMemo(() => data?.data ?? [], [data]);
  const selectable = rows.filter((r) => canEdit(r.ownerId));
  const allSelected = selectable.length > 0 && selectable.every((r) => selected.has(r.id));
  const ids = [...selected];

  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  /** Stage dropdown in the table: saves as soon as it changes. */
  const changeStage = async (c: Contact, lifecycle: LifecycleStage) => {
    if (lifecycle === c.lifecycle) return;
    setSaving(c.id);
    try {
      await updateContact({ id: c.id, lifecycle }).unwrap();
      toast.success(`${personName(c)} → ${lifecycleLabels[lifecycle]}`);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setSaving(null);
    }
  };

  const removeContact = async (c: Contact) => {
    if (!(await confirmDialog({ title: `Delete ${personName(c)}?`, message: 'Their notes and activity history are deleted too. This cannot be undone.' }))) return;
    try {
      await deleteContact(c.id).unwrap();
      setSelected((s) => {
        const next = new Set(s);
        next.delete(c.id);
        return next;
      });
      toast.success(`Deleted ${personName(c)}`);
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const runBulk = async (action: BulkContactAction, message: string) => {
    try {
      const { affected, skipped } = await bulk(action).unwrap();
      toast.success(`${message} ${affected} contact(s)${skipped ? ` · ${skipped} skipped (not yours)` : ''}`);
      setSelected(new Set());
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const onBulk = async (value: string) => {
    if (!value || !ids.length) return;
    if (value === 'campaign') {
      setAddingToCampaign(true);
    } else if (value === 'new-campaign') {
      navigate('/email?c=new', { state: { contactIds: ids } });
    } else if (value === 'delete') {
      if (
        await confirmDialog({
          title: `Delete ${ids.length} contact${ids.length === 1 ? '' : 's'}?`,
          message: 'Their notes and activity history are deleted too. This cannot be undone.',
        })
      )
        void runBulk({ action: 'delete', ids }, 'Deleted');
    } else if (value.startsWith('life:')) {
      void runBulk({ action: 'setLifecycle', ids, lifecycle: value.slice(5) as LifecycleStage }, 'Updated');
    } else if (value.startsWith('owner:')) {
      const owner = value.slice(6);
      void runBulk({ action: 'setOwner', ids, ownerId: owner === 'none' ? null : owner }, 'Reassigned');
    }
  };

  return (
    <div className="page-fill">
      <PageHeader
        title="Contacts"
        description="The people you sell to."
        actions={
          <>
            <button className="btn-secondary" onClick={() => setImportOpen(true)}>
              <Upload className="h-4 w-4" /> Import
            </button>
            <button className="btn-primary" onClick={() => setFormOpen(true)}>
              <Plus className="h-4 w-4" /> Add contact
            </button>
          </>
        }
      />

      <div className="card card-fill overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              className="input pl-9"
              placeholder="Search name, email, phone, company…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select className="input w-auto" value={lifecycle} onChange={(e) => setLifecycle(e.target.value as LifecycleStage | '')} aria-label="Stage">
            <option value="">All stages</option>
            {Object.entries(lifecycleLabels).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </select>
          <select className="input w-auto max-w-[16rem]" value={source} onChange={(e) => setSource(e.target.value)} aria-label="Source">
            <option value="">All sources</option>
            {sourceOptions.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>
          <select className="input w-auto max-w-[16rem]" value={country} onChange={(e) => setCountry(e.target.value)} aria-label="Country">
            <option value="">All countries</option>
            {countryOptions.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          <CampaignFilter className="w-auto max-w-[16rem]" value={campaign} onChange={setCampaign} />
          <OwnerFilter value={ownerId} onChange={setOwnerId} />
          {ids.length > 0 && (
            <select className="input w-auto" value="" disabled={bulkBusy} onChange={(e) => void onBulk(e.target.value)} aria-label="Bulk actions">
              <option value="">{ids.length} selected…</option>
              <optgroup label="Email">
                <option value="new-campaign">New campaign with them…</option>
                <option value="campaign">Add to a campaign…</option>
              </optgroup>
              <optgroup label="Set stage">
                {Object.entries(lifecycleLabels).map(([k, v]) => (
                  <option key={k} value={`life:${k}`}>
                    {v}
                  </option>
                ))}
              </optgroup>
              {editAll && (
                <optgroup label="Assign to">
                  {team
                    .filter((m) => m.active)
                    .map((m) => (
                      <option key={m.id} value={`owner:${m.id}`}>
                        {m.name}
                      </option>
                    ))}
                  {isAdmin && <option value="owner:none">Unassigned</option>}
                </optgroup>
              )}
              <option value="delete">Delete</option>
            </select>
          )}
        </div>

        {isLoading ? (
          <PageLoader />
        ) : error ? (
          <p className="p-6 text-sm text-red-600">{getErrorMessage(error)}</p>
        ) : !rows.length ? (
          <EmptyState
            icon={Users}
            title={debouncedSearch || lifecycle || source || country || ownerId || campaign ? 'No matching contacts' : 'No contacts yet'}
            description="Add contacts one by one, or import a CSV from your spreadsheet or old CRM."
            action={
              <button className="btn-primary" onClick={() => setFormOpen(true)}>
                <Plus className="h-4 w-4" /> Add contact
              </button>
            }
          />
        ) : (
          <div className={cn('table-scroll', isFetching && 'opacity-60')}>
            <table className="table-base">
              <thead>
                <tr>
                  <th className="w-10">
                    <input
                      type="checkbox"
                      aria-label="Select all"
                      checked={allSelected}
                      onChange={() => setSelected(allSelected ? new Set() : new Set(selectable.map((r) => r.id)))}
                    />
                  </th>
                  <SortHeader label="Name" column="name" sort={sort} onSort={changeSort} />
                  <SortHeader label="Company" column="company" sort={sort} onSort={changeSort} />
                  <SortHeader label="Stage" column="stage" sort={sort} onSort={changeSort} />
                  <th>Campaign</th>
                  <SortHeader label="Phone" column="phone" sort={sort} onSort={changeSort} />
                  <SortHeader label="Country" column="country" sort={sort} onSort={changeSort} />
                  <SortHeader label="Added" column="added" sort={sort} onSort={changeSort} first="desc" />
                  <th className="sticky right-0 z-20 w-24 bg-slate-50 text-right shadow-[inset_1px_0_0_#e2e8f0,inset_0_-1px_0_#e2e8f0,8px_0_0_#f8fafc]">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Select ${personName(c)}`}
                        disabled={!canEdit(c.ownerId)}
                        checked={selected.has(c.id)}
                        onChange={() => toggle(c.id)}
                      />
                    </td>
                    <td>
                      <div className="flex items-center gap-1.5">
                        <Link to={`/contacts/${c.id}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">
                          {personName(c)}
                        </Link>
                        {c.linkedinUrl && /^https?:\/\//i.test(c.linkedinUrl) && (
                          <a
                            href={c.linkedinUrl}
                            target="_blank"
                            rel="noreferrer noopener"
                            className="rounded p-0.5 text-[#0a66c2] hover:bg-sky-50"
                            aria-label={`Open ${personName(c)}'s LinkedIn profile`}
                            title="Open LinkedIn profile"
                          >
                            <Linkedin className="h-3.5 w-3.5" />
                          </a>
                        )}
                        {c.doNotContact && <Badge tone="red">Do not contact</Badge>}
                      </div>
                      <p className="text-xs text-slate-500">{c.email ?? c.jobTitle ?? ''}</p>
                    </td>
                    <td className="max-w-[14rem] truncate">
                      {c.company ? (
                        <Link to={`/companies/${c.company.id}`} className="hover:underline">
                          {c.company.name}
                        </Link>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td>
                      <div className="flex items-center gap-1.5">
                        <select
                          className={cn('input w-52 py-1 text-sm font-medium', lifecycleSelectClass[c.lifecycle])}
                          aria-label={`Stage for ${personName(c)}`}
                          title={lifecycleHelp[c.lifecycle]}
                          value={c.lifecycle}
                          disabled={!canEdit(c.ownerId) || saving === c.id}
                          onChange={(e) => void changeStage(c, e.target.value as LifecycleStage)}
                        >
                          {(Object.keys(lifecycleLabels) as LifecycleStage[]).map((k) => (
                            <option key={k} value={k} title={lifecycleHelp[k]} className="bg-white text-slate-900">
                              {lifecycleLabels[k]}
                            </option>
                          ))}
                        </select>
                        {saving === c.id && <Spinner />}
                      </div>
                    </td>
                    <td>
                      <div className="flex items-center gap-1">
                        {c.campaigns?.length ? <CampaignTags campaigns={c.campaigns} max={1} /> : <span className="text-slate-400">—</span>}
                      </div>
                    </td>
                    <td className="whitespace-nowrap">
                      {c.phone ? (
                        <div className="flex items-center gap-1.5">
                          {/* Before the number, so the fixed Actions column never covers it */}
                          <span className="w-5 shrink-0">
                            <WhatsAppLink phone={c.phone} name={personName(c)} />
                          </span>
                          {c.phone}
                        </div>
                      ) : (
                        <span className="text-slate-400">—</span>
                      )}
                    </td>
                    <td className="max-w-[12rem] truncate" title={c.company?.country ?? undefined}>
                      {c.company?.country || <span className="text-slate-400">—</span>}
                    </td>
                    <td className="whitespace-nowrap">{formatDate(c.createdAt, false)}</td>
                    <td className="sticky right-0 bg-white shadow-[inset_1px_0_0_#f1f5f9,8px_0_0_#fff]">
                      {canEdit(c.ownerId) && (
                        <div className="flex justify-end gap-1">
                          <button className="btn-ghost btn-sm" onClick={() => setEditing(c)} aria-label={`Edit ${personName(c)}`} title="Edit">
                            <Pencil className="h-4 w-4" />
                          </button>
                          <button
                            className="btn-ghost btn-sm text-red-600 hover:bg-red-50"
                            onClick={() => void removeContact(c)}
                            aria-label={`Delete ${personName(c)}`}
                            title="Delete"
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && (
          <Pagination
            meta={data.meta}
            onPage={setPage}
            pageSize={pageSize}
            onPageSize={(size) => {
              setPageSize(size);
              setPage(1);
            }}
          />
        )}
      </div>

      <ContactFormModal open={formOpen} onClose={() => setFormOpen(false)} />
      <ContactFormModal open={Boolean(editing)} onClose={() => setEditing(null)} contact={editing} />
      {addingToCampaign && <AddToCampaignModal contactIds={ids} onClose={() => setAddingToCampaign(false)} />}
      <ImportContactsModal open={importOpen} onClose={() => setImportOpen(false)} />
    </div>
  );
}
