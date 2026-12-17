import { useState } from 'react';
import { Link } from 'react-router-dom';
import { ListChecks, Pencil, Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { EmptyState, Field, Modal, PageHeader, PageLoader, Spinner } from '@/components/ui';
import { formatDate, formatNumber, getErrorMessage } from '@/lib/utils';
import type { ContactList } from '@/types';
import { useCreateListMutation, useDeleteListMutation, useGetListsQuery, useUpdateListMutation } from './listsApi';

export function ListFormModal({ open, onClose, list }: { open: boolean; onClose: () => void; list?: ContactList | null }) {
  const [create, { isLoading: creating }] = useCreateListMutation();
  const [update, { isLoading: updating }] = useUpdateListMutation();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [prevOpen, setPrevOpen] = useState(false);

  // Reset fields each time the modal opens
  if (open !== prevOpen) {
    setPrevOpen(open);
    if (open) {
      setName(list?.name ?? '');
      setDescription(list?.description ?? '');
    }
  }

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    try {
      if (list) await update({ id: list.id, name, description: description || null }).unwrap();
      else await create({ name, description: description || null }).unwrap();
      toast.success(list ? 'List updated' : 'List created');
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={list ? 'Edit list' : 'New list'}
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn-primary" type="submit" form="list-form" disabled={creating || updating || !name.trim()}>
            {(creating || updating) && <Spinner />} {list ? 'Save' : 'Create list'}
          </button>
        </>
      }
    >
      <form id="list-form" className="space-y-4" onSubmit={submit}>
        <Field label="Name">
          <input className="input" autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={120} />
        </Field>
        <Field label="Description">
          <textarea className="input" rows={3} value={description} onChange={(e) => setDescription(e.target.value)} />
        </Field>
      </form>
    </Modal>
  );
}

export default function ListsPage() {
  const { data: lists = [], isLoading } = useGetListsQuery();
  const [remove] = useDeleteListMutation();
  const [editing, setEditing] = useState<ContactList | null>(null);
  const [open, setOpen] = useState(false);

  const onDelete = async (l: ContactList) => {
    if (!confirm(`Delete "${l.name}"? Contacts stay in your account; only the list is removed.`)) return;
    try {
      await remove(l.id).unwrap();
      toast.success('List deleted');
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <>
      <PageHeader
        title="Lists"
        description="Group contacts into audiences. Campaigns can send to a list, or automatically when someone joins one"
        actions={
          <button
            className="btn-primary"
            onClick={() => {
              setEditing(null);
              setOpen(true);
            }}
          >
            <Plus className="h-4 w-4" /> New list
          </button>
        }
      />

      {isLoading ? (
        <PageLoader />
      ) : lists.length === 0 ? (
        <div className="card">
          <EmptyState icon={ListChecks} title="No lists yet" description="Create a list to start building an audience." />
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {lists.map((l) => (
            <div key={l.id} className="card flex flex-col p-5">
              <div className="flex items-start justify-between gap-2">
                <Link to={`/lists/${l.id}`} className="font-semibold text-slate-900 hover:text-brand-700">
                  {l.name}
                </Link>
                <div className="-mr-2 -mt-1 flex">
                  <button
                    className="btn-ghost"
                    aria-label="Edit list"
                    onClick={() => {
                      setEditing(l);
                      setOpen(true);
                    }}
                  >
                    <Pencil className="h-4 w-4" />
                  </button>
                  <button className="btn-ghost hover:text-red-600" aria-label="Delete list" onClick={() => onDelete(l)}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              </div>
              <p className="mt-1 line-clamp-2 flex-1 text-sm text-slate-500">{l.description || 'No description'}</p>
              <div className="mt-4 flex items-end justify-between">
                <div>
                  <p className="text-2xl font-semibold">{formatNumber(l.subscribedCount)}</p>
                  <p className="text-xs text-slate-500">
                    subscribed of {formatNumber(l.memberCount)} members
                  </p>
                </div>
                <p className="text-xs text-slate-400">Created {formatDate(l.createdAt, false)}</p>
              </div>
            </div>
          ))}
        </div>
      )}

      <ListFormModal open={open} onClose={() => setOpen(false)} list={editing} />
    </>
  );
}
