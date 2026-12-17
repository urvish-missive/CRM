import { useEffect } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { toast } from 'sonner';
import { Field, Modal, Spinner } from '@/components/ui';
import { getErrorMessage } from '@/lib/utils';
import type { Contact } from '@/types';
import { useGetListsQuery } from '@/features/lists/listsApi';
import { useCreateContactMutation, useGetContactQuery, useUpdateContactMutation } from './contactsApi';

const schema = z.object({
  email: z.string().trim().email('Enter a valid email'),
  firstName: z.string().max(100),
  lastName: z.string().max(100),
  company: z.string().max(150),
  status: z.enum(['SUBSCRIBED', 'UNSUBSCRIBED', 'BOUNCED']),
  tags: z.string().max(500),
  listIds: z.array(z.string()),
});
type FormValues = z.infer<typeof schema>;

interface Props {
  open: boolean;
  onClose: () => void;
  contact?: Contact | null;
  defaultListId?: string;
}

export function ContactFormModal({ open, onClose, contact, defaultListId }: Props) {
  const editing = Boolean(contact);
  const { data: lists = [] } = useGetListsQuery();
  const { data: detail } = useGetContactQuery(contact?.id ?? '', { skip: !contact });
  const [create, { isLoading: creating }] = useCreateContactMutation();
  const [update, { isLoading: updating }] = useUpdateContactMutation();

  const { register, handleSubmit, reset, formState } = useForm<FormValues>({ resolver: zodResolver(schema) });

  useEffect(() => {
    if (!open) return;
    reset({
      email: contact?.email ?? '',
      firstName: contact?.firstName ?? '',
      lastName: contact?.lastName ?? '',
      company: contact?.company ?? '',
      status: contact?.status ?? 'SUBSCRIBED',
      tags: contact?.tags.map((t) => t.name).join(', ') ?? '',
      listIds: detail?.lists.map((l) => l.id) ?? (defaultListId ? [defaultListId] : []),
    });
  }, [open, contact, detail, defaultListId, reset]);

  const onSubmit = handleSubmit(async (v) => {
    const payload = {
      email: v.email,
      firstName: v.firstName || null,
      lastName: v.lastName || null,
      company: v.company || null,
      tags: v.tags
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean),
      listIds: v.listIds,
    };
    try {
      if (contact) await update({ id: contact.id, ...payload, status: v.status }).unwrap();
      else await create(payload).unwrap();
      toast.success(editing ? 'Contact updated' : 'Contact added');
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  });

  const busy = creating || updating;

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={editing ? 'Edit contact' : 'Add contact'}
      footer={
        <>
          <button type="button" className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button type="submit" form="contact-form" className="btn-primary" disabled={busy}>
            {busy && <Spinner />} {editing ? 'Save changes' : 'Add contact'}
          </button>
        </>
      }
    >
      <form id="contact-form" onSubmit={onSubmit} className="space-y-4" noValidate>
        <Field label="Email" error={formState.errors.email?.message}>
          <input type="email" className="input" autoFocus {...register('email')} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="First name">
            <input className="input" {...register('firstName')} />
          </Field>
          <Field label="Last name">
            <input className="input" {...register('lastName')} />
          </Field>
        </div>
        <Field label="Company">
          <input className="input" {...register('company')} />
        </Field>
        <Field label="Tags" hint="Comma separated, e.g. vip, webinar-2026">
          <input className="input" {...register('tags')} />
        </Field>
        {editing && (
          <Field label="Status">
            <select className="input" {...register('status')}>
              <option value="SUBSCRIBED">Subscribed</option>
              <option value="UNSUBSCRIBED">Unsubscribed</option>
              <option value="BOUNCED">Bounced</option>
            </select>
          </Field>
        )}
        {lists.length > 0 && (
          <div>
            <span className="label">Lists</span>
            <div className="max-h-36 space-y-1.5 overflow-y-auto rounded-lg border border-slate-200 p-3">
              {lists.map((l) => (
                <label key={l.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" value={l.id} className="rounded border-slate-300 text-brand-700" {...register('listIds')} />
                  {l.name}
                </label>
              ))}
            </div>
          </div>
        )}
      </form>
    </Modal>
  );
}
