import { useEffect, useState } from 'react';
import { Search } from 'lucide-react';
import { toast } from 'sonner';
import { Badge, Field, Modal, Pagination, Spinner } from '@/components/ui';
import { OwnerFilter } from '@/components/pickers';
import { useDebounce } from '@/hooks/useDebounce';
import { usePermissions } from '@/hooks/usePermissions';
import { cn, getErrorMessage, lifecycleLabels, personName } from '@/lib/utils';
import type { LifecycleStage, LinkedInStatus } from '@/types';
import { useGetContactsQuery } from '@/features/contacts/contactsApi';
import { useAddCampaignContactsMutation, useGetCampaignsQuery } from './emailApi';
import { linkedinStatusLabels } from './outreach';

type Mode = 'pick' | 'filter';

/**
 * Add contacts to a campaign: the contacts ticked on the contacts list (contactIds), or, from inside a
 * campaign, people you tick one by one or everyone matching a filter.
 */
export function AddToCampaignModal({
  open,
  onClose,
  contactIds,
  campaignId: fixedCampaign,
}: {
  open: boolean;
  onClose: () => void;
  contactIds?: string[];
  campaignId?: string;
}) {
  const { canUseMailbox, isAdmin } = usePermissions();
  const { data: campaigns = [] } = useGetCampaignsQuery(undefined, { skip: Boolean(fixedCampaign) });
  const choosable = campaigns.filter((c) => c.status !== 'COMPLETED' && (!c.sender || canUseMailbox(c.sender.ownerId)));
  const [campaignId, setCampaignId] = useState(fixedCampaign ?? '');
  const [mode, setMode] = useState<Mode>('pick');
  const [lifecycle, setLifecycle] = useState<LifecycleStage | ''>('');
  const [ownerId, setOwnerId] = useState('');
  const [linkedin, setLinkedin] = useState<LinkedInStatus | ''>('');
  const [search, setSearch] = useState('');
  const [picked, setPicked] = useState<Map<string, string>>(new Map());
  const [add, { isLoading }] = useAddCampaignContactsMutation();
  const preselected = Boolean(contactIds?.length);
  const target = fixedCampaign ?? campaignId;

  const submit = async () => {
    try {
      const r = await add({
        id: target,
        ...(preselected
          ? { contactIds }
          : mode === 'pick'
            ? { contactIds: [...picked.keys()] }
            : {
                filter: {
                  lifecycle: lifecycle || undefined,
                  ownerId: ownerId || undefined,
                  search: search.trim() || undefined,
                  linkedinStatus: linkedin || undefined,
                },
              }),
      }).unwrap();
      const notes = [
        r.doNotContact && `${r.doNotContact} marked do not contact`,
        r.alreadyIn && `${r.alreadyIn} already in it`,
        r.notYours && `${r.notYours} not yours`,
      ].filter(Boolean);
      toast.success(`${r.added} contact(s) added${notes.length ? `, skipped ${notes.join(', ')}` : ''}.`);
      onClose();
    } catch (err) {
      toast.error(getErrorMessage(err));
    }
  };

  const canSubmit = Boolean(target) && !isLoading && (preselected || mode === 'filter' || picked.size > 0);

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title="Add contacts to campaign"
      description={preselected ? `${contactIds!.length} selected contact(s).` : 'Pick people one by one, or add everyone who matches a filter.'}
      footer={
        <>
          <button className="btn-secondary" onClick={onClose}>
            Cancel
          </button>
          <button className="btn-primary" disabled={!canSubmit} onClick={submit}>
            {isLoading && <Spinner />}{' '}
            {!preselected && mode === 'pick' ? `Add ${picked.size || ''} ${picked.size === 1 ? 'person' : 'people'}` : 'Add'}
          </button>
        </>
      }
    >
      <div className="space-y-4">
        {!fixedCampaign && (
          <Field label="Campaign" htmlFor="atc-campaign" hint={choosable.length ? undefined : 'Create a campaign on the Email page first.'}>
            <select id="atc-campaign" className="input" value={campaignId} onChange={(e) => setCampaignId(e.target.value)}>
              <option value="">Choose…</option>
              {choosable.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.status.toLowerCase()})
                </option>
              ))}
            </select>
          </Field>
        )}
        {!preselected && (
          <>
            <div className="inline-flex rounded-lg bg-slate-100 p-1 text-sm">
              {(
                [
                  ['pick', 'Pick people'],
                  ['filter', 'Everyone matching a filter'],
                ] as const
              ).map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setMode(key)}
                  className={cn('rounded-md px-3 py-1.5 font-medium', mode === key ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-500 hover:text-slate-800')}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Search" htmlFor="atc-search">
                <input
                  id="atc-search"
                  className="input"
                  placeholder="Name, email, company or list (e.g. Africa Tech)"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </Field>
              <Field label="LinkedIn status" htmlFor="atc-li">
                <select id="atc-li" className="input" value={linkedin} onChange={(e) => setLinkedin(e.target.value as LinkedInStatus | '')}>
                  <option value="">Any</option>
                  {Object.entries(linkedinStatusLabels).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Stage" htmlFor="atc-life">
                <select id="atc-life" className="input" value={lifecycle} onChange={(e) => setLifecycle(e.target.value as LifecycleStage | '')}>
                  <option value="">All stages</option>
                  {Object.entries(lifecycleLabels).map(([k, v]) => (
                    <option key={k} value={k}>
                      {v}
                    </option>
                  ))}
                </select>
              </Field>
              {isAdmin && (
                <Field label="Owner" htmlFor="atc-owner">
                  <OwnerFilter value={ownerId} onChange={setOwnerId} />
                </Field>
              )}
            </div>
            {mode === 'pick' ? (
              <PeoplePicker search={search} lifecycle={lifecycle} ownerId={ownerId} linkedin={linkedin} picked={picked} onChange={setPicked} />
            ) : (
              <p className="rounded-md bg-slate-50 p-3 text-sm text-slate-600">
                Everyone matching these filters is added (up to 5,000). People marked "do not contact" are skipped, and contacts without an email
                skip the email steps.
              </p>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

function PeoplePicker({
  search,
  lifecycle,
  ownerId,
  linkedin,
  picked,
  onChange,
}: {
  search: string;
  lifecycle: LifecycleStage | '';
  ownerId: string;
  linkedin: LinkedInStatus | '';
  picked: Map<string, string>;
  onChange: (m: Map<string, string>) => void;
}) {
  const [page, setPage] = useState(1);
  const debounced = useDebounce(search, 300);
  useEffect(() => setPage(1), [debounced, lifecycle, ownerId, linkedin]);
  const { data, isFetching } = useGetContactsQuery({ page, pageSize: 10, search: debounced, lifecycle, ownerId, linkedin });
  const rows = data?.data ?? [];
  const selectable = rows.filter((c) => !c.doNotContact);
  const allOnPage = selectable.length > 0 && selectable.every((c) => picked.has(c.id));

  const toggle = (id: string, label: string) => {
    const next = new Map(picked);
    if (next.has(id)) next.delete(id);
    else next.set(id, label);
    onChange(next);
  };
  const togglePage = () => {
    const next = new Map(picked);
    for (const c of selectable) {
      if (allOnPage) next.delete(c.id);
      else next.set(c.id, personName(c));
    }
    onChange(next);
  };

  return (
    <div className="space-y-2">
      <div className="overflow-hidden rounded-lg ring-1 ring-slate-200">
        <div className="flex items-center gap-3 border-b border-slate-100 bg-slate-50 px-3 py-2 text-xs font-medium text-slate-500">
          <input type="checkbox" checked={allOnPage} onChange={togglePage} aria-label="Select everyone on this page" disabled={!selectable.length} />
          <span className="flex-1">Person</span>
          {isFetching && <Spinner />}
          <span>{picked.size} picked</span>
        </div>
        {!rows.length ? (
          <p className="flex items-center justify-center gap-2 p-6 text-sm text-slate-500">
            <Search className="h-4 w-4" /> {isFetching ? 'Searching…' : 'Nobody matches.'}
          </p>
        ) : (
          <ul className="max-h-80 divide-y divide-slate-100 overflow-y-auto">
            {rows.map((c) => (
              <li key={c.id}>
                <label className={cn('flex items-center gap-3 px-3 py-2 text-sm', c.doNotContact ? 'opacity-50' : 'cursor-pointer hover:bg-slate-50')}>
                  <input type="checkbox" checked={picked.has(c.id)} disabled={c.doNotContact} onChange={() => toggle(c.id, personName(c))} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-slate-900">
                      {personName(c)}
                      {c.company && <span className="font-normal text-slate-500"> · {c.company.name}</span>}
                    </span>
                    <span className="block truncate text-xs text-slate-500">
                      {c.email ?? 'No email (cannot be emailed)'}
                      {c.source && ` · ${c.source}`}
                    </span>
                  </span>
                  {c.doNotContact && <Badge tone="red">Do not contact</Badge>}
                </label>
              </li>
            ))}
          </ul>
        )}
      </div>
      {data && data.meta.totalPages > 1 && <Pagination meta={data.meta} onPage={setPage} />}
      {picked.size > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {[...picked.entries()].slice(0, 12).map(([id, label]) => (
            <button
              key={id}
              type="button"
              className="rounded-full bg-brand-50 px-2 py-0.5 text-brand-800 hover:bg-brand-100"
              onClick={() => toggle(id, label)}
            >
              {label} ×
            </button>
          ))}
          {picked.size > 12 && <span className="text-slate-500">and {picked.size - 12} more</span>}
          <button type="button" className="ml-auto text-slate-500 hover:underline" onClick={() => onChange(new Map())}>
            Clear
          </button>
        </div>
      )}
    </div>
  );
}
