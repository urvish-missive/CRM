import { Flame, Snowflake, Sun } from 'lucide-react';
import { Badge, type Tone } from '@/components/ui';
import type { LeadScore } from '@/types';

const levels: Record<LeadScore['level'], { label: string; tone: Tone; icon: typeof Flame }> = {
  hot: { label: 'Hot', tone: 'red', icon: Flame },
  warm: { label: 'Warm', tone: 'amber', icon: Sun },
  cold: { label: 'Cold', tone: 'gray', icon: Snowflake },
};
const signed = (n: number) => (n > 0 ? `+${n}` : String(n));

export function ScoreBadge({ score }: { score: LeadScore }) {
  const { label, tone, icon: Icon } = levels[score.level];
  const why = score.reasons.map((r) => `${signed(r.points)} ${r.label}`).join('\n');
  return (
    // relative: keeps the hidden label inside scrolling lists, otherwise it stretches the whole page
    <span className="relative shrink-0" title={`${label} lead, score ${score.value} of 100${why ? `\n${why}` : ''}`}>
      <Badge tone={tone} className="tabular-nums">
        <Icon className="h-3 w-3" aria-hidden /> {score.value}
        <span className="sr-only">{label} lead</span>
      </Badge>
    </span>
  );
}

/** The score with everything it is made of, for the contact page. */
export function ScoreCard({ score }: { score: LeadScore }) {
  return (
    <aside className="card p-5 text-sm">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-slate-900">Lead score</h2>
        <ScoreBadge score={score} />
      </div>
      <p className="mt-1 text-xs text-slate-500">{levels[score.level].label} lead. Hot is 60 or more, warm is 30 or more.</p>
      {score.reasons.length > 0 && (
        <ul className="mt-3 space-y-1.5">
          {score.reasons.map((r) => (
            <li key={r.label} className="flex justify-between gap-3 text-slate-600">
              {r.label} <span className="font-medium tabular-nums text-slate-900">{signed(r.points)}</span>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
