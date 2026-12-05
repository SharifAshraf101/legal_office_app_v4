// Reporting periods on the Israel calendar. The API takes `from` and `to` as
// inclusive `YYYY-MM-DD` days of Asia/Jerusalem; these helpers build them.
//
// Usage:
//   const range = presetRange('this_month');       // { from, to }
//   const p = readPeriod(nav.params);              // from the URL (?p=&from=&to=)
//   nav.set(periodParams(next));                   // back into the URL

import { ADMIN_TZ } from './format';

export interface DayRange {
  from: string;
  to: string;
}

export type PeriodPreset =
  | 'this_month'
  | 'last_month'
  | 'last_3_months'
  | 'last_12_months'
  | 'this_year'
  | 'custom';

export const PERIOD_PRESETS: PeriodPreset[] = [
  'this_month',
  'last_month',
  'last_3_months',
  'last_12_months',
  'this_year',
  'custom',
];

export interface Period extends DayRange {
  preset: PeriodPreset;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Today on the Israel calendar, `YYYY-MM-DD`. */
export function todayIL(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: ADMIN_TZ,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (type: string) => parts.find((p) => p.type === type)?.value || '';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

/** `YYYY-MM` moved by `delta` months. */
export function addMonths(month: string, delta: number): string {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7)) - 1 + delta;
  const at = new Date(Date.UTC(y, m, 1));
  return `${at.getUTCFullYear()}-${pad(at.getUTCMonth() + 1)}`;
}

/** First and last day of a `YYYY-MM` month. */
export function monthRange(month: string): DayRange {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7));
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return { from: `${month.slice(0, 7)}-01`, to: `${month.slice(0, 7)}-${pad(last)}` };
}

export function presetRange(preset: Exclude<PeriodPreset, 'custom'>, today = todayIL()): DayRange {
  const month = today.slice(0, 7);
  switch (preset) {
    case 'last_month':
      return monthRange(addMonths(month, -1));
    case 'last_3_months':
      return { from: monthRange(addMonths(month, -2)).from, to: monthRange(month).to };
    case 'last_12_months':
      return { from: monthRange(addMonths(month, -11)).from, to: monthRange(month).to };
    case 'this_year':
      return { from: `${month.slice(0, 4)}-01-01`, to: `${month.slice(0, 4)}-12-31` };
    case 'this_month':
    default:
      return monthRange(month);
  }
}

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The period held in the URL (`p`, `from`, `to`); the running month when
 *  nothing valid is there. */
export function readPeriod(params: Record<string, string>): Period {
  const preset = params.p as PeriodPreset | undefined;
  if (preset === 'custom' && DAY.test(params.from || '') && DAY.test(params.to || '')) {
    return { preset, from: params.from, to: params.to };
  }
  if (preset && preset !== 'custom' && PERIOD_PRESETS.includes(preset)) {
    return { preset, ...presetRange(preset) };
  }
  return { preset: 'this_month', ...presetRange('this_month') };
}

/** The URL parameters of a period (the default period leaves the URL clean). */
export function periodParams(period: Period): Record<string, string | null> {
  if (period.preset === 'custom') return { p: 'custom', from: period.from, to: period.to };
  if (period.preset === 'this_month') return { p: null, from: null, to: null };
  return { p: period.preset, from: null, to: null };
}
