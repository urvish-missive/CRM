import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Check, Copy, UserCheck, ExternalLink, Linkedin, MessageSquareReply, Plus, RotateCcw, Search, Sparkles, Trash2, Undo2, X } from 'lucide-react';
import { toast } from 'sonner';
import { Avatar, Badge, EmptyState, PageHeader, PageLoader, Pagination, Spinner } from '@/components/ui';
import { useDebounce } from '@/hooks/useDebounce';
import { useGetTeamQuery } from '@/features/team/teamApi';
import { usePermissions } from '@/hooks/usePermissions';
import { cn, formatDate, getErrorMessage, personName, timeAgo } from '@/lib/utils';
import type { LinkedInItem, LinkedInKind } from '@/types';
import { CONNECT_NOTE_LIMIT, LinkedInStatusBadge, copyAndOpen } from '@/features/email/outreach';
import {
  useDeleteLinkedInItemMutation,
  useGetLinkedInQueueQuery,
  useGetLinkedInSummaryQuery,
  useRegenerateLinkedInItemMutation,
  useUpdateLinkedInItemMutation,
} from './linkedinApi';
import { useMarkRepliedMutation } from '@/features/leads/leadsApi';
import { LinkedInConnect } from './LinkedInConnect';
import { QueueLinkedInModal } from './QueueLinkedInModal';
import { confirmDialog } from '@/components/ui/ConfirmDialog';

type Tab = 'open' | 'SENT' | 'SKIPPED';
const tabs: { id: Tab; label: string }[] = [
  { id: 'open', label: 'To send' },
  { id: 'SENT', label: 'Sent' },
  { id: 'SKIPPED', label: 'Skipped' },
];

