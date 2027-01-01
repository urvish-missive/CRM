import { useRef, type ChangeEvent } from 'react';
import { Link } from 'react-router-dom';
import { Mail, Reply } from 'lucide-react';
import { toast } from 'sonner';
import { Badge, type Tone } from '@/components/ui';
import { usePermissions } from '@/hooks/usePermissions';
import { cn } from '@/lib/utils';
import { useGetCampaignsQuery } from './emailApi';
import type { CampaignStatus, ContactCampaign, EnrollmentStatus, LinkedInStatus } from '@/types';

export const MERGE_FIELDS = [
  { key: 'firstName', label: 'First name' },
  { key: 'lastName', label: 'Last name' },
  { key: 'company', label: 'Company' },
  { key: 'jobTitle', label: 'Job title' },
  { key: 'senderName', label: 'Your name' },
] as const;

export const CONNECT_NOTE_LIMIT = 300;

/** A textarea with "insert field" chips that put {{firstName}} etc. at the cursor. */
export function MessageEditor({
  value,
  onChange,
  rows = 7,
  id,
  placeholder,
  limit,
  disabled,
}: {
  value: string;
  onChange: (v: string) => void;
  rows?: number;
  id?: string;
  placeholder?: string;
  limit?: number;
  disabled?: boolean;
}) {
  const ref = useRef<HTMLTextAreaElement>(null);
  const insert = (key: string) => {
    const el = ref.current;
    const token = key === 'firstName' ? '{{firstName|there}}' : `{{${key}}}`;
    if (!el) return onChange(value + token);
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? value.length;
    onChange(value.slice(0, start) + token + value.slice(end));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };
  return (
    <div>
      <textarea
        ref={ref}
        id={id}
        className="input font-[inherit]"
        rows={rows}
        value={value}
        placeholder={placeholder}
        disabled={disabled}
        onChange={(e: ChangeEvent<HTMLTextAreaElement>) => onChange(e.target.value)}
      />
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        <span className="text-xs text-slate-500">Insert:</span>
        {MERGE_FIELDS.map((f) => (
          <button
            key={f.key}
            type="button"
            disabled={disabled}
            className="rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-700 hover:bg-slate-200 disabled:opacity-50"
            onClick={() => insert(f.key)}
          >
            {f.label}
          </button>
        ))}
        {limit && (
          <span className={cn('ml-auto text-xs', value.length > limit ? 'font-medium text-red-600' : 'text-slate-400')}>
            {value.length}/{limit}
          </span>
        )}
      </div>
    </div>
  );
}

/** Copy the message, then open the LinkedIn profile in a new tab so the rep can paste and send. */
export async function copyAndOpen(message: string, url: string | null | undefined) {
  try {
    await navigator.clipboard.writeText(message);
    toast.success(url ? 'Message copied. Paste it on LinkedIn, send, then come back and mark it sent.' : 'Copied');
  } catch {
    toast.error('Could not copy automatically. Select the text and copy it by hand.');
  }
  if (url) window.open(url, '_blank', 'noopener,noreferrer');
}

const campaignTones: Record<CampaignStatus, [Tone, string]> = {
  DRAFT: ['gray', 'Draft'],
  ACTIVE: ['green', 'Running'],
  PAUSED: ['amber', 'Paused'],
  COMPLETED: ['blue', 'Finished'],
};
export const CampaignStatusBadge = ({ status }: { status: CampaignStatus }) => (
  <Badge tone={campaignTones[status][0]}>{campaignTones[status][1]}</Badge>
);

const enrollmentTones: Record<EnrollmentStatus, [Tone, string]> = {
  ACTIVE: ['amber', 'No reply yet'],
  COMPLETED: ['blue', 'No reply, all emails sent'],
  REPLIED: ['green', 'Replied'],
  STOPPED: ['gray', 'Stopped'],
  UNSUBSCRIBED: ['red', 'Unsubscribed'],
  FAILED: ['red', 'Failed'],
};
export const EnrollmentBadge = ({ status, emailed = true }: { status: EnrollmentStatus; emailed?: boolean }) =>
  status === 'ACTIVE' && !emailed ? (
    <Badge>Not emailed yet</Badge>
  ) : (
    <Badge tone={enrollmentTones[status][0]}>{enrollmentTones[status][1]}</Badge>
  );

/** "First email", "Follow-up 1", "Follow-up 2"... */
export const emailName = (i: number) => (i === 0 ? 'First email' : `Follow-up ${i}`);

/** The campaigns a contact is in, as tags: green once they replied, grey until the first email went out. */
export function CampaignTags({ campaigns = [], max = 2 }: { campaigns?: ContactCampaign[]; max?: number }) {
  const { canEdit } = usePermissions();
  return (
    <>
      {campaigns.slice(0, max).map((c) => {
        const [tone, label] = c.status === 'ACTIVE' && !c.emailed ? (['gray', 'Not emailed yet'] as const) : enrollmentTones[c.status];
        const tag = (
          <Badge tone={tone} className="max-w-[11rem]">
            {c.status === 'REPLIED' ? <Reply className="h-3 w-3 shrink-0" /> : <Mail className="h-3 w-3 shrink-0" />}
            <span className="truncate">{c.name}</span>
          </Badge>
        );
        const title = `${c.name}: ${label}`;
        return canEdit(c.ownerId) ? (
          <Link key={c.id} to={`/email?c=${c.id}`} title={title}>
            {tag}
          </Link>
        ) : (
          <span key={c.id} title={title}>
            {tag}
          </span>
        );
      })}
      {campaigns.length > max && (
        <span className="text-xs text-slate-500" title={campaigns.slice(max).map((c) => c.name).join(', ')}>
          +{campaigns.length - max}
        </span>
      )}
    </>
  );
}

/** Filter contacts by campaign. */
export function CampaignFilter({ id, value, onChange, className }: { id?: string; value: string; onChange: (v: string) => void; className?: string }) {
  const { data: campaigns = [] } = useGetCampaignsQuery();
  return (
    <select id={id} className={cn('input', className)} value={value} onChange={(e) => onChange(e.target.value)} aria-label="Campaign">
      <option value="">All campaigns</option>
      <option value="none">Not in a campaign yet</option>
      <option value="noreply">Emailed, no reply</option>
      <option value="replied">Replied</option>
      {campaigns.length > 0 && (
        <optgroup label="In campaign">
          {campaigns.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </optgroup>
      )}
    </select>
  );
}

export const pct = (part: number, whole: number) => (whole ? `${Math.round((part / whole) * 100)}%` : '—');

export const linkedinStatusLabels: Record<LinkedInStatus, string> = {
  NONE: 'Not contacted',
  REQUESTED: 'Request sent',
  CONNECTED: 'Connected',
};

/** LinkedIn status of a contact (nothing shown for "not contacted"). */
export function LinkedInStatusBadge({ status }: { status: LinkedInStatus }) {
  if (status === 'NONE') return null;
  return <Badge tone={status === 'CONNECTED' ? 'green' : 'blue'}>{linkedinStatusLabels[status]}</Badge>;
}
