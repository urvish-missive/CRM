import { useEffect, useState } from 'react';
import { Pencil, Search, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Pagination, Spinner } from '@/components/ui';
import { OwnerFilter } from '@/components/pickers';
import { useDebounce } from '@/hooks/useDebounce';
import { usePageSize } from '@/hooks/usePageSize';
import { usePermissions } from '@/hooks/usePermissions';
import { formatNumber, getErrorMessage, lifecycleLabels, personName } from '@/lib/utils';
import type { Contact, ContactSelection, LifecycleStage } from '@/types';
import { EditContact } from '@/features/contacts/EditContact';
import { useGetContactCountriesQuery, useGetContactQuery, useGetContactSourcesQuery, useGetContactsQuery, useLazyGetContactsQuery } from '@/features/contacts/contactsApi';
import type { AddResult } from './emailApi';
import { CampaignFilter, CampaignTags } from './outreach';

/** People chosen one by one, or everyone who matches a filter. */
export interface People {
  /** By contact id. No contact when only the id is known (ticked on another page of Contacts). */
  picked: Map<string, Contact | null>;
  all: { filter: NonNullable<ContactSelection['filter']>; total: number } | null;
}
export const nobody: People = { picked: new Map(), all: null };
export const countOf = (p: People) => p.all?.total ?? p.picked.size;
export const selectionOf = (p: People): ContactSelection => (p.all ? { filter: p.all.filter } : { contactIds: [...p.picked.keys()] });

/** "12 people added, skipped 2 without an email address." */
export function addedMessage(r: AddResult) {
  const skipped = [
    r.alreadyIn && `${r.alreadyIn} already in it`,
    r.noEmail && `${r.noEmail} without an email address`,
    r.doNotContact && `${r.doNotContact} unsubscribed or marked do not contact`,
    r.notYours && `${r.notYours} not yours`,
  ].filter(Boolean);
  return `${r.added} ${r.added === 1 ? 'person' : 'people'} added${skipped.length ? `, skipped ${skipped.join(', ')}` : ''}.`;
}

