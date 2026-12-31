import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, Briefcase, Building2, Linkedin, Mail, MessageSquareReply, Pencil, Phone, Sparkles, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Badge, Detail, LifecycleBadge, OwnerCell, PageLoader } from '@/components/ui';
import { LinkedInStatusBadge } from '@/features/email/outreach';
import { AiWriterModal } from '@/features/ai/AiWriterModal';
import { usePermissions } from '@/hooks/usePermissions';
import { formatDate, getErrorMessage, personName } from '@/lib/utils';
import { ActivityPanel } from '@/features/activities/ActivityPanel';
import { useGetNotificationsQuery, useMarkNotificationsReadMutation } from '@/features/notifications/notificationsApi';
import { useMarkRepliedMutation } from '@/features/leads/leadsApi';
import { ScoreCard } from '@/features/leads/ScoreBadge';
import { useDeleteContactMutation, useGetContactQuery } from './contactsApi';
import { ContactFormModal } from './ContactFormModal';
import { confirmDialog } from '@/components/ui/ConfirmDialog';

export default function ContactDetailPage() {
  const { id = '' } = useParams();
  const navigate = useNavigate();
  const { canEdit } = usePermissions();
  const { data: contact, isLoading, error } = useGetContactQuery(id);
  const [remove] = useDeleteContactMutation();
  const [markReplied, { isLoading: marking }] = useMarkRepliedMutation();
  const [editing, setEditing] = useState(false);
  const [aiOpen, setAiOpen] = useState(false);

  // Seeing the contact is seeing their reply.
  const { data: notifications } = useGetNotificationsQuery();
  const [markRead] = useMarkNotificationsReadMutation();
  const hasUnread = notifications?.items.some((n) => n.contactId === id && !n.readAt) ?? false;
  useEffect(() => {
    if (hasUnread) void markRead({ contactId: id });
  }, [hasUnread, id, markRead]);

  if (isLoading) return <PageLoader />;
  if (error || !contact) return <p className="card p-6 text-sm text-red-600">{getErrorMessage(error, 'Contact not found')}</p>;

  const editable = canEdit(contact.ownerId);
  const name = personName(contact);

  const del = async () => {
    if (!(await confirmDialog({ title: `Delete ${name}?`, message: 'Their notes and activity history are deleted too. This cannot be undone.' }))) return;
    try {
      await remove(contact.id).unwrap();
      toast.success('Contact deleted');
      navigate('/contacts');
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const replied = async () => {
    try {
      const { campaignsStopped } = await markReplied({ id: contact.id, channel: 'EMAIL' }).unwrap();
      toast.success(`Reply noted${campaignsStopped ? '. Their campaign emails have stopped.' : ''}`);
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <div>
      <Link to="/contacts" className="mb-4 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="h-4 w-4" /> Contacts
      </Link>

      <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-center gap-4">
          <div className="flex h-14 w-14 items-center justify-center rounded-full bg-brand-100 text-lg font-semibold text-brand-800">
            {name
              .split(' ')
              .slice(0, 2)
              .map((p) => p[0])
              .join('')
              .toUpperCase()}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight">{name}</h1>
              <LifecycleBadge stage={contact.lifecycle} />
              <LinkedInStatusBadge status={contact.linkedinStatus} />
              {contact.doNotContact && <Badge tone="red">Do not contact</Badge>}
              {contact.unsubscribedAt && <Badge tone="red">Unsubscribed from email</Badge>}
            </div>
            <p className="text-sm text-slate-500">
              {[contact.jobTitle, contact.company?.name].filter(Boolean).join(' at ') || 'No company'}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap gap-2">
          <button className="btn-primary" onClick={() => setAiOpen(true)}>
            <Sparkles className="h-4 w-4" /> Write with AI
          </button>
          {contact.linkedinUrl && (
            <a className="btn-secondary" href={contact.linkedinUrl} target="_blank" rel="noopener noreferrer">
              <Linkedin className="h-4 w-4" /> LinkedIn
            </a>
          )}
          {contact.email && (
            <a className="btn-secondary" href={`mailto:${contact.email}`}>
              <Mail className="h-4 w-4" /> Email
            </a>
          )}
          {contact.phone && (
            <a className="btn-secondary" href={`tel:${contact.phone.replace(/[^\d+]/g, '')}`}>
              <Phone className="h-4 w-4" /> Call
            </a>
          )}
          {editable && (
            <>
              <button className="btn-secondary" onClick={() => void replied()} disabled={marking} title="Notes the reply and stops campaigns that are still writing to them">
                <MessageSquareReply className="h-4 w-4" /> They replied
              </button>
              <button className="btn-secondary" onClick={() => setEditing(true)}>
                <Pencil className="h-4 w-4" /> Edit
              </button>
              <button className="btn-ghost" onClick={del} aria-label="Delete contact">
                <Trash2 className="h-4 w-4" />
              </button>
            </>
          )}
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="space-y-6">
          <aside className="card space-y-4 p-5 text-sm">
            <Detail label="Email" icon={Mail}>
              {contact.email ? (
                <a href={`mailto:${contact.email}`} className="text-brand-700 hover:underline">
                  {contact.email}
                </a>
              ) : (
                '—'
              )}
            </Detail>
            <Detail label="LinkedIn" icon={Linkedin}>
              {contact.linkedinUrl ? (
                <a href={contact.linkedinUrl} target="_blank" rel="noopener noreferrer" className="break-all text-brand-700 hover:underline">
                  {contact.linkedinUrl.replace(/^https:\/\/www\./, '')}
                </a>
              ) : (
                '—'
              )}
            </Detail>
            <Detail label="Phone" icon={Phone}>
              {contact.phone ?? '—'}
            </Detail>
            <Detail label="Company" icon={Building2}>
              {contact.company ? (
                <Link to={`/companies/${contact.company.id}`} className="text-brand-700 hover:underline">
                  {contact.company.name}
                </Link>
              ) : (
                '—'
              )}
            </Detail>
            <Detail label="Job title" icon={Briefcase}>
              {contact.jobTitle ?? '—'}
            </Detail>
            <Detail label="Owner">
              <OwnerCell owner={contact.owner} />
            </Detail>
            <Detail label="Source">{contact.source ?? '—'}</Detail>
            <Detail label="Added">{formatDate(contact.createdAt, false)}</Detail>
            {contact.notes && (
              <Detail label="Notes">
                <p className="whitespace-pre-wrap">{contact.notes}</p>
              </Detail>
            )}
          </aside>
          {contact.score && <ScoreCard score={contact.score} />}
        </div>

        <div className="lg:col-span-2">
          <ActivityPanel links={{ contactId: contact.id }} />
        </div>
      </div>

      <AiWriterModal open={aiOpen} onClose={() => setAiOpen(false)} contact={contact} />
      <ContactFormModal open={editing} onClose={() => setEditing(false)} contact={contact} />
    </div>
  );
}
