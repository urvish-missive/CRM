import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronDown, X } from 'lucide-react';
import { useDebounce } from '@/hooks/useDebounce';
import { cn, personName, roleLabels } from '@/lib/utils';
import { useGetTeamQuery } from '@/features/team/teamApi';
import { useGetCompanyOptionsQuery } from '@/features/companies/companiesApi';
import { useGetContactOptionsQuery } from '@/features/contacts/contactsApi';
import { useGetStagesQuery } from '@/features/settings/settingsApi';
import { usePermissions } from '@/hooks/usePermissions';

interface SearchSelectProps {
  value: string | null;
  /** Label of the current value, so it shows before the options load. */
  valueLabel?: string | null;
  onChange: (id: string | null, label: string | null) => void;
  options: { id: string; label: string; hint?: string }[];
  onSearch: (text: string) => void;
  placeholder?: string;
  loading?: boolean;
  id?: string;
  disabled?: boolean;
}

/** A text box that searches as you type and picks one record. */
export function SearchSelect({
  value,
  valueLabel,
  onChange,
  options,
  onSearch,
  placeholder = 'Search…',
  loading,
  id,
  disabled,
}: SearchSelectProps) {
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  const [active, setActive] = useState(0);
  const ref = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const [place, setPlace] = useState<React.CSSProperties | null>(null);

  // The list floats above the page (not inside the field) so windows and scrolling panels can't cut it off.
  // It opens downwards, or upwards when there is more room above.
  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const box = ref.current?.getBoundingClientRect();
      if (!box) return;
      const below = window.innerHeight - box.bottom - 12;
      const above = box.top - 12;
      const up = below < 200 && above > below;
      setPlace({
        left: box.left,
        width: box.width,
        maxHeight: Math.min(256, up ? above : below),
        ...(up ? { bottom: window.innerHeight - box.top + 4 } : { top: box.bottom + 4 }),
      });
    };
    update();
    window.addEventListener('scroll', update, true);
    window.addEventListener('resize', update);
    return () => {
      window.removeEventListener('scroll', update, true);
      window.removeEventListener('resize', update);
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node;
      if (!ref.current?.contains(t) && !list.current?.contains(t)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  const choose = (opt: { id: string; label: string } | null) => {
    onChange(opt?.id ?? null, opt?.label ?? null);
    setOpen(false);
    setText('');
    onSearch('');
  };

  return (
    <div ref={ref} className="relative">
      <div className="relative">
        <input
          id={id}
          disabled={disabled}
          className="input pr-14"
          placeholder={value ? (valueLabel ?? 'Selected') : placeholder}
          value={open ? text : (valueLabel ?? '')}
          onFocus={() => setOpen(true)}
          onClick={() => setOpen(true)}
          onChange={(e) => {
            setText(e.target.value);
            setActive(0);
            onSearch(e.target.value);
            setOpen(true);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, options.length - 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === 'Enter' && open && options[active]) {
              e.preventDefault();
              choose(options[active]!);
            } else if (e.key === 'Tab') {
              setOpen(false);
            } else if (e.key === 'Escape' && open) {
              // Close only the list, not the window it is in.
              e.stopPropagation();
              setOpen(false);
            }
          }}
          role="combobox"
          aria-expanded={open}
          autoComplete="off"
        />
        <div className="absolute inset-y-0 right-2 flex items-center gap-1 text-slate-400">
          {value && !disabled && (
            <button type="button" className="rounded p-0.5 hover:text-slate-700" onClick={() => choose(null)} aria-label="Clear">
              <X className="h-3.5 w-3.5" />
            </button>
          )}
          <ChevronDown className="h-4 w-4" />
        </div>
      </div>
      {open && place && createPortal(
        <ul
          ref={list}
          style={place}
          className="fixed z-[60] overflow-auto rounded-lg border border-slate-200 bg-white py-1 text-sm text-slate-700 shadow-lg"
        >
          {loading && <li className="px-3 py-2 text-slate-400">Searching…</li>}
          {!loading && options.length === 0 && <li className="px-3 py-2 text-slate-400">No matches</li>}
          {options.map((o, i) => (
            <li key={o.id}>
              <button
                type="button"
                className={cn(
                  'flex w-full flex-col items-start px-3 py-1.5 text-left',
                  i === active ? 'bg-brand-50' : 'hover:bg-slate-50',
                  o.id === value && 'font-medium text-brand-800',
                )}
                onMouseEnter={() => setActive(i)}
                onClick={() => choose(o)}
              >
                <span>{o.label}</span>
                {o.hint && <span className="text-xs text-slate-500">{o.hint}</span>}
              </button>
            </li>
          ))}
        </ul>,
        document.body,
      )}
    </div>
  );
}