/** Choose who to email. Lists only people who can be emailed, and starts with those not in a campaign yet. */
export function PeoplePicker({ value, onChange }: { value: People; onChange: (p: People) => void }) {
  const { isAdmin } = usePermissions();
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = usePageSize();
  const [search, setSearch] = useState('');
  const [lifecycle, setLifecycle] = useState<LifecycleStage | ''>('');
  const [source, setSource] = useState('');
  const [country, setCountry] = useState('');
  const [campaign, setCampaign] = useState('none');
  const [ownerId, setOwnerId] = useState('');
  const [count, setCount] = useState(15);
  const debounced = useDebounce(search, 300);
  const filters = { search: debounced, lifecycle, source, country, campaign, ownerId, emailable: 'true' as const };
  useEffect(() => setPage(1), [debounced, lifecycle, source, country, campaign, ownerId]);

  const { data: sources = [] } = useGetContactSourcesQuery();
  const { data: countries = [] } = useGetContactCountriesQuery();
  const filtered = Boolean(search || lifecycle || source || country || ownerId || campaign !== 'none');
  const clearFilters = () => {
    setSearch('');
    setLifecycle('');
    setSource('');
    setCountry('');
    setOwnerId('');
    setCampaign('none');
  };
  const { data, isFetching } = useGetContactsQuery({ ...filters, page, pageSize });
  const [fetchFirst, { isFetching: picking }] = useLazyGetContactsQuery();
  const rows = data?.data ?? [];
  const total = data?.meta.total ?? 0;
  const { picked, all } = value;
  const allOnPage = rows.length > 0 && rows.every((c) => picked.has(c.id));

  const change = (edit: (m: Map<string, Contact | null>) => void) => {
    const next = new Map(picked);
    edit(next);
    onChange({ picked: next, all: null });
  };
  const toggle = (c: Contact) => change((m) => (m.has(c.id) ? m.delete(c.id) : m.set(c.id, c)));
  const togglePage = () => change((m) => rows.forEach((c) => (allOnPage ? m.delete(c.id) : m.set(c.id, c))));

  const pickFirst = async () => {
    try {
      const r = await fetchFirst({ ...filters, page: 1, pageSize: count }).unwrap();
      onChange({ picked: new Map(r.data.map((c) => [c.id, c])), all: null });
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };
  const pickAll = () =>
    onChange({
      picked: new Map(),
      all: {
        total: Math.min(total, 5000),
        filter: { search: debounced || undefined, lifecycle: lifecycle || undefined, source: source || undefined, country: country || undefined, campaign: campaign || undefined, ownerId: ownerId || undefined, emailable: true },
      },
    });

  return (
    <div className="overflow-hidden rounded-lg border border-slate-200">
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3">
        <div className="relative min-w-[180px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input className="input pl-9" placeholder="Search name, email, company, job title…" aria-label="Search people" value={search} onChange={(e) => setSearch(e.target.value)} />
        </div>
        <CampaignFilter className="w-auto max-w-[14rem]" value={campaign} onChange={setCampaign} />
        <select className="input w-auto max-w-[12rem]" value={lifecycle} onChange={(e) => setLifecycle(e.target.value as LifecycleStage | '')} aria-label="Stage">
          <option value="">All stages</option>
          {Object.entries(lifecycleLabels).map(([k, v]) => (
            <option key={k} value={k}>
              {v}
            </option>
          ))}
        </select>
        <select className="input w-auto max-w-[12rem]" value={source} onChange={(e) => setSource(e.target.value)} aria-label="Source">
          <option value="">All sources</option>
          {sources.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
        <select className="input w-auto max-w-[12rem]" value={country} onChange={(e) => setCountry(e.target.value)} aria-label="Country">
          <option value="">All countries</option>
          {countries.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        {isAdmin && <OwnerFilter value={ownerId} onChange={setOwnerId} />}
        {filtered && (
          <button type="button" className="btn-ghost btn-sm" onClick={clearFilters}>
            Clear filters
          </button>
        )}
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-slate-100 bg-slate-50 px-3 py-2 text-sm">
        <label className="flex items-center gap-2 text-slate-600">
          <input type="checkbox" checked={!all && allOnPage} disabled={!rows.length} onChange={togglePage} /> This page
        </label>
        <span className="flex items-center gap-1.5">
          <button type="button" className="btn-secondary btn-sm" disabled={!total || picking} onClick={() => void pickFirst()}>
            {picking && <Spinner />} Pick the first
          </button>
          <input
            type="number"
            min={1}
            max={100}
            className="input w-16 py-1"
            aria-label="How many people to pick"
            value={count}
            onChange={(e) => setCount(Math.max(1, Math.min(100, Number(e.target.value) || 1)))}
          />
        </span>
        <button type="button" className="btn-ghost btn-sm" disabled={!total} onClick={pickAll}>
          Pick all {formatNumber(Math.min(total, 5000))}
        </button>
        {isFetching && <Spinner />}
        <span className="ml-auto font-medium text-slate-900">{formatNumber(countOf(value))} picked</span>
        {countOf(value) > 0 && (
          <button type="button" className="text-slate-500 hover:underline" onClick={() => onChange(nobody)}>
            Clear
          </button>
        )}
      </div>
      {!rows.length ? (
        <p className="p-6 text-center text-sm text-slate-500">
          {isFetching ? 'Searching…' : campaign === 'none' && !(search || lifecycle || source || country || ownerId) ? 'Everyone with an email address is in a campaign already. Change the campaign filter to see them.' : 'Nobody matches.'}
        </p>
      ) : (
        <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
          {rows.map((c) => (
            <li key={c.id}>
              <label className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-slate-50">
                <input type="checkbox" checked={Boolean(all) || picked.has(c.id)} onChange={() => toggle(c)} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-medium text-slate-900">
                    {personName(c)}
                    {c.company && <span className="font-normal text-slate-500"> · {c.company.name}</span>}
                  </span>
                  <span className="block truncate text-xs text-slate-500">{c.email}</span>
                </span>
                <span className="flex shrink-0 items-center gap-1">
                  <CampaignTags campaigns={c.campaigns} max={1} />
                </span>
              </label>
            </li>
          ))}
        </ul>
      )}
      {data && (
        <Pagination
          meta={data.meta}
          onPage={setPage}
          pageSize={pageSize}
          onPageSize={(n) => {
            setPageSize(n);
            setPage(1);
          }}
        />
      )}
      {picked.size > 0 && (
        <div className="border-t border-slate-200">
          <PickedPeople value={value} onChange={onChange} />
        </div>
      )}
    </div>
  );
}

/** Everyone picked so far, each with a button to correct their details or take them off the list. */
export function PickedPeople({ value, onChange }: { value: People; onChange: (p: People) => void }) {
  const [all, setAll] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);
  const people = [...value.picked];
  const shown = all ? people : people.slice(0, 5);
  return (
    <div>
      <p className="bg-slate-50 px-3 py-2 text-sm font-medium text-slate-900">Picked ({people.length})</p>
      <ul className="max-h-72 divide-y divide-slate-100 overflow-y-auto" aria-label="Picked people">
        {shown.map(([id, contact]) => (
          <PickedPerson
            key={id}
            id={id}
            contact={contact}
            onEdit={() => setEditing(id)}
            onRemove={() => {
              const picked = new Map(value.picked);
              picked.delete(id);
              onChange({ picked, all: null });
            }}
          />
        ))}
      </ul>
      {people.length > 5 && (
        <button type="button" className="btn-ghost btn-sm m-2" onClick={() => setAll((v) => !v)}>
          {all ? 'Show fewer' : `Show all ${people.length}`}
        </button>
      )}
      {editing && (
        <EditContact
          id={editing}
          onClose={() => setEditing(null)}
          onSaved={(c) => value.picked.has(c.id) && onChange({ picked: new Map(value.picked).set(c.id, c), all: null })}
        />
      )}
    </div>
  );
}

function PickedPerson({ id, contact, onEdit, onRemove }: { id: string; contact: Contact | null; onEdit: () => void; onRemove: () => void }) {
  const { canEdit } = usePermissions();
  const { data } = useGetContactQuery(id, { skip: Boolean(contact) });
  const c = contact ?? data;
  const name = c ? personName(c) : 'Loading…';
  return (
    <li className="flex items-center gap-3 px-3 py-2 text-sm">
      <span className="min-w-0 flex-1">
        <span className="block truncate font-medium text-slate-900">
          {name}
          {c?.company && <span className="font-normal text-slate-500"> · {c.company.name}</span>}
        </span>
        {c && <span className={`block truncate text-xs ${c.email ? 'text-slate-500' : 'text-amber-700'}`}>{c.email ?? 'No email address, will be skipped'}</span>}
      </span>
      {c && canEdit(c.ownerId) && (
        <button type="button" className="btn-ghost btn-sm" onClick={onEdit} aria-label={`Edit ${name}`} title="Edit">
          <Pencil className="h-4 w-4" />
        </button>
      )}
      <button type="button" className="btn-ghost btn-sm text-red-600 hover:bg-red-50" onClick={onRemove} aria-label={`Remove ${name}`} title="Remove from the list">
        <Trash2 className="h-4 w-4" />
      </button>
    </li>
  );
}
