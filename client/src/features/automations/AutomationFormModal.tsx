import { useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { toast } from 'sonner';
import { Field, Modal, Spinner } from '@/components/ui';
import { useGetTeamQuery } from '@/features/team/teamApi';
import { useGetCampaignsQuery } from '@/features/email/emailApi';
import { CONNECT_NOTE_LIMIT, MessageEditor } from '@/features/email/outreach';
import { useGetAiStatusQuery } from '@/features/ai/aiApi';
import { cn, getErrorMessage, lifecycleHelp, lifecycleLabels } from '@/lib/utils';
import type { AutomationAction, AutomationInput, AutomationTrigger, LifecycleStage, LinkedInKind } from '@/types';
import { useCreateAutomationMutation, useUpdateAutomationMutation } from './automationsApi';
import { actionLabels, newAction, triggers } from './rules';

const stages = Object.keys(lifecycleLabels) as LifecycleStage[];

/** Create or edit one rule. `id` is set when editing. */
export function AutomationFormModal({ id, initial, onClose }: { id?: string; initial: AutomationInput; onClose: () => void }) {
  const [rule, setRule] = useState(initial);
  const [create, { isLoading: creating }] = useCreateAutomationMutation();
  const [update, { isLoading: updating }] = useUpdateAutomationMutation();
  const busy = creating || updating;
  const needsStage = rule.trigger === 'STAGE_CHANGED' || rule.trigger === 'NO_ACTIVITY';

  const setCondition = (c: Partial<AutomationInput['conditions']>) => setRule((r) => ({ ...r, conditions: { ...r.conditions, ...c } }));
  const setAction = (i: number, a: AutomationAction) => setRule((r) => ({ ...r, actions: r.actions.map((x, n) => (n === i ? a : x)) }));
  const toggleStage = (s: LifecycleStage) =>
    setCondition({ stages: rule.conditions.stages.includes(s) ? rule.conditions.stages.filter((x) => x !== s) : [...rule.conditions.stages, s] });

  const problem = !rule.name.trim()
    ? 'Give the rule a name'
    : needsStage && !rule.conditions.stages.length
      ? 'Choose at least one stage'
      : !rule.actions.length
        ? 'Add at least one action'
        : rule.actions.map(actionProblem).find(Boolean);

  const save = async () => {
    if (problem) {
      toast.error(problem);
      return;
    }
    try {
      if (id) await update({ id, body: rule }).unwrap();
      else await create(rule).unwrap();
      toast.success(id ? 'Rule saved' : 'Rule is on');
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={id ? 'Edit rule' : 'New rule'}
      description="When this happens to a lead, do that."
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn-primary" onClick={() => void save()} disabled={busy}>
            {busy && <Spinner />} {id ? 'Save' : 'Turn on'}
          </button>
        </>
      }
    >
      <div className="space-y-5">
        <Field label="Name" htmlFor="au-name">
          <input id="au-name" className="input" maxLength={120} value={rule.name} onChange={(e) => setRule({ ...rule, name: e.target.value })} placeholder="e.g. Answer website leads" />
        </Field>

        <Field label="When" htmlFor="au-trigger" hint={triggers[rule.trigger].hint}>
          <select id="au-trigger" className="input" value={rule.trigger} onChange={(e) => setRule({ ...rule, trigger: e.target.value as AutomationTrigger })}>
            {Object.entries(triggers).map(([k, t]) => (
              <option key={k} value={k}>
                {t.label}
              </option>
            ))}
          </select>
        </Field>

        {rule.trigger === 'NO_ACTIVITY' && (
          <Field label="Days without contact" htmlFor="au-days">
            <input id="au-days" type="number" min={1} max={365} className="input w-28" value={rule.conditions.days} onChange={(e) => setCondition({ days: Math.min(365, Math.max(1, Number(e.target.value) || 1)) })} />
          </Field>
        )}

        <fieldset>
          <legend className="label">{rule.trigger === 'STAGE_CHANGED' ? 'Moved to one of these stages' : needsStage ? 'Only leads in these stages' : 'Only leads in these stages (none chosen = any stage)'}</legend>
          <div className="flex flex-wrap gap-1.5">
            {stages.map((s) => {
              const on = rule.conditions.stages.includes(s);
              return (
                <button
                  key={s}
                  type="button"
                  aria-pressed={on}
                  title={lifecycleHelp[s]}
                  onClick={() => toggleStage(s)}
                  className={cn('rounded-full border px-2.5 py-1 text-xs font-medium', on ? 'border-brand-400 bg-brand-50 text-brand-800' : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50')}
                >
                  {lifecycleLabels[s]}
                </button>
              );
            })}
          </div>
        </fieldset>

        <Field label="Only when the source contains (optional)" htmlFor="au-source" hint="For example Website, Referral or the name of an imported file.">
          <input id="au-source" className="input" maxLength={100} value={rule.conditions.source} onChange={(e) => setCondition({ source: e.target.value })} />
        </Field>

        <div>
          <p className="label">Then</p>
          <ol className="space-y-3">
            {rule.actions.map((a, i) => (
              <li key={i} className="space-y-3 rounded-lg border border-slate-200 p-3">
                <div className="flex items-center gap-2">
                  <select className="input" value={a.type} aria-label={`Action ${i + 1}`} onChange={(e) => setAction(i, newAction(e.target.value as AutomationAction['type']))}>
                    {Object.entries(actionLabels).filter(([k]) => k !== 'QUEUE_LINKEDIN').map(([k, v]) => (
                      <option key={k} value={k}>
                        {v}
                      </option>
                    ))}
                  </select>
                  <button type="button" className="btn-ghost btn-sm text-red-600 hover:bg-red-50" aria-label={`Remove action ${i + 1}`} onClick={() => setRule((r) => ({ ...r, actions: r.actions.filter((_, n) => n !== i) }))}>
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
                <ActionFields action={a} onChange={(x) => setAction(i, x)} index={i} />
              </li>
            ))}
          </ol>
          {rule.actions.length < 5 && (
            <button type="button" className="btn-secondary btn-sm mt-3" onClick={() => setRule((r) => ({ ...r, actions: [...r.actions, newAction('FOLLOW_UP')] }))}>
              <Plus className="h-4 w-4" /> Add action
            </button>
          )}
        </div>
      </div>
    </Modal>
  );
}

function actionProblem(a: AutomationAction) {
  if (a.type === 'FOLLOW_UP' && !a.subject.trim()) return 'Write what the follow-up is';
  if (a.type === 'ADD_TO_CAMPAIGN' && !a.campaignId) return 'Choose a campaign';
  if (a.type === 'ASSIGN_OWNER' && !a.ownerId) return 'Choose a teammate';
  if (a.type === 'QUEUE_LINKEDIN' && !a.text.trim()) return 'Write the LinkedIn message';
  if (a.type === 'QUEUE_LINKEDIN' && !a.useAi && a.kind === 'CONNECT' && a.text.length > CONNECT_NOTE_LIMIT) return `Connection notes can be at most ${CONNECT_NOTE_LIMIT} characters`;
  return null;
}

function ActionFields({ action: a, onChange, index }: { action: AutomationAction; onChange: (a: AutomationAction) => void; index: number }) {
  const { data: campaigns = [] } = useGetCampaignsQuery();
  const { data: team = [] } = useGetTeamQuery();
  const { data: ai } = useGetAiStatusQuery();
  const id = `au-${index}`;
  switch (a.type) {
    case 'SET_STAGE':
      return (
        <Field label="New stage" htmlFor={id} hint="Leads only move forward: one that is already further along, or closed, is left alone.">
          <select id={id} className="input" value={a.stage} onChange={(e) => onChange({ ...a, stage: e.target.value as LifecycleStage })}>
            {stages.map((s) => (
              <option key={s} value={s}>
                {lifecycleLabels[s]}
              </option>
            ))}
          </select>
        </Field>
      );
    case 'FOLLOW_UP':
      return (
        <div className="grid gap-3 sm:grid-cols-[1fr_9rem]">
          <Field label="What to do" htmlFor={id} hint="Goes to the lead's owner and shows on the dashboard when it is due.">
            <input id={id} className="input" maxLength={200} value={a.subject} onChange={(e) => onChange({ ...a, subject: e.target.value })} placeholder="e.g. Call them" />
          </Field>
          <Field label="Due after (days)" htmlFor={`${id}-days`}>
            <input id={`${id}-days`} type="number" min={0} max={90} className="input" value={a.days} onChange={(e) => onChange({ ...a, days: Math.min(90, Math.max(0, Number(e.target.value) || 0)) })} />
          </Field>
        </div>
      );
    case 'ADD_TO_CAMPAIGN': {
      const open = campaigns.filter((c) => c.status !== 'COMPLETED' || c.id === a.campaignId);
      const chosen = campaigns.find((c) => c.id === a.campaignId);
      return (
        <Field
          label="Campaign"
          htmlFor={id}
          hint={chosen && chosen.status !== 'ACTIVE' ? 'This campaign is not running. Leads are added and wait until you start it.' : 'The campaign stays open and starts each new lead at step 1.'}
        >
          <select id={id} className="input" value={a.campaignId} onChange={(e) => onChange({ ...a, campaignId: e.target.value })}>
            <option value="">Choose a campaign…</option>
            {open.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
      );
    }
    case 'QUEUE_LINKEDIN':
      return (
        <div className="space-y-3">
          <select className="input" value={a.kind} aria-label="What to send" onChange={(e) => onChange({ ...a, kind: e.target.value as LinkedInKind })}>
            <option value="MESSAGE">Message (to people you're connected with)</option>
            <option value="CONNECT">Connection request note (max {CONNECT_NOTE_LIMIT} characters)</option>
          </select>
          <label className="flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" checked={a.useAi} disabled={!a.useAi && ai?.keyConfigured === false} onChange={(e) => onChange({ ...a, useAi: e.target.checked })} />
            Write it with AI for each person{ai?.keyConfigured === false && ' (AI is not set up yet)'}
          </label>
          {a.useAi ? (
            <Field label="Tell the AI what the message is for" htmlFor={id}>
              <textarea id={id} className="input" rows={3} maxLength={3000} value={a.text} onChange={(e) => onChange({ ...a, text: e.target.value })} />
            </Field>
          ) : (
            <MessageEditor id={id} value={a.text} onChange={(text) => onChange({ ...a, text })} rows={4} limit={a.kind === 'CONNECT' ? CONNECT_NOTE_LIMIT : undefined} placeholder="Hi {{firstName|there}}, …" />
          )}
          <p className="text-xs text-slate-500">It waits on the LinkedIn page for the lead's owner to send.</p>
        </div>
      );
    case 'ASSIGN_OWNER':
      return (
        <Field label="Teammate" htmlFor={id}>
          <select id={id} className="input" value={a.ownerId} onChange={(e) => onChange({ ...a, ownerId: e.target.value })}>
            <option value="">Choose a teammate…</option>
            {team
              .filter((m) => m.active)
              .map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
          </select>
        </Field>
      );
    case 'STOP_OUTREACH':
      return <p className="text-xs text-slate-500">Takes the lead out of running campaigns and skips LinkedIn messages that were not sent yet.</p>;
  }
}
