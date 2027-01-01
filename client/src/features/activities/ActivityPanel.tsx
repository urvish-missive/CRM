import { useState } from 'react';
import { Link } from 'react-router-dom';
import {
  Calendar,
  CheckCircle2,
  Circle,
  ClipboardList,
  Linkedin,
  Mail,
  MessageSquare,
  Phone,
  Reply,
  Trash2,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { toast } from 'sonner';
import { Avatar, Spinner } from '@/components/ui';
import { OwnerSelect } from '@/components/pickers';
import { usePermissions } from '@/hooks/usePermissions';
import { activityLabels, cn, formatDate, formatDue, getErrorMessage, personName, startOfToday, timeAgo, toLocalInputValue } from '@/lib/utils';
import type { Activity, ActivityQuery, ActivityType } from '@/types';
import {
  useCreateActivityMutation,
  useDeleteActivityMutation,
  useGetActivitiesQuery,
  useUpdateActivityMutation,
} from './activitiesApi';
import { confirmDialog } from '@/components/ui/ConfirmDialog';

export const activityIcons: Record<ActivityType, LucideIcon> = {
  NOTE: MessageSquare,
  CALL: Phone,
  MEETING: Users,
  EMAIL: Mail,
  TASK: ClipboardList,
  LINKEDIN: Linkedin,
};

interface Links {
  contactId?: string;
  companyId?: string;
  dealId?: string;
}

/**
 * Composer plus timeline for one contact, company or deal. `links` picks the timeline;
 * `attach` adds extra links to new activities (e.g. a deal's contact).
 */
export function ActivityPanel({ links, attach, canLog = true }: { links: Links; attach?: Links; canLog?: boolean }) {
  const query: ActivityQuery = { ...links, pageSize: 100 };
  const { data: open } = useGetActivitiesQuery({ ...query, status: 'open' });
  const { data: done, isLoading } = useGetActivitiesQuery({ ...query, status: 'done' });

  return (
    <div className="space-y-5">
      {canLog && <ActivityComposer links={{ ...attach, ...links }} />}
      {!!open?.data.length && (
        <section>
          <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">To do</h3>
          <ul className="card divide-y divide-slate-100">
            {open.data.map((a) => (
              <ActivityItem key={a.id} activity={a} links={links} />
            ))}
          </ul>
        </section>
      )}
      <section>
        <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">History</h3>
        {isLoading ? (
          <div className="py-6 text-center text-slate-400">
            <Spinner />
          </div>
        ) : done?.data.length ? (
          <ul className="card divide-y divide-slate-100">
            {done.data.map((a) => (
              <ActivityItem key={a.id} activity={a} links={links} />
            ))}
          </ul>
        ) : (
          <p className="card px-4 py-6 text-center text-sm text-slate-500">Nothing logged yet.</p>
        )}
      </section>
    </div>
  );
}

const composerTypes: ActivityType[] = ['NOTE', 'CALL', 'MEETING', 'EMAIL', 'LINKEDIN', 'TASK'];

export function ActivityComposer({ links, onDone }: { links: Links; onDone?: () => void }) {
  const { user } = usePermissions();
  const [type, setType] = useState<ActivityType>('NOTE');
  const [mode, setMode] = useState<'log' | 'plan'>('log');
  const [subject, setSubject] = useState('');
  const [body, setBody] = useState('');
  const [dueAt, setDueAt] = useState(() => {
    const d = new Date(Date.now() + 24 * 60 * 60 * 1000);
    d.setHours(10, 0, 0, 0);
    return toLocalInputValue(d);
  });
  const [assigneeId, setAssigneeId] = useState<string | null>(user?.id ?? null);
  const [create, { isLoading }] = useCreateActivityMutation();

  const planning = type === 'TASK' || (type !== 'NOTE' && mode === 'plan');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const subj = subject.trim() || (type === 'NOTE' ? body.trim().split('\n')[0]!.slice(0, 120) : '');
    if (!subj) {
      toast.error(type === 'NOTE' ? 'Write a note first' : 'Add a subject');
      return;
    }
    try {
      await create({
        ...links,
        type,
        subject: subj,
        body: body.trim() || null,
        dueAt: planning ? new Date(dueAt).toISOString() : null,
        completed: !planning,
        assigneeId: planning ? assigneeId : null,
      }).unwrap();
      toast.success(planning ? 'Task added' : `${activityLabels[type]} logged`);
      setSubject('');
      setBody('');
      onDone?.();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  return (
    <form onSubmit={submit} className="card space-y-3 p-4">
      <div className="flex flex-wrap items-center gap-1">
        {composerTypes.map((t) => {
          const Icon = activityIcons[t];
          return (
            <button
              key={t}
              type="button"
              onClick={() => setType(t)}
              className={cn(
                'btn btn-sm',
                type === t ? 'bg-brand-50 text-brand-800 ring-1 ring-brand-200' : 'text-slate-600 hover:bg-slate-100',
              )}
            >
              <Icon className="h-3.5 w-3.5" /> {t === 'TASK' ? 'Task' : activityLabels[t]}
            </button>
          );
        })}
        {type !== 'NOTE' && type !== 'TASK' && (
          <select
            className="input ml-auto w-auto py-1 text-xs"
            value={mode}
            onChange={(e) => setMode(e.target.value as 'log' | 'plan')}
            aria-label="Logged or planned"
          >
            <option value="log">Already happened</option>
            <option value="plan">Schedule for later</option>
          </select>
        )}
      </div>
      {type !== 'NOTE' && (
        <input
          className="input"
          placeholder={
            type === 'TASK' ? 'What needs doing? e.g. Send proposal' : type === 'CALL' ? 'e.g. Discovery call' : type === 'MEETING' ? 'e.g. Product demo' : 'e.g. Sent pricing'
          }
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          maxLength={200}
        />
      )}
      <textarea
        className="input min-h-[72px]"
        placeholder={type === 'NOTE' ? 'Write a note…' : 'Notes (optional)'}
        value={body}
        onChange={(e) => setBody(e.target.value)}
      />
      {planning && (
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="text-xs text-slate-500">
            Due
            <input type="datetime-local" className="input mt-1" value={dueAt} onChange={(e) => setDueAt(e.target.value)} required />
          </label>
          <label className="text-xs text-slate-500">
            Assigned to
            <div className="mt-1">
              <OwnerSelect value={assigneeId} onChange={setAssigneeId} allowNone={false} />
            </div>
          </label>
        </div>
      )}
      <div className="flex justify-end">
        <button className="btn-primary btn-sm" disabled={isLoading}>
          {isLoading && <Spinner />} {planning ? 'Add task' : type === 'NOTE' ? 'Save note' : `Log ${activityLabels[type].toLowerCase()}`}
        </button>
      </div>
    </form>
  );
}

/** One row of a timeline or task list. `links` hides the record the panel is already showing. */
export function ActivityItem({ activity: a, links = {}, showLinks = false }: { activity: Activity; links?: Links; showLinks?: boolean }) {
  const { canEditActivity } = usePermissions();
  const [update, { isLoading: updating }] = useUpdateActivityMutation();
  const [remove] = useDeleteActivityMutation();
  const [expanded, setExpanded] = useState(false);
  const Icon = activityIcons[a.type];
  const editable = canEditActivity(a);
  const isOpen = !a.completedAt;
  /** Written by the server when a contact's email arrives (reply-reader.ts). */
  const isReply = !a.author && (a.subject === 'Replied by email' || a.subject === 'New email from them');
  const isCampaign = a.subject.startsWith('Campaign email ');
  const lines = isReply || isCampaign ? 8 : 3;
  const long = (a.body?.length ?? 0) > lines * 90 || (a.body?.split('\n').length ?? 0) > lines;
  const overdue = isOpen && a.dueAt && new Date(a.dueAt) < startOfToday();

  const toggle = async () => {
    try {
      await update({ id: a.id, completed: isOpen }).unwrap();
      if (isOpen) toast.success('Marked done');
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const del = async () => {
    if (!(await confirmDialog({ title: 'Delete this activity?', message: 'It will be removed from the history. This cannot be undone.' }))) return;
    try {
      await remove(a.id).unwrap();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const related = [
    !links.contactId && a.contact && { to: `/contacts/${a.contact.id}`, label: personName(a.contact) },
    !links.companyId && a.company && { to: `/companies/${a.company.id}`, label: a.company.name },
  ].filter(Boolean) as { to: string; label: string }[];

  return (
    <li className="group flex gap-3 px-4 py-3">
      {a.dueAt ? (
        <button
          type="button"
          onClick={toggle}
          disabled={!editable || updating}
          className={cn('mt-0.5 shrink-0', isOpen ? 'text-slate-300 hover:text-brand-600' : 'text-emerald-600')}
          aria-label={isOpen ? 'Mark done' : 'Mark not done'}
          title={isOpen ? 'Mark done' : 'Done — click to reopen'}
        >
          {isOpen ? <Circle className="h-5 w-5" /> : <CheckCircle2 className="h-5 w-5" />}
        </button>
      ) : (
        <span className={cn('mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded-full', isReply ? 'bg-emerald-100 text-emerald-700' : isCampaign ? 'bg-brand-100 text-brand-700' : 'bg-slate-100 text-slate-500')}>
          {isReply ? <Reply className="h-3 w-3" /> : <Icon className="h-3 w-3" />}
        </span>
      )}
      <div className="min-w-0 flex-1">
        <div className="flex flex-wrap items-baseline gap-x-2">
          <button
            type="button"
            className={cn('text-left text-sm font-medium text-slate-900', !isOpen && a.dueAt && 'text-slate-500 line-through')}
            onClick={() => setExpanded((x) => !x)}
          >
            {a.subject}
          </button>
          <span className="text-xs text-slate-400">{activityLabels[a.type]}</span>
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
          {isOpen && a.dueAt ? (
            <span className={cn('inline-flex items-center gap-1', overdue && 'font-medium text-red-600')}>
              <Calendar className="h-3 w-3" /> {overdue ? 'Overdue · ' : ''}
              {formatDue(a.dueAt)}
            </span>
          ) : (
            <span title={formatDate(a.completedAt ?? a.createdAt)}>{timeAgo(a.completedAt ?? a.createdAt)}</span>
          )}
          {(a.assignee ?? a.author) && (
            <span className="inline-flex items-center gap-1">
              <Avatar name={(a.assignee ?? a.author)!.name} className="h-4 w-4 text-[8px]" />
              {(a.assignee ?? a.author)!.name}
            </span>
          )}
          {(showLinks ? related : related.slice(0, 1)).map((r) => (
            <Link key={r.to} to={r.to} className="truncate text-brand-700 hover:underline">
              {r.label}
            </Link>
          ))}
        </div>
        {a.body && (
          <p className={cn('mt-1.5 whitespace-pre-wrap text-sm text-slate-600', !expanded && (lines === 8 ? 'line-clamp-[8]' : 'line-clamp-3'))}>{a.body}</p>
        )}
        {long && (
          <button type="button" className="mt-1 text-xs font-medium text-brand-700 hover:underline" onClick={() => setExpanded((x) => !x)}>
            {expanded ? 'Show less' : 'Show more'}
          </button>
        )}
        {expanded && editable && isOpen && (
          <ReassignRow activity={a} />
        )}
      </div>
      {editable && (
        <button
          type="button"
          onClick={del}
          className="btn-ghost h-7 self-start p-1 opacity-0 transition group-hover:opacity-100 focus:opacity-100"
          aria-label="Delete activity"
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      )}
    </li>
  );
}

function ReassignRow({ activity }: { activity: Activity }) {
  const [update] = useUpdateActivityMutation();
  const [due, setDue] = useState(activity.dueAt ? toLocalInputValue(new Date(activity.dueAt)) : '');
  const save = async (patch: { dueAt?: string | null; assigneeId?: string | null }) => {
    try {
      await update({ id: activity.id, ...patch }).unwrap();
      toast.success('Updated');
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };
  return (
    <div className="mt-2 flex flex-wrap items-center gap-2">
      <input
        type="datetime-local"
        className="input w-auto py-1 text-xs"
        value={due}
        onChange={(e) => setDue(e.target.value)}
        onBlur={() => due && save({ dueAt: new Date(due).toISOString() })}
        aria-label="Due date"
      />
      <div className="w-48">
        <OwnerSelect value={activity.assigneeId} onChange={(id) => save({ assigneeId: id })} allowNone={false} />
      </div>
    </div>
  );
}
