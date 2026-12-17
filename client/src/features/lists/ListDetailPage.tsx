import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, Pencil } from 'lucide-react';
import { PageHeader, PageLoader } from '@/components/ui';
import { formatNumber, getErrorMessage } from '@/lib/utils';
import ContactsPage from '@/features/contacts/ContactsPage';
import { useGetListQuery } from './listsApi';
import { ListFormModal } from './ListsPage';

export default function ListDetailPage() {
  const { id = '' } = useParams();
  const { data: list, isLoading, error } = useGetListQuery(id);
  const [editOpen, setEditOpen] = useState(false);

  if (isLoading) return <PageLoader />;
  if (error || !list) return <p className="text-sm text-red-600">{getErrorMessage(error, 'List not found')}</p>;

  return (
    <>
      <Link to="/lists" className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-900">
        <ArrowLeft className="h-4 w-4" /> Lists
      </Link>
      <PageHeader
        title={list.name}
        description={`${formatNumber(list.subscribedCount)} subscribed · ${formatNumber(list.memberCount)} members${
          list.description ? ` · ${list.description}` : ''
        }`}
        actions={
          <button className="btn-secondary" onClick={() => setEditOpen(true)}>
            <Pencil className="h-4 w-4" /> Edit list
          </button>
        }
      />
      <ContactsPage listId={id} embedded />
      <ListFormModal open={editOpen} onClose={() => setEditOpen(false)} list={list} />
    </>
  );
}