export default function LinkedInPage() {
  const { editAll } = usePermissions();
  const { data: team = [] } = useGetTeamQuery();
  const [view, setView] = useState<'queue' | 'connect'>('queue');
  const [tab, setTab] = useState<Tab>('open');
  const [assigneeId, setAssigneeId] = useState('me');
  const [kind, setKind] = useState<LinkedInKind | ''>('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const [adding, setAdding] = useState(false);
  const debounced = useDebounce(search, 300);
  const [drafting, setDrafting] = useState(false);
  const { data, isLoading, isFetching } = useGetLinkedInQueueQuery(
    { status: tab, assigneeId, kind, search: debounced, page },
    // While AI drafts are being written, refresh so they appear as they finish.
    { pollingInterval: drafting ? 4000 : 0 },
  );
  const { data: summary } = useGetLinkedInSummaryQuery(undefined, { pollingInterval: drafting ? 4000 : 0 });

  useEffect(() => setDrafting(Boolean(data?.data.some((i) => i.status === 'DRAFTING'))), [data]);
  useEffect(() => setPage(1), [tab, assigneeId, kind, debounced]);

  return (
    <div>
      <PageHeader
        title="LinkedIn outreach"
        description="Messages ready for you to send. LinkedIn doesn't allow apps to send for you, so each one is one click: copy, open the profile, paste, send, mark sent."
        actions={
          <button className="btn-primary" onClick={() => setAdding(true)}>
            <Plus className="h-4 w-4" /> Add people
          </button>
        }
      />

      <div className="mb-5 inline-flex rounded-lg bg-slate-100 p-0.5 text-sm">
        {(
          [
            ['queue', 'Messages'],
            ['connect', 'Connect and sync'],
          ] as const
        ).map(([k, label]) => (
          <button key={k} onClick={() => setView(k)} aria-pressed={view === k} className={cn('rounded-md px-3 py-1.5', view === k ? 'bg-white font-medium shadow-sm' : 'text-slate-600')}>
            {label}
          </button>
        ))}
      </div>

      {view === 'connect' && <LinkedInConnect />}

      {view === 'queue' && summary && (summary.ready > 0 || summary.sentToday > 0 || summary.drafting > 0) && (
        <p className="mb-4 text-sm text-slate-600">
          <span className="font-semibold text-slate-900">{summary.ready}</span> ready for you ·{' '}
          <span className="font-semibold text-slate-900">{summary.sentToday}</span> sent today
          {summary.drafting > 0 && (
            <span className="ml-2 inline-flex items-center gap-1 text-brand-700">
              <Spinner className="h-3.5 w-3.5" /> AI is writing {summary.drafting}
            </span>
          )}
          <span className="ml-2 text-slate-400">LinkedIn limits connection requests to roughly 100 a week, so pace yourself.</span>
        </p>
      )}

      <div className={cn('card overflow-hidden', view !== 'queue' && 'hidden')}>
        <div className="flex flex-wrap items-center gap-2 border-b border-slate-100 p-3">
          <div className="flex rounded-lg bg-slate-100 p-0.5">
            {tabs.map((t) => (
              <button
                key={t.id}
                onClick={() => setTab(t.id)}
                className={cn('rounded-md px-3 py-1.5 text-sm font-medium', tab === t.id ? 'bg-white shadow-sm' : 'text-slate-600')}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className="relative min-w-[180px] flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input className="input pl-9" placeholder="Search name, title, company…" value={search} onChange={(e) => setSearch(e.target.value)} />
          </div>
          <select className="input w-auto" value={kind} onChange={(e) => setKind(e.target.value as LinkedInKind | '')} aria-label="Type">
            <option value="">Notes and messages</option>
            <option value="CONNECT">Connection notes</option>
            <option value="MESSAGE">Messages</option>
          </select>
          <select className="input w-auto" value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)} aria-label="Whose queue">
            <option value="me">My queue</option>
            {editAll && <option value="all">Everyone</option>}
            {editAll &&
              team
                .filter((m) => m.active)
                .map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
          </select>
          {isFetching && <Spinner className="text-slate-400" />}
        </div>

        {isLoading ? (
          <PageLoader />
        ) : !data?.data.length ? (
          <EmptyState
            icon={Linkedin}
            title={tab === 'open' ? 'Nothing to send' : tab === 'SENT' ? 'Nothing sent yet' : 'Nothing skipped'}
            description={
              tab === 'open'
                ? 'Add people from here or from the Contacts list (tick contacts, then "Add to LinkedIn queue"). Campaign LinkedIn steps land here too.'
                : undefined
            }
            action={
              tab === 'open' && (
                <button className="btn-primary" onClick={() => setAdding(true)}>
                  <Plus className="h-4 w-4" /> Add people
                </button>
              )
            }
          />
        ) : (
          <>
            <ul className="divide-y divide-slate-100">
              {data.data.map((item) => (
                <QueueItem key={item.id} item={item} />
              ))}
            </ul>
            <Pagination meta={data.meta} onPage={setPage} />
          </>
        )}
      </div>

      <QueueLinkedInModal open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}

function QueueItem({ item }: { item: LinkedInItem }) {
  const [text, setText] = useState(item.message);
  const [rewriting, setRewriting] = useState(false);
  const [hint, setHint] = useState('');
  const [update, { isLoading: saving }] = useUpdateLinkedInItemMutation();
  const [regenerate, { isLoading: regenerating }] = useRegenerateLinkedInItemMutation();
  const [remove] = useDeleteLinkedInItemMutation();
  const [markReplied, { isLoading: marking }] = useMarkRepliedMutation();
  useEffect(() => setText(item.message), [item.message]);

  const name = personName(item.contact);
  const open = item.status === 'READY' || item.status === 'DRAFTING';
  const over = item.kind === 'CONNECT' && text.length > CONNECT_NOTE_LIMIT;

  const run = async (p: Promise<unknown>, ok?: string) => {
    try {
      await p;
      if (ok) toast.success(ok);
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };
  const saveText = () => {
    if (text.trim() && text !== item.message) void run(update({ id: item.id, message: text.trim() }).unwrap());
  };
  const rewrite = () =>
    void run(
      regenerate({ id: item.id, instructions: hint.trim() || undefined })
        .unwrap()
        .then(() => {
          setRewriting(false);
          setHint('');
        }),
    );

  return (
    <li className="p-4">
      <div className="flex flex-wrap items-start gap-3">
        <Avatar name={name} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <Link to={`/contacts/${item.contact.id}`} className="font-medium text-slate-900 hover:underline">
              {name}
            </Link>
            <Badge tone={item.kind === 'CONNECT' ? 'blue' : 'violet'}>{item.kind === 'CONNECT' ? 'Connection note' : 'Message'}</Badge>
            {item.campaign && <Badge tone="gray">{item.campaign.name}</Badge>}
            <LinkedInStatusBadge status={item.contact.linkedinStatus} />
            {item.contact.doNotContact && <Badge tone="red">Do not contact</Badge>}
          </div>
          <p className="truncate text-sm text-slate-500">
            {[item.contact.jobTitle, item.contact.company?.name].filter(Boolean).join(' at ') || '—'}
          </p>
        </div>
        <div className="text-right text-xs text-slate-400">
          {item.status === 'SENT' && item.sentAt ? `Sent ${formatDate(item.sentAt)}` : `Added ${timeAgo(item.createdAt)}`}
          {item.assignee && <div>for {item.assignee.name}</div>}
        </div>
      </div>

      <div className="mt-3 sm:pl-11">
        {item.status === 'DRAFTING' ? (
          <div className="flex items-center gap-2 rounded-lg bg-brand-50 p-3 text-sm text-brand-800">
            <Spinner /> AI is writing this message…
          </div>
        ) : (
          <>
            <textarea
              className={cn('input', over && 'ring-2 ring-red-300')}
              rows={Math.min(8, Math.max(3, Math.ceil(text.length / 90)))}
              value={text}
              readOnly={!open}
              onChange={(e) => setText(e.target.value)}
              onBlur={saveText}
            />
            <div className="mt-1 flex flex-wrap items-center gap-2 text-xs">
              {item.error && <span className="text-amber-700">{item.error}</span>}
              {item.kind === 'CONNECT' && (
                <span className={cn('ml-auto', over ? 'font-medium text-red-600' : 'text-slate-400')}>
                  {text.length}/{CONNECT_NOTE_LIMIT}
                </span>
              )}
            </div>
          </>
        )}

        {rewriting && (
          <div className="mt-2 flex flex-wrap gap-2">
            <input
              className="input min-w-[220px] flex-1"
              placeholder="Optional: how to change it, e.g. shorter, mention their new role"
              value={hint}
              onChange={(e) => setHint(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && rewrite()}
              autoFocus
            />
            <button className="btn-primary btn-sm" onClick={rewrite} disabled={regenerating}>
              {regenerating ? <Spinner /> : <Sparkles className="h-4 w-4" />} Rewrite
            </button>
            <button className="btn-ghost btn-sm" onClick={() => setRewriting(false)} aria-label="Cancel rewrite">
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        <div className="mt-3 flex flex-wrap items-center gap-2">
          {open && item.status === 'READY' && (
            <>
              <button
                className="btn-primary btn-sm"
                disabled={!item.contact.linkedinUrl}
                onClick={() => void copyAndOpen(text, item.contact.linkedinUrl)}
                title={item.contact.linkedinUrl ?? 'No LinkedIn link on this contact'}
              >
                <Copy className="h-4 w-4" /> Copy & open profile
              </button>
              <button className="btn-secondary btn-sm" disabled={saving || over} onClick={() => void run(update({ id: item.id, message: text.trim(), status: 'SENT' }).unwrap(), 'Marked as sent and logged on the contact')}>
                <Check className="h-4 w-4" /> Mark sent
              </button>
              <button className="btn-ghost btn-sm" onClick={() => setRewriting(true)}>
                <Sparkles className="h-4 w-4" /> Rewrite with AI
              </button>
              <button className="btn-ghost btn-sm" onClick={() => void run(update({ id: item.id, status: 'SKIPPED' }).unwrap())}>
                Skip
              </button>
            </>
          )}
          {item.status === 'SENT' && item.kind === 'CONNECT' && item.contact.linkedinStatus !== 'CONNECTED' && (
            <button
              className="btn-secondary btn-sm"
              onClick={() => void run(update({ id: item.id, connected: true }).unwrap(), 'Marked as connected. Queue a follow-up message for them.')}
            >
              <UserCheck className="h-4 w-4" /> They accepted
            </button>
          )}
          {item.status === 'SENT' && (
            <button
              className="btn-secondary btn-sm"
              disabled={marking}
              onClick={() => void run(markReplied({ id: item.contact.id, channel: 'LINKEDIN' }).unwrap(), 'Reply noted. Campaigns writing to them have stopped.')}
            >
              <MessageSquareReply className="h-4 w-4" /> They replied
            </button>
          )}
          {!open && (
            <button className="btn-ghost btn-sm" onClick={() => void run(update({ id: item.id, status: 'READY' }).unwrap())}>
              {item.status === 'SENT' ? <Undo2 className="h-4 w-4" /> : <RotateCcw className="h-4 w-4" />}
              {item.status === 'SENT' ? 'Not sent after all' : 'Back to queue'}
            </button>
          )}
          {item.contact.linkedinUrl && (
            <a className="btn-ghost btn-sm" href={item.contact.linkedinUrl} target="_blank" rel="noopener noreferrer">
              <ExternalLink className="h-4 w-4" /> Profile
            </a>
          )}
          <button
            className="btn-ghost btn-sm ml-auto"
            aria-label="Delete"
            onClick={async () => {
              if (await confirmDialog({ title: 'Remove this message from the queue?', message: 'The contact stays in your CRM.', confirmLabel: 'Remove' }))
                void run(remove(item.id).unwrap());
            }}
          >
            <Trash2 className="h-4 w-4" />
          </button>
        </div>
      </div>
    </li>
  );
}
