import { useEffect, useState } from 'react';
import { Sparkles } from 'lucide-react';
import { toast } from 'sonner';
import { Field, Modal, Spinner } from '@/components/ui';
import { OwnerFilter, OwnerSelect } from '@/components/pickers';
import { getErrorMessage, lifecycleLabels } from '@/lib/utils';
import { usePermissions } from '@/hooks/usePermissions';
import type { LifecycleStage, LinkedInKind, LinkedInStatus } from '@/types';
import { CONNECT_NOTE_LIMIT, MessageEditor, linkedinStatusLabels } from '@/features/email/outreach';
import { useGetTemplatesQuery } from '@/features/email/emailApi';
import { useGetAiStatusQuery } from '@/features/ai/aiApi';
import { useQueueLinkedInMutation } from './linkedinApi';

/**
 * Put a LinkedIn note or message in the queue for many contacts: the ones ticked on the contacts list,
 * or everyone matching a filter. With AI on, each message is written for that person in the background.
 */
export function QueueLinkedInModal({ open, onClose, contactIds }: { open: boolean; onClose: () => void; contactIds?: string[] }) {
  const { editAll } = usePermissions();
  const [kind, setKind] = useState<LinkedInKind>('CONNECT');
  const [useAi, setUseAi] = useState(true);
  const [instructions, setInstructions] = useState('');
  const [message, setMessage] = useState('');
  const [assignee, setAssignee] = useState<string | null>(null);
  const [lifecycle, setLifecycle] = useState<LifecycleStage | ''>('');
  const [ownerId, setOwnerId] = useState('');
  const [search, setSearch] = useState('');
  // Connection notes go to people not contacted yet; messages to people already connected.
  const [liStatus, setLiStatus] = useState<LinkedInStatus | ''>('NONE');
  useEffect(() => setLiStatus(kind === 'CONNECT' ? 'NONE' : 'CONNECTED'), [kind]);
  const { data: templates = [] } = useGetTemplatesQuery({ channel: 'LINKEDIN' });
  const [queue, { isLoading }] = useQueueLinkedInMutation();
  const byFilter = !contactIds?.length;
  const { data: aiStatus } = useGetAiStatusQuery();
  const aiReady = aiStatus?.keyConfigured !== false;
  useEffect(() => {
    if (!aiReady) setUseAi(false);
  }, [aiReady]);

  const submit = async () => {
    try {
      const r = await queue({
        ...(byFilter
          ? { filter: {
                lifecycle: lifecycle || undefined,
                ownerId: ownerId || undefined,
                search: search.trim() || undefined,
                linkedinStatus: liStatus || undefined,
              },
            }
          : { contactIds }),
        kind,
        useAi,
        message: message.trim(),
        aiInstructions: useAi ? instructions.trim() || null : null,
        assigneeId: assignee,
      }).unwrap();
      const skipped = [
        r.noLinkedIn && `${r.noLinkedIn} without a LinkedIn link`,
        r.doNotContact && `${r.doNotContact} marked do not contact`,
        r.alreadyConnected && `${r.alreadyConnected} already sent a request or connected`,
        r.alreadyQueued && `${r.alreadyQueued} already in the queue`,
        r.notYours && `${r.notYours} owned by other reps`,
      ].filter(Boolean);
      toast.success(
        `${r.queued} added to the LinkedIn queue${useAi && r.queued ? '. AI is writing them now.' : ''}${skipped.length ? ` Skipped ${skipped.join(', ')}.` : ''}`,
        { duration: 8000 },
      );
      if (r.tooLong) toast.warning(`${r.tooLong} connection notes are over ${CONNECT_NOTE_LIMIT} characters. Shorten them before sending.`);
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="Add to LinkedIn queue"
      description={
        byFilter ? 'Choose who to message. Only contacts with a LinkedIn profile link are added.' : `${contactIds!.length} selected contacts (those with a LinkedIn link).`
      }
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn-primary" onClick={submit} disabled={isLoading}>
            {isLoading && <Spinner />} Add to queue
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {byFilter && (
          <div className="grid gap-3 rounded-lg bg-slate-50 p-3 sm:grid-cols-2">
            <input className="input" placeholder="Search name, company…" value={search} onChange={(e) => setSearch(e.target.value)} />
            <select className="input" value={lifecycle} onChange={(e) => setLifecycle(e.target.value as LifecycleStage | '')} aria-label="Stage">
              <option value="">All stages</option>
              {Object.entries(lifecycleLabels).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
            <OwnerFilter value={ownerId} onChange={setOwnerId} />
            <select className="input" value={liStatus} onChange={(e) => setLiStatus(e.target.value as LinkedInStatus | '')} aria-label="LinkedIn status">
              <option value="">Any LinkedIn status</option>
              {Object.entries(linkedinStatusLabels).map(([k, v]) => (
                <option key={k} value={k}>
                  LinkedIn: {v}
                </option>
              ))}
            </select>
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="What to send" htmlFor="li-kind">
            <select id="li-kind" className="input" value={kind} onChange={(e) => setKind(e.target.value as LinkedInKind)}>
              <option value="CONNECT">Connection request note (max {CONNECT_NOTE_LIMIT} characters)</option>
              <option value="MESSAGE">Message (to people you're connected with)</option>
            </select>
          </Field>
          <Field label="Who sends them" htmlFor="li-assignee" hint={editAll ? undefined : 'Messages go to your queue.'}>
            <OwnerSelect id="li-assignee" value={assignee} onChange={setAssignee} noneLabel="Each contact's owner" />
          </Field>
        </div>
        <label className="flex items-start gap-3 rounded-lg border border-slate-200 p-3">
          <input type="checkbox" className="mt-0.5" checked={useAi} disabled={!aiReady} onChange={(e) => setUseAi(e.target.checked)} />
          <span>
            <span className="flex items-center gap-1.5 text-sm font-medium text-slate-900">
              <Sparkles className="h-4 w-4 text-brand-700" /> Write each message with AI
            </span>
            <span className="text-xs text-slate-500">
              Personalised for every person from their job, company, notes and history. Optional base text below is used as the starting point.
            </span>
            {!aiReady && (
              <span className="mt-1 block text-xs text-amber-700">AI isn't set up yet: add ANTHROPIC_API_KEY to server/.env and restart the API.</span>
            )}
          </span>
        </label>
        {useAi && (
          <Field label="Tell the AI what these messages are for" htmlFor="li-instr" hint="e.g. We help logistics companies cut delivery costs. Invite them to a 15-minute call.">
            <textarea id="li-instr" className="input" rows={3} value={instructions} onChange={(e) => setInstructions(e.target.value)} maxLength={3000} />
          </Field>
        )}
        <Field label={useAi ? 'Base text (optional)' : 'Message'} htmlFor="li-msg">
          {templates.length > 0 && (
            <select
              className="input mb-2"
              value=""
              onChange={(e) => {
                const t = templates.find((x) => x.id === e.target.value);
                if (t) setMessage(t.body);
              }}
              aria-label="Use a template"
            >
              <option value="">Use a saved template…</option>
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                </option>
              ))}
            </select>
          )}
          <MessageEditor
            id="li-msg"
            value={message}
            onChange={setMessage}
            rows={5}
            limit={kind === 'CONNECT' ? CONNECT_NOTE_LIMIT : undefined}
            placeholder="Hi {{firstName|there}}, …"
          />
        </Field>
      </div>
    </Modal>
  );
}
