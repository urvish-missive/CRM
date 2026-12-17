import { useEffect, useMemo, useState } from 'react';
import { Pencil, Plus, Search, Trash2, Upload, Users } from 'lucide-react';
import { toast } from 'sonner';
import { Badge, EmptyState, PageHeader, PageLoader, Pagination, StatusBadge } from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { contactName, formatDate, getErrorMessage } from '@/lib/utils';
import type { BulkContactAction, Contact, ContactStatus } from '@/types';
import { useGetListsQuery } from '@/features/lists/listsApi';
import { useBulkContactsMutation, useDeleteContactMutation, useGetContactsQuery, useGetTagsQuery } from './contactsApi';
import { ContactFormModal } from './ContactFormModal';
import { ImportContactsModal } from './ImportContactsModal';

interface Props {
  /** When set, the table is scoped to one list (used by the list detail page). */
  listId?: string;
  embedded?: boolean;
}

export default function ContactsPage({ listId, embedded }: Props) {
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState<ContactStatus | ''>('');
  const [tagId, setTagId] = useState('');
  const [listFilter, setListFilter] = useState('');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [editing, setEditing] = useState<Contact | null>(null);
  const [formOpen, setFormOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const debouncedSearch = useDebounce(search);

  const effectiveList = listId ?? listFilter;
  const { data, isLoading, isFetching, error } = useGetContactsQuery({
    page,
    pageSize: 25,
    search: debouncedSearch,
    status,
    tagId,
    listId: effectiveList,
  });
  const { data: tags = [] } = useGetTagsQuery();
  const { data: lists = [] } = useGetListsQuery();
  const [bulk, { isLoading: bulkBusy }] = useBulkContactsMutation();
  const [remove] = useDeleteContactMutation();

  useEffect(() => {
    setPage(1);
    setSelected(new Set());
  }, [debouncedSearch, status, tagId, effectiveList]);

  const rows = useMemo(() => data?.data ?? [], [data]);
  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));

  const toggle = (id: string) =>
    setSelected((s) => {
      const next = new Set(s);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const runBulk = async (action: BulkContactAction, message: string) => {
    try {
      const { affected } = await bulk(action).unwrap();
      toast.success(`${message} (${affected})`);
      setSelected(new Set());
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const ids = [...selected];

  const onBulkSelect = (value: string) => {
    if (!value || !ids.length) return;
    if (value === 'delete') {
      if (confirm(`Delete ${ids.length} contact(s)? This cannot be undone.`)) void runBulk({ action: 'delete', ids }, 'Deleted');
    } else if (value === 'unsubscribe') void runBulk({ action: 'unsubscribe', ids }, 'Unsubscribed');
    else if (value === 'resubscribe') void runBulk({ action: 'resubscribe', ids }, 'Resubscribed');
    else if (value === 'addTags') {
      const input = prompt('Tags to add (comma separated)');
      const tagNames = input?.split(',').map((t) => t.trim()).filter(Boolean) ?? [];
      if (tagNames.length) void runBulk({ action: 'addTags', ids, tags: tagNames }, 'Tagged');
    } else if (value === 'removeFromList' && listId) {
      void runBulk({ action: 'removeFromList', ids, listId }, 'Removed from list');
    } else if (value.startsWith('list:')) {
      void runBulk({ action: 'addToList', ids, listId: value.slice(5) }, 'Added to list');
    }
  };

  const onDelete = async (c: Contact) => {
    if (!confirm(`Delete ${c.email}? This cannot be undone.`)) return;
    try {
      await remove(c.id).unwrap();
      toast.success('Contact deleted');
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const actions = (
    <>
      <button className="btn-secondary" onClick={() => setImportOpen(true)}>
        <Upload className="h-4 w-4" /> Import CSV
      </button>
      <button
        className="btn-primary"
        onClick={() => {
          setEditing(null);
          setFormOpen(true);
        }}
      >
        <Plus className="h-4 w-4" /> Add contact
      </button>
    </>
  );

  return (
    <>
      {embedded ? (
        <div className="mb-4 flex justify-end gap-2">{actions}</div>
      ) : (
        <PageHeader title="Contacts" description="Everyone you can email" actions={actions} />
      )}

      <div className="card overflow-hidden">
        <div className="flex flex-col gap-3 border-b border-slate-100 p-3 lg:flex-row lg:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              className="input pl-9"
              placeholder="Search name, email or company…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <select className="input w-auto" value={status} onChange={(e) => setStatus(e.target.value as ContactStatus | '')}>
              <option value="">All statuses</option>
              <option value="SUBSCRIBED">Subscribed</option>
              <option value="UNSUBSCRIBED">Unsubscribed</option>
              <option value="BOUNCED">Bounced</option>
            </select>
            <select className="input w-auto" value={tagId} onChange={(e) => setTagId(e.target.value)}>
              <option value="">All tags</option>
              {tags.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name} ({t.contactCount})
                </option>
              ))}
            </select>
            {!listId && (
              <select className="input w-auto" value={listFilter} onChange={(e) => setListFilter(e.target.value)}>
                <option value="">All lists</option>
                {lists.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {selected.size > 0 && (
          <div className="flex items-center gap-3 border-b border-brand-100 bg-brand-50 px-4 py-2 text-sm">
            <span className="font-medium text-brand-800">{selected.size} selected</span>
            <select
              className="input w-auto py-1.5"
              value=""
              disabled={bulkBusy}
              onChange={(e) => onBulkSelect(e.target.value)}
            >
              <option value="">Bulk actions…</option>
              <option value="addTags">Add tags…</option>
              {lists
                .filter((l) => l.id !== listId)
                .map((l) => (
                  <option key={l.id} value={`list:${l.id}`}>
                    Add to “{l.name}”
                  </option>
                ))}
              {listId && <option value="removeFromList">Remove from this list</option>}
              <option value="unsubscribe">Unsubscribe</option>
              <option value="resubscribe">Resubscribe</option>
              <option value="delete">Delete</option>
            </select>
            <button className="btn-ghost btn-sm ml-auto" onClick={() => setSelected(new Set())}>
              Clear
            </button>
          </div>
        )}

        {isLoading ? (
          <PageLoader />
        ) : error ? (
          <p className="p-6 text-sm text-red-600">{getErrorMessage(error)}</p>
        ) : rows.length === 0 ? (
          <EmptyState
            icon={Users}
            title={search || status || tagId || listFilter ? 'No contacts match your filters' : 'No contacts yet'}
            description="Add contacts one by one or import a CSV."
          />
        ) : (
          <div className={`overflow-x-auto transition-opacity ${isFetching ? 'opacity-60' : ''}`}>
            <table className="table-base">
              <thead>
                <tr>
                  <th className="w-10">
                    <input
                      type="checkbox"
                      aria-label="Select all"
                      className="rounded border-slate-300"
                      checked={allSelected}
                      onChange={() => setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.id)))}
                    />
                  </th>
                  <th>Contact</th>
                  <th>Company</th>
                  <th>Tags</th>
                  <th>Status</th>
                  <th>Added</th>
                  <th />
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <input
                        type="checkbox"
                        aria-label={`Select ${c.email}`}
                        className="rounded border-slate-300"
                        checked={selected.has(c.id)}
                        onChange={() => toggle(c.id)}
                      />
                    </td>
                    <td>
                      <div className="font-medium text-slate-900">{contactName(c) || '—'}</div>
                      <div className="text-xs text-slate-500">{c.email}</div>
                    </td>
                    <td>{c.company ?? <span className="text-slate-400">—</span>}</td>
                    <td className="max-w-xs whitespace-normal">
                      <div className="flex flex-wrap gap-1">
                        {c.tags.map((t) => (
                          <Badge key={t.id} tone="teal">
                            {t.name}
                          </Badge>
                        ))}
                      </div>
                    </td>
                    <td>
                      <StatusBadge status={c.status} />
                    </td>
                    <td className="text-slate-500">{formatDate(c.createdAt, false)}</td>
                    <td className="text-right">
                      <button
                        className="btn-ghost"
                        aria-label="Edit"
                        onClick={() => {
                          setEditing(c);
                          setFormOpen(true);
                        }}
                      >
                        <Pencil className="h-4 w-4" />
                      </button>
                      <button className="btn-ghost hover:text-red-600" aria-label="Delete" onClick={() => onDelete(c)}>
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {data && <Pagination meta={data.meta} onPage={setPage} />}
      </div>

      <ContactFormModal open={formOpen} onClose={() => setFormOpen(false)} contact={editing} defaultListId={listId} />
      <ImportContactsModal open={importOpen} onClose={() => setImportOpen(false)} defaultListId={listId} />
    </>
  );
}
