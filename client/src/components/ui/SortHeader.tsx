import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import { cn } from '@/lib/utils';

export type SortDir = 'asc' | 'desc';

/** A column heading that sorts the table: click to sort, click again to turn the order around. */
export function SortHeader<K extends string>({
  label,
  column,
  sort,
  onSort,
  first = 'asc',
}: {
  label: string;
  column: K;
  sort: { by: K; dir: SortDir };
  onSort: (sort: { by: K; dir: SortDir }) => void;
  /** Order of the first click, e.g. newest first for dates. */
  first?: SortDir;
}) {
  const active = sort.by === column;
  const Icon = !active ? ArrowUpDown : sort.dir === 'asc' ? ArrowUp : ArrowDown;
  return (
    <th aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
      <button
        type="button"
        onClick={() => onSort({ by: column, dir: active ? (sort.dir === 'asc' ? 'desc' : 'asc') : first })}
        title={`Sort by ${label.toLowerCase()}`}
        className={cn('-mx-1 inline-flex items-center gap-1 whitespace-nowrap rounded px-1 uppercase tracking-wide hover:text-slate-800', active && 'text-brand-700')}
      >
        {label}
        <Icon className={cn('h-3.5 w-3.5', !active && 'text-slate-400')} aria-hidden />
      </button>
    </th>
  );
}
