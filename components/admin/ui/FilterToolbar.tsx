'use client';

// The bar above a table: quick filters with counts, a search box, drop-down filters, reset.
//
//   <FilterToolbar
//      chips={[{ id: 'all', label: t.all, count: counts.all }, { id: 'pending', label: t.account.pending, count: 3 }]}
//      activeChip={chip} onChip={(id) => …}
//      search={{ value: nav.params.q || '', onChange: (q) => nav.set({ q, page: null }), placeholder: tx.searchPlaceholder }}
//      onReset={() => nav.set({ q: null, status: null, billing: null, plan: null, page: null })} canReset={filtered}
//      end={<button className="sa-btn">…</button>}>
//     <FilterSelect label={t.accountLabel} value={status} onChange={…}
//                   options={[{ value: 'active', label: t.account.active }, …]} />
//   </FilterToolbar>
//
// FilterToolbar
//   chips, activeChip, onChip   quick filters; `count` null/undefined shows no number
//   search { value, onChange, placeholder, ariaLabel?, debounceMs? }
//                               onChange fires 300 ms after typing stops (and at once on clear / Enter).
//                               The box keeps what is typed across a language switch.
//   children                    FilterSelect elements (or any control)
//   onReset, canReset           the "reset filters" button, shown when canReset
//   end                         anything for the inline-end side
// FilterSelect
//   label, value ('' = any), onChange(value), options [{ value, label }], anyLabel (default "All")
//   The label is visible, so the control is understood without the placeholder.

import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useAdmin } from '../AdminContext';
import { cx, Icon, useStableId } from './util';

export interface FilterChip {
  id: string;
  label: string;
  count?: number | null;
}

export function FilterSelect({
  label,
  value,
  onChange,
  options,
  anyLabel,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
  anyLabel?: string;
}) {
  const { t } = useAdmin();
  const id = useStableId('sa-fs');
  return (
    <div className="sa-filter-select">
      <label htmlFor={id}>{label}</label>
      <select id={id} className={cx('sa-select', value && 'sa-select-on')} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">{anyLabel || t.filters.any}</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );
}

function SearchBox({
  value,
  onChange,
  placeholder,
  ariaLabel,
  debounceMs = 300,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  ariaLabel?: string;
  debounceMs?: number;
}) {
  const { t } = useAdmin();
  const [text, setText] = useState(value);
  const sent = useRef(value);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Follow a value changed from outside (reset, back/forward) — not our own echo.
  useEffect(() => {
    if (value !== sent.current) {
      sent.current = value;
      setText(value);
    }
  }, [value]);
  useEffect(() => () => void (timer.current && clearTimeout(timer.current)), []);

  const send = (next: string, now: boolean) => {
    if (timer.current) clearTimeout(timer.current);
    const fire = () => {
      sent.current = next;
      onChange(next);
    };
    if (now) fire();
    else timer.current = setTimeout(fire, debounceMs);
  };

  return (
    <div className="sa-search">
      <Icon name="fa-magnifying-glass" className="sa-search-icon" />
      <input
        type="search"
        className="sa-input"
        value={text}
        placeholder={placeholder}
        aria-label={ariaLabel || placeholder}
        onChange={(e) => {
          setText(e.target.value);
          send(e.target.value.trim(), false);
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') send(text.trim(), true);
        }}
      />
      {text && (
        <button
          type="button"
          className="sa-icon-btn sa-search-clear"
          aria-label={t.filters.clearSearch}
          title={t.filters.clearSearch}
          onClick={() => {
            setText('');
            send('', true);
          }}
        >
          <Icon name="fa-xmark" />
        </button>
      )}
    </div>
  );
}

export function FilterToolbar({
  chips,
  activeChip,
  onChip,
  search,
  children,
  onReset,
  canReset,
  end,
}: {
  chips?: FilterChip[];
  activeChip?: string;
  onChip?: (id: string) => void;
  search?: { value: string; onChange: (value: string) => void; placeholder: string; ariaLabel?: string; debounceMs?: number };
  children?: ReactNode;
  onReset?: () => void;
  canReset?: boolean;
  end?: ReactNode;
}) {
  const { t, fmt } = useAdmin();
  return (
    <div className="sa-filters">
      {chips && chips.length > 0 && (
        <div className="sa-chips" role="group" aria-label={t.filters.quickAria}>
          {chips.map((chip) => (
            <button
              key={chip.id}
              type="button"
              className={cx('sa-chip', chip.id === activeChip && 'sa-chip-on')}
              aria-pressed={chip.id === activeChip}
              onClick={() => onChip?.(chip.id)}
            >
              <span>{chip.label}</span>
              {typeof chip.count === 'number' && <span className="sa-count">{fmt.count(chip.count)}</span>}
            </button>
          ))}
        </div>
      )}
      {(search || children || end || onReset) && (
        <div className="sa-filters-row">
          {search && <SearchBox {...search} />}
          {children}
          {onReset && canReset && (
            <button type="button" className="sa-btn sa-btn-ghost" onClick={onReset}>
              <Icon name="fa-filter-circle-xmark" /> {t.filters.reset}
            </button>
          )}
          {end && <div className="sa-filters-end">{end}</div>}
        </div>
      )}
    </div>
  );
}
