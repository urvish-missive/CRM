import { Gauge, Zap } from 'lucide-react';
import { cn, formatNumber } from '@/lib/utils';

const UNITS = { seconds: 1, minutes: 60, hours: 3600 } as const;
type Unit = keyof typeof UNITS;

function splitInterval(seconds: number): { value: number; unit: Unit } {
  if (seconds >= 3600 && seconds % 3600 === 0) return { value: seconds / 3600, unit: 'hours' };
  if (seconds >= 60 && seconds % 60 === 0) return { value: seconds / 60, unit: 'minutes' };
  return { value: seconds, unit: 'seconds' };
}

export function formatDuration(totalSeconds: number) {
  if (totalSeconds < 60) return `${Math.round(totalSeconds)} sec`;
  const d = Math.floor(totalSeconds / 86400);
  const h = Math.floor((totalSeconds % 86400) / 3600);
  const m = Math.round((totalSeconds % 3600) / 60);
  return [d && `${d}d`, h && `${h}h`, m && `${m}m`].filter(Boolean).join(' ') || '0m';
}

export function describeInterval(seconds: number) {
  const { value, unit } = splitInterval(seconds);
  return `1 email every ${value} ${value === 1 ? unit.slice(0, -1) : unit}`;
}

/**
 * Drip pacing for a campaign: send everything at once, or one email at a time
 * with a fixed gap (protects sender reputation and provider rate limits).
 */
export function PacingField({
  value,
  onChange,
  recipients,
  bare = false,
}: {
  value: number;
  onChange: (seconds: number) => void;
  recipients?: number;
  /** Render without the card frame, for use inside another card. */
  bare?: boolean;
}) {
  const paced = value > 0;
  const { value: amount, unit } = splitInterval(paced ? value : 60);

  const setAmount = (n: number, u: Unit) => onChange(Math.min(86_400, Math.max(1, Math.round(n * UNITS[u]))));

  return (
    <div className={bare ? '' : 'card p-5'}>
      <p className="label">Sending speed</p>
      <div className="grid gap-2 sm:grid-cols-2">
        <button
          type="button"
          onClick={() => onChange(0)}
          className={cn(
            'flex items-start gap-3 rounded-lg border p-3 text-left transition',
            !paced ? 'border-brand-600 bg-brand-50 ring-1 ring-brand-600' : 'border-slate-200 hover:border-slate-300',
          )}
        >
          <Zap className="mt-0.5 h-4 w-4 text-brand-700" />
          <span>
            <span className="block text-sm font-medium text-slate-900">All at once</span>
            <span className="block text-xs text-slate-500">Send to everyone as fast as the server allows.</span>
          </span>
        </button>
        <button
          type="button"
          onClick={() => !paced && onChange(60)}
          className={cn(
            'flex items-start gap-3 rounded-lg border p-3 text-left transition',
            paced ? 'border-brand-600 bg-brand-50 ring-1 ring-brand-600' : 'border-slate-200 hover:border-slate-300',
          )}
        >
          <Gauge className="mt-0.5 h-4 w-4 text-brand-700" />
          <span>
            <span className="block text-sm font-medium text-slate-900">One by one (drip)</span>
            <span className="block text-xs text-slate-500">
              Space emails out. Looks more natural to Gmail/Outlook and stays under provider limits.
            </span>
          </span>
        </button>
      </div>

      {paced && (
        <div className="mt-4 flex flex-wrap items-center gap-2 text-sm text-slate-700">
          <span>Send one email every</span>
          <input
            type="number"
            min={1}
            className="input w-24"
            value={amount}
            onChange={(e) => setAmount(Number(e.target.value) || 1, unit)}
          />
          <select className="input w-32" value={unit} onChange={(e) => setAmount(amount, e.target.value as Unit)}>
            <option value="seconds">seconds</option>
            <option value="minutes">minutes</option>
            <option value="hours">hours</option>
          </select>
          {[30, 60, 300, 900].map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => onChange(s)}
              className={cn(
                'rounded-full border px-2.5 py-1 text-xs',
                value === s ? 'border-brand-600 bg-brand-50 text-brand-800' : 'border-slate-200 text-slate-600 hover:border-slate-300',
              )}
            >
              {s < 60 ? `${s}s` : `${s / 60}m`}
            </button>
          ))}
        </div>
      )}

      {paced && recipients !== undefined && recipients > 0 && (
        <p className="mt-3 rounded-md bg-slate-50 px-3 py-2 text-xs text-slate-600">
          {formatNumber(recipients)} recipients × {describeInterval(value).replace('1 email ', '')} ≈{' '}
          <strong>{formatDuration((recipients - 1) * value)}</strong> to finish
          {recipients > 1 && ` (about ${formatNumber(Math.floor(86_400 / value))} emails per day)`}. You can pause at any time.
        </p>
      )}
    </div>
  );
}
