import { useState } from 'react';
import { Clock } from 'lucide-react';
import { Field } from '@/components/ui';
import { cn } from '@/lib/utils';

export interface ScheduleValue {
  sendDays: string;
  sendFrom: number;
  sendTo: number;
  timezone: string;
  startAt: string | null;
}

const DAYS = [
  [1, 'Mon'],
  [2, 'Tue'],
  [3, 'Wed'],
  [4, 'Thu'],
  [5, 'Fri'],
  [6, 'Sat'],
  [7, 'Sun'],
] as const;

const toTime = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
const fromTime = (v: string) => {
  const [h, m] = v.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
};

/** A date as the value of a datetime-local input, in the browser's time. */
const toLocalInput = (iso: string | null) => {
  if (!iso) return '';
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
};

function timeZones(current: string) {
  const all = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf?.('timeZone') ?? [];
  return [...new Set([current, 'UTC', ...all])];
}

export function scheduleSummary(s: Pick<ScheduleValue, 'sendDays' | 'sendFrom' | 'sendTo' | 'timezone' | 'startAt'>) {
  const set = new Set(s.sendDays.split(',').map(Number));
  const days =
    set.size === 7 ? 'any day' : s.sendDays === '1,2,3,4,5' ? 'Monday to Friday' : DAYS.filter(([n]) => set.has(n)).map(([, l]) => l).join(', ');
  const start = s.startAt && new Date(s.startAt) > new Date() ? `not before ${new Date(s.startAt).toLocaleString()}, ` : '';
  return `${start}${days} between ${toTime(s.sendFrom)} and ${s.sendTo >= 1440 ? '24:00' : toTime(s.sendTo)} (${s.timezone})`;
}

/** Campaign start date and the days and hours emails may go out. */
export function ScheduleFields({ value, onChange, disabled }: { value: ScheduleValue; onChange: (v: ScheduleValue) => void; disabled?: boolean }) {
  const set = new Set(value.sendDays.split(',').map(Number));
  const toggle = (n: number) => {
    const next = new Set(set);
    if (next.has(n)) next.delete(n);
    else next.add(n);
    if (!next.size) return;
    onChange({ ...value, sendDays: [...next].sort().join(',') });
  };
  const badWindow = value.sendTo <= value.sendFrom;
  return (
    <div className="space-y-4 rounded-lg p-4 ring-1 ring-slate-200">
      <div className="grid gap-4 md:grid-cols-2">
        <Field label="Start" htmlFor="sc-start" hint="Nobody gets the first email before this. Leave empty to start when you press Start.">
          <div className="flex gap-2">
            <input
              id="sc-start"
              type="datetime-local"
              className="input"
              disabled={disabled}
              value={toLocalInput(value.startAt)}
              onChange={(e) => onChange({ ...value, startAt: e.target.value ? new Date(e.target.value).toISOString() : null })}
            />
            {value.startAt && !disabled && (
              <button type="button" className="btn-ghost btn-sm" onClick={() => onChange({ ...value, startAt: null })}>
                Clear
              </button>
            )}
          </div>
        </Field>
        <Field label="Time zone" htmlFor="sc-tz" hint="Sending hours are in this time zone, usually your prospects'.">
          <select id="sc-tz" className="input" disabled={disabled} value={value.timezone} onChange={(e) => onChange({ ...value, timezone: e.target.value })}>
            {timeZones(value.timezone).map((tz) => (
              <option key={tz} value={tz}>
                {tz.replace(/_/g, ' ')}
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="grid gap-4 md:grid-cols-2">
        <div>
          <span className="mb-1.5 block text-sm font-medium text-slate-700">Send on</span>
          <div className="flex flex-wrap gap-1.5">
            {DAYS.map(([n, label]) => (
              <button
                key={n}
                type="button"
                disabled={disabled}
                aria-pressed={set.has(n)}
                onClick={() => toggle(n)}
                className={cn(
                  'rounded-md px-3 py-1.5 text-sm font-medium ring-1',
                  set.has(n) ? 'bg-brand-600 text-white ring-brand-600' : 'bg-white text-slate-600 ring-slate-200 hover:bg-slate-50',
                )}
              >
                {label}
              </button>
            ))}
          </div>
        </div>
        <div>
          <span className="mb-1.5 block text-sm font-medium text-slate-700">Between</span>
          <div className="flex items-center gap-2">
            <input
              type="time"
              aria-label="From"
              className="input w-32"
              disabled={disabled}
              value={toTime(value.sendFrom)}
              onChange={(e) => onChange({ ...value, sendFrom: fromTime(e.target.value) })}
            />
            <span className="text-sm text-slate-500">and</span>
            <input
              type="time"
              aria-label="To"
              className="input w-32"
              disabled={disabled}
              value={value.sendTo >= 1440 ? '23:59' : toTime(value.sendTo)}
              onChange={(e) => onChange({ ...value, sendTo: fromTime(e.target.value) })}
            />
          </div>
          {badWindow && <p className="mt-1 text-xs text-red-600">The end time must be after the start time.</p>}
        </div>
      </div>
      <p className="text-xs text-slate-500">
        An email that falls due outside these hours waits for the next allowed time.
      </p>
    </div>
  );
}

/** Sending hours as one line, with the fields behind "Change". */
export function ScheduleSection(props: { value: ScheduleValue; onChange: (v: ScheduleValue) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="card p-5">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
        <Clock className="h-4 w-4 text-slate-500" />
        <span className="text-slate-700">
          Emails go out {scheduleSummary(props.value)}.
        </span>
        {!props.disabled && (
          <button type="button" className="btn-ghost btn-sm" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
            {open ? 'Close' : 'Change'}
          </button>
        )}
      </div>
      {open && (
        <div className="mt-4">
          <ScheduleFields {...props} />
        </div>
      )}
    </section>
  );
}
