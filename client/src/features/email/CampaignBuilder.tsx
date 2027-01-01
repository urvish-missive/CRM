import { useState, type ReactNode } from 'react';
import { useLocation } from 'react-router-dom';
import { ArrowLeft, Play } from 'lucide-react';
import { toast } from 'sonner';
import { Field, Spinner } from '@/components/ui';
import { confirmDialog } from '@/components/ui/ConfirmDialog';
import { usePermissions } from '@/hooks/usePermissions';
import { formatNumber, getErrorMessage } from '@/lib/utils';
import type { Contact } from '@/types';
import { useAddCampaignContactsMutation, useCreateCampaignMutation, useGetSendersQuery, useStartCampaignMutation } from './emailApi';
import { EmailsEditor, isComplete, newEmail, type EmailDraft } from './EmailsEditor';
import { PeoplePicker, PickedPeople, addedMessage, countOf, nobody, selectionOf, type People } from './PeoplePicker';
import { ScheduleSection, scheduleSummary, type ScheduleValue } from './schedule';
import { SenderSelect, useDefaultSender } from './SenderSelect';

/** A new campaign on one page: a name, the people, the emails, start. */
export function CampaignBuilder({ onBack, onDone }: { onBack: () => void; onDone: (id: string) => void }) {
  const { user } = usePermissions();
  // People ticked on the Contacts page
  const given = (useLocation().state as { contactIds?: string[] } | null)?.contactIds;
  const [name, setName] = useState('');
  const [chosenSender, setSenderId] = useState<string | null>(null);
  const fallback = useDefaultSender();
  const senderId = chosenSender ?? fallback?.id ?? '';
  const { data: senders = [] } = useGetSendersQuery();
  const mailbox = senders.find((s) => s.id === senderId);
  const [people, setPeople] = useState<People>(() => (given?.length ? { picked: new Map(given.map((id) => [id, null])), all: null } : nobody));
  const [changing, setChanging] = useState(!given?.length);
  const [emails, setEmails] = useState<EmailDraft[]>([newEmail(0)]);
  const [schedule, setSchedule] = useState<ScheduleValue>({
    sendDays: '1,2,3,4,5',
    sendFrom: 540,
    sendTo: 1020,
    timezone: Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC',
    startAt: null,
  });
  const [create] = useCreateCampaignMutation();
  const [add] = useAddCampaignContactsMutation();
  const [start] = useStartCampaignMutation();
  const [busy, setBusy] = useState<'save' | 'start' | null>(null);

  const count = countOf(people);
  const missing = [
    !name.trim() && 'a name',
    !senderId && 'a mailbox',
    !count && 'people',
    !emails.every(isComplete) && (emails.length > 1 ? 'the text of every email' : 'the first email'),
  ].filter(Boolean);

  const save = async (startNow: boolean) => {
    if (
      startNow &&
      !(await confirmDialog({
        title: `Email ${formatNumber(count)} ${count === 1 ? 'person' : 'people'}?`,
        message: `The first email goes out ${scheduleSummary(schedule)}. Follow-ups go only to people who did not reply.`,
        confirmLabel: 'Start campaign',
        danger: false,
      }))
    )
      return;
    setBusy(startNow ? 'start' : 'save');
    let id: string | null = null;
    try {
      // Follow-ups nothing was written in yet are left out of a draft
      const steps = emails.filter((e) => e.body.trim() || e.subject?.trim());
      id = (await create({ name: name.trim(), senderId: senderId || null, steps, ...schedule }).unwrap()).id;
      const added = count ? await add({ id, ...selectionOf(people) }).unwrap() : null;
      if (startNow) await start(id).unwrap();
      toast.success(`${startNow ? 'Campaign started.' : 'Draft saved.'}${added ? ` ${addedMessage(added)}` : ''}`);
    } catch (err) {
      toast.error(getErrorMessage(err));
    } finally {
      setBusy(null);
    }
    // Once it exists, go on from its own page, also when adding people or starting failed
    if (id) onDone(id);
  };

  const known = [...people.picked.values()].filter((c): c is Contact => Boolean(c)).slice(0, 50);

  return (
    <div>
      <button onClick={onBack} className="mb-3 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="h-4 w-4" /> All campaigns
      </button>
      <h1 className="mb-6 text-2xl font-semibold tracking-tight">New campaign</h1>
      <div className="space-y-6 pb-24">
        <Section number={1} title="Name">
          <div className="grid gap-4 md:grid-cols-2">
            <Field label="Campaign name" htmlFor="c-name" hint="Shown as a tag on everyone you add. Only your team sees it.">
              <input id="c-name" className="input" maxLength={150} autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Africa Tech, January" />
            </Field>
            <SenderSelect value={senderId} onChange={setSenderId} />
          </div>
        </Section>
        <Section number={2} title="People">
          {changing ? (
            <PeoplePicker value={people} onChange={setPeople} />
          ) : (
            <>
              <p className="mb-3 flex flex-wrap items-center gap-3 text-sm text-slate-700">
                {count} {count === 1 ? 'person' : 'people'} ticked on the Contacts page.
                <button type="button" className="btn-secondary btn-sm" onClick={() => setChanging(true)}>
                  Pick more
                </button>
              </p>
              <div className="overflow-hidden rounded-lg border border-slate-200">
                <PickedPeople value={people} onChange={setPeople} />
              </div>
            </>
          )}
        </Section>
        <Section number={3} title="Emails" note="People who reply get no more follow-ups.">
          <EmailsEditor emails={emails} onChange={setEmails} people={known} sender={{ name: mailbox?.fromName ?? user?.name ?? 'Your name', email: mailbox?.fromEmail }} />
        </Section>
        <ScheduleSection value={schedule} onChange={setSchedule} />
      </div>
      <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center justify-end gap-3 border-t border-slate-200 bg-white px-4 py-3 sm:-mx-6 sm:px-6 lg:-mx-8 lg:px-8">
        {missing.length > 0 && <span className="mr-auto text-sm text-slate-500">Still needed: {missing.join(', ')}</span>}
        <button className="btn-secondary" disabled={!name.trim() || busy !== null} onClick={() => void save(false)}>
          {busy === 'save' && <Spinner />} Save draft
        </button>
        <button className="btn-primary" disabled={missing.length > 0 || busy !== null} onClick={() => void save(true)}>
          {busy === 'start' ? <Spinner /> : <Play className="h-4 w-4" />} Start campaign
        </button>
      </div>
    </div>
  );
}

function Section({ number, title, note, children }: { number: number; title: string; note?: string; children: ReactNode }) {
  return (
    <section className="card p-5">
      <h2 className="mb-4 flex flex-wrap items-center gap-2 font-semibold text-slate-900">
        <span className="flex h-6 w-6 items-center justify-center rounded-full bg-brand-50 text-xs font-semibold text-brand-800 ring-1 ring-brand-200">{number}</span>
        {title}
        {note && <span className="text-sm font-normal text-slate-500">{note}</span>}
      </h2>
      {children}
    </section>
  );
}
