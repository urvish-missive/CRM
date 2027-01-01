import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Building2, Plus, Search } from 'lucide-react';
import { EmptyState, PageHeader, PageLoader, Pagination } from '@/components/ui';
import { OwnerFilter } from '@/components/pickers';
import { useDebounce } from '@/hooks/useDebounce';
import { usePageSize } from '@/hooks/usePageSize';
import { cn, getErrorMessage } from '@/lib/utils';
import { useGetCompaniesQuery } from './companiesApi';
import { CompanyFormModal } from './CompanyFormModal';

export default function CompaniesPage() {
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = usePageSize();
  const [search, setSearch] = useState('');
  const [ownerId, setOwnerId] = useState('');
  const [sort, setSort] = useState<'name' | 'createdAt'>('name');
  const [formOpen, setFormOpen] = useState(false);
  const debounced = useDebounce(search);
  const { data, isLoading, isFetching, error } = useGetCompaniesQuery({ page, pageSize, search: debounced, ownerId, sort });

  useEffect(() => setPage(1), [debounced, ownerId, sort]);

  return (
    <div className="page-fill">
      <PageHeader
        title="Companies"
        description="The organisations your contacts work at."
        actions={
          <button className="btn-primary" onClick={() => setFormOpen(true)}>
            <Plus className="h-4 w-4" /> Add company
          </button>
        }
      />
      <div className="card card-fill overflow-hidden">
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3">
          <div className="relative min-w-[200px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="input pl-9" placeholder="Search name, website, industry…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <OwnerFilter value={ownerId} onChange={setOwnerId} />
          <select className="input w-auto" value={sort} onChange={(e) => setSort(e.target.value as 'name' | 'createdAt')} aria-label="Sort">
            <option value="name">A–Z</option>
            <option value="createdAt">Newest first</option>
          </select>
        </div>
        {isLoading ? (
          <PageLoader />
        ) : error ? (
          <p className="p-6 text-sm text-red-600">{getErrorMessage(error)}</p>
        ) : !data?.data.length ? (
          <EmptyState
            icon={Building2}
            title={debounced || ownerId ? 'No matching companies' : 'No companies yet'}
            description="Companies are also created automatically when you import contacts with a company column."
            action={
              <button className="btn-primary" onClick={() => setFormOpen(true)}>
                <Plus className="h-4 w-4" /> Add company
              </button>
            }
          />
        ) : (
          <div className={cn('table-scroll', isFetching && 'opacity-60')}>
            <table className="table-base">
              <thead>
                <tr>
                  <th>Company</th>
                  <th>Industry</th>
                  <th>Location</th>
                  <th className="text-right">Contacts</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {data.data.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <Link to={`/companies/${c.id}`} className="font-medium text-slate-900 hover:text-brand-700 hover:underline">
                        {c.name}
                      </Link>
                      {c.domain && <p className="text-xs text-slate-500">{c.domain}</p>}
                    </td>
                    <td>{c.industry ?? <span className="text-slate-400">—</span>}</td>
                    <td>{[c.city, c.country].filter(Boolean).join(', ') || <span className="text-slate-400">—</span>}</td>
                    <td className="text-right">{c.contactCount}</td>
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
      <CompanyFormModal open={formOpen} onClose={() => setFormOpen(false)} />
    </div>
  );
}
