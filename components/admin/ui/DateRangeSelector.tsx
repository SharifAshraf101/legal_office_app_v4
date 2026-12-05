'use client';

// The reporting period: a preset or a custom range of Israel-calendar days.
//
//   const period = readPeriod(nav.params);                      // lib/admin/period.ts — from the URL
//   <DateRangeSelector value={period} onChange={(p) => nav.set(periodParams(p))} />
//   api.overview({ from: period.from, to: period.to })
//
// Props
//   value      { preset, from, to }  (from / to are inclusive YYYY-MM-DD)
//   onChange   called with the new period: at once for a preset, on "apply" for a custom range
//   presets    which presets to offer (default: all of PERIOD_PRESETS)
// The chosen range is written out beside the selector, so the dates in force are always visible.

import { useEffect, useState } from 'react';
import { PERIOD_PRESETS, presetRange, type Period, type PeriodPreset } from '@/lib/admin/period';
import { useAdmin } from '../AdminContext';
import { Icon, useStableId } from './util';

export function DateRangeSelector({
  value,
  onChange,
  presets = PERIOD_PRESETS,
}: {
  value: Period;
  onChange: (period: Period) => void;
  presets?: PeriodPreset[];
}) {
  const { t, fmt } = useAdmin();
  const id = useStableId('sa-period');
  const [custom, setCustom] = useState(value.preset === 'custom');
  const [from, setFrom] = useState(value.from);
  const [to, setTo] = useState(value.to);

  useEffect(() => {
    setCustom(value.preset === 'custom');
    setFrom(value.from);
    setTo(value.to);
  }, [value.preset, value.from, value.to]);

  const invalid = custom && (!from || !to || from > to);

  return (
    <div className="sa-period">
      <label className="sa-period-label" htmlFor={id}>
        <Icon name="fa-calendar-days" /> {t.period.label}
      </label>
      <select
        id={id}
        className="sa-select"
        value={custom ? 'custom' : value.preset}
        onChange={(e) => {
          const preset = e.target.value as PeriodPreset;
          if (preset === 'custom') {
            setCustom(true);
            return;
          }
          setCustom(false);
          onChange({ preset, ...presetRange(preset) });
        }}
      >
        {presets.map((p) => (
          <option key={p} value={p}>
            {t.period.presets[p]}
          </option>
        ))}
      </select>
      {custom ? (
        <form
          className="sa-period-custom"
          onSubmit={(e) => {
            e.preventDefault();
            if (!invalid) onChange({ preset: 'custom', from, to });
          }}
        >
          <input type="date" className="sa-input" value={from} max={to || undefined} aria-label={t.period.from} title={t.period.from} onChange={(e) => setFrom(e.target.value)} />
          <span aria-hidden="true">–</span>
          <input type="date" className="sa-input" value={to} min={from || undefined} aria-label={t.period.to} title={t.period.to} onChange={(e) => setTo(e.target.value)} />
          <button type="submit" className="sa-btn sa-btn-primary" disabled={invalid}>
            {t.period.apply}
          </button>
          {invalid && from && to && (
            <span className="sa-field-error" role="alert">
              {t.period.invalid}
            </span>
          )}
        </form>
      ) : (
        <bdi dir="ltr" className="sa-period-range">
          {t.period.range(fmt.day(value.from), fmt.day(value.to))}
        </bdi>
      )}
    </div>
  );
}
