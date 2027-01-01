import { useEffect } from 'react';
import { toast } from 'sonner';
import { getErrorMessage } from '@/lib/utils';
import type { Contact } from '@/types';
import { ContactFormModal } from './ContactFormModal';
import { useGetContactQuery } from './contactsApi';

/** The contact form for a contact of which only the id is at hand. */
export function EditContact({ id, onClose, onSaved }: { id: string; onClose: () => void; onSaved?: (c: Contact) => void }) {
  const { data, error } = useGetContactQuery(id, { refetchOnMountOrArgChange: true });
  useEffect(() => {
    if (!error) return;
    toast.error(getErrorMessage(error));
    onClose();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [error]);
  return <ContactFormModal open={Boolean(data)} contact={data} onClose={onClose} onSaved={onSaved} />;
}