export function CompanyPicker(props: {
  value: string | null;
  valueLabel?: string | null;
  onChange: (id: string | null, label: string | null) => void;
  id?: string;
  disabled?: boolean;
}) {
  const [search, setSearch] = useState('');
  const debounced = useDebounce(search, 250);
  const { data = [], isFetching } = useGetCompanyOptionsQuery(debounced);
  return (
    <SearchSelect
      {...props}
      placeholder="Search companies…"
      loading={isFetching && !data.length}
      onSearch={setSearch}
      options={data.map((c) => ({ id: c.id, label: c.name }))}
    />
  );
}

export function ContactPicker(props: {
  value: string | null;
  valueLabel?: string | null;
  onChange: (id: string | null, label: string | null, companyId?: string | null) => void;
  companyId?: string | null;
  id?: string;
  disabled?: boolean;
}) {
  const [search, setSearch] = useState('');
  const debounced = useDebounce(search, 250);
  const { data = [], isFetching } = useGetContactOptionsQuery({ search: debounced, companyId: props.companyId ?? undefined });
  return (
    <SearchSelect
      {...props}
      onChange={(id, label) => props.onChange(id, label, data.find((c) => c.id === id)?.companyId)}
      placeholder="Search contacts…"
      loading={isFetching && !data.length}
      onSearch={setSearch}
      options={data.map((c) => ({ id: c.id, label: personName(c), hint: c.email ?? undefined }))}
    />
  );
}

/**
 * Owner select. Managers and admins can pick anyone active; reps only see themselves
 * (and the current owner, so the field still shows who owns the record).
 */
export function OwnerSelect({
  value,
  onChange,
  id,
  allowNone = true,
  noneLabel = 'Unassigned',
  disabled,
}: {
  value: string | null;
  onChange: (id: string | null) => void;
  id?: string;
  allowNone?: boolean;
  noneLabel?: string;
  disabled?: boolean;
}) {
  const { data: team = [] } = useGetTeamQuery();
  const { editAll, isAdmin, user } = usePermissions();
  const options = team.filter((m) => m.id === value || (m.active && (editAll || m.id === user?.id)));
  return (
    <select id={id} className="input" value={value ?? ''} disabled={disabled} onChange={(e) => onChange(e.target.value || null)}>
      {allowNone && (isAdmin || !value) && <option value="">{noneLabel}</option>}
      {options.map((m) => (
        <option key={m.id} value={m.id}>
          {m.name}
          {m.id === user?.id ? ' (you)' : ''}
          {!m.active ? ' (inactive)' : ''}
        </option>
      ))}
    </select>
  );
}

/** Filter dropdown: everyone, me, a teammate, or nobody. Only admins see other people's records, so only they get it. */
export function OwnerFilter({ value, onChange, label = 'All owners' }: { value: string; onChange: (v: string) => void; label?: string }) {
  const { data: team = [] } = useGetTeamQuery();
  const { user, isAdmin } = usePermissions();
  if (!isAdmin) return null;
  return (
    <select className="input w-auto" value={value} onChange={(e) => onChange(e.target.value)} aria-label="Owner">
      <option value="">{label}</option>
      {user && <option value={user.id}>Mine</option>}
      {team
        .filter((m) => m.id !== user?.id)
        .map((m) => (
          <option key={m.id} value={m.id}>
            {m.name} · {roleLabels[m.role]}
            {!m.active ? ' (inactive)' : ''}
          </option>
        ))}
      <option value="none">Unassigned</option>
    </select>
  );
}

export function StageSelect({ value, onChange, id }: { value: string; onChange: (id: string) => void; id?: string }) {
  const { data: stages = [] } = useGetStagesQuery();
  return (
    <select id={id} className="input" value={value} onChange={(e) => onChange(e.target.value)}>
      {stages.map((s) => (
        <option key={s.id} value={s.id}>
          {s.name} {s.kind === 'OPEN' ? `(${s.probability}%)` : ''}
        </option>
      ))}
    </select>
  );
}
