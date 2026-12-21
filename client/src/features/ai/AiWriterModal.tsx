import { useState } from 'react';
import { Copy, Linkedin, ListPlus, Mail, Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { Field, Modal, Spinner } from '@/components/ui';
import { cn, getErrorMessage, personName } from '@/lib/utils';
import type { Contact, LinkedInKind, StepChannel } from '@/types';
import { CONNECT_NOTE_LIMIT, copyAndOpen } from '@/features/email/outreach';
import { useAddLinkedInMessageMutation } from '@/features/linkedin/linkedinApi';
import { useWriteWithAiMutation } from './aiApi';

type Kind = 'EMAIL' | LinkedInKind;
const kinds: { id: Kind; label: string; icon: typeof Mail }[] = [
  { id: 'EMAIL', label: 'Email', icon: Mail },
  { id: 'CONNECT', label: 'LinkedIn connection note', icon: Linkedin },
  { id: 'MESSAGE', label: 'LinkedIn message', icon: Linkedin },
];
const goals = ['First touch (cold)', 'Follow up, no reply yet', 'Follow up after a call or meeting', 'Re-engage a quiet lead', 'Ask for a referral'];
const tones = ['Friendly', 'Professional', 'Direct', 'Casual'];

/** Write one personalised email or LinkedIn message for a contact, using everything the CRM knows about them. */
export function AiWriterModal({ open, onClose, contact }: { open: boolean; onClose: () => void; contact: Contact }) {
  const [kind, setKind] = useState<Kind>(contact.email || !contact.linkedinUrl ? 'EMAIL' : 'MESSAGE');
  const [goal, setGoal] = useState(goals[0]!);
  const [tone, setTone] = useState(tones[0]!);
  const [instructions, setInstructions] = useState('');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [write, { isLoading }] = useWriteWithAiMutation();
  const [queue, { isLoading: queuing }] = useAddLinkedInMessageMutation();
  const channel: StepChannel = kind === 'EMAIL' ? 'EMAIL' : 'LINKEDIN';

  const generate = async () => {
    try {
      const r = await write({
        contactId: contact.id,
        channel,
        linkedinKind: kind === 'EMAIL' ? null : kind,
        goal,
        tone,
        instructions: instructions.trim() || null,
      }).unwrap();
      setSubject(r.subject);
      setBody(r.body);
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const addToQueue = async () => {
    try {
      await queue({ contactId: contact.id, kind: kind === 'CONNECT' ? 'CONNECT' : 'MESSAGE', message: body }).unwrap();
      toast.success('Added to your LinkedIn queue');
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const mailto = `mailto:${contact.email ?? ''}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={`Write to ${personName(contact)} with AI`}
      description="Uses their job, company, notes and history in this CRM. Check the draft before you send it."
      footer={
        body ? (
          <>
            <button className="btn-secondary" onClick={() => void copyAndOpen(subject ? `${subject}\n\n${body}` : body, null)}>
              <Copy className="h-4 w-4" /> Copy
            </button>
            {channel === 'EMAIL' ? (
              contact.email && (
                <a className="btn-primary" href={mailto}>
                  <Mail className="h-4 w-4" /> Open in email app
                </a>
              )
            ) : (
              <>
                <button className="btn-secondary" disabled={queuing || !contact.linkedinUrl} onClick={addToQueue}>
                  <ListPlus className="h-4 w-4" /> Save to LinkedIn queue
                </button>
                <button className="btn-primary" disabled={!contact.linkedinUrl} onClick={() => void copyAndOpen(body, contact.linkedinUrl)}>
                  <Linkedin className="h-4 w-4" /> Copy & open profile
                </button>
              </>
            )}
          </>
        ) : undefined
      }
    >
      <div className="space-y-4">
        <div className="flex flex-wrap gap-1.5">
          {kinds.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              onClick={() => setKind(id)}
              className={cn(
                'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium',
                kind === id ? 'bg-brand-50 text-brand-800 ring-1 ring-brand-200' : 'text-slate-600 hover:bg-slate-50',
              )}
            >
              <Icon className="h-4 w-4" /> {label}
            </button>
          ))}
        </div>
        {channel === 'LINKEDIN' && !contact.linkedinUrl && (
          <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
            This contact has no LinkedIn profile link yet. You can still write the message; add the link on the contact to open their profile.
          </p>
        )}
        {channel === 'EMAIL' && contact.unsubscribedAt && (
          <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">This contact unsubscribed from emails.</p>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Goal" htmlFor="ai-goal">
            <select id="ai-goal" className="input" value={goal} onChange={(e) => setGoal(e.target.value)}>
              {goals.map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </Field>
          <Field label="Tone" htmlFor="ai-tone">
            <select id="ai-tone" className="input" value={tone} onChange={(e) => setTone(e.target.value)}>
              {tones.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </select>
          </Field>
        </div>
        <Field label="Anything to include? (optional)" htmlFor="ai-instr" hint="e.g. what you sell, an offer, a link, a meeting time, a shared connection">
          <textarea id="ai-instr" className="input" rows={3} value={instructions} onChange={(e) => setInstructions(e.target.value)} maxLength={3000} />
        </Field>
        <button className="btn-primary" onClick={generate} disabled={isLoading}>
          {isLoading ? <Spinner /> : <Sparkles className="h-4 w-4" />} {body ? 'Write again' : 'Write message'}
        </button>

        {body && (
          <div className="space-y-3 border-t border-slate-100 pt-4">
            {channel === 'EMAIL' && (
              <Field label="Subject" htmlFor="ai-subject">
                <input id="ai-subject" className="input" value={subject} onChange={(e) => setSubject(e.target.value)} />
              </Field>
            )}
            <Field label="Message (you can edit it)" htmlFor="ai-body">
              <textarea id="ai-body" className="input" rows={9} value={body} onChange={(e) => setBody(e.target.value)} />
              {kind === 'CONNECT' && (
                <p className={cn('mt-1 text-right text-xs', body.length > CONNECT_NOTE_LIMIT ? 'text-red-600' : 'text-slate-400')}>
                  {body.length}/{CONNECT_NOTE_LIMIT}
                </p>
              )}
            </Field>
          </div>
        )}
      </div>
    </Modal>
  );
}
