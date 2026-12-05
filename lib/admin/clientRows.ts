// Small helpers for the modules that hold all their rows in memory (Subscriptions, Billing's office
// lists) or type numbers into forms (Plans, Settings).
//
//   const sorted = sortRows(rows, sort, { name: (o) => o.name, days: (o) => o.billing.days_left });
//   const pageRows = pageOf(sorted, page, size);
//   toMinor('699.90') -> 69990 | null        shekels (or any major unit) typed by hand -> minor units
//   toNumber('12.5')  -> 12.5  | null        a plain non-negative number
//   toWhole('3')      -> 3     | null        a whole non-negative number
//
// Nothing here formats or converts a value for display — that is lib/admin/format.ts.

import type { SortState } from '@/components/admin/ui';

export type SortValue = string | number | null;

/** Sorts a copy. Rows whose value is null go last in both directions. */
export function sortRows<T>(rows: T[], sort: SortState | null, values: Record<string, (row: T) => SortValue>): T[] {
  const get = sort ? values[sort.key] : undefined;
  if (!sort || !get) return rows;
  const sign = sort.dir === 'asc' ? 1 : -1;
  return [...rows].sort((a, b) => {
    const x = get(a);
    const y = get(b);
    if (x === null && y === null) return 0;
    if (x === null) return 1;
    if (y === null) return -1;
    if (typeof x === 'number' && typeof y === 'number') return (x - y) * sign;
    return String(x).localeCompare(String(y), undefined, { numeric: true, sensitivity: 'base' }) * sign;
  });
}

export const pageOf = <T,>(rows: T[], page: number, size: number): T[] => rows.slice((page - 1) * size, page * size);

/** `key` + `dir` in the URL as one parameter: "days.asc". */
export const readSort = (value: string | undefined, fallback: SortState, keys: string[]): SortState => {
  const [key, dir] = (value || '').split('.');
  return keys.includes(key) && (dir === 'asc' || dir === 'desc') ? { key, dir } : fallback;
};
export const writeSort = (sort: SortState, fallback: SortState): string | null =>
  sort.key === fallback.key && sort.dir === fallback.dir ? null : `${sort.key}.${sort.dir}`;

const parse = (text: string): number | null => {
  const clean = text.trim().replace(',', '.');
  if (clean === '') return null;
  const n = Number(clean);
  return Number.isFinite(n) && n >= 0 ? n : null;
};

export const toNumber = parse;

export const toWhole = (text: string): number | null => {
  const n = parse(text);
  return n !== null && Number.isInteger(n) ? n : null;
};

/** A hand-typed amount in major units (₪) -> minor units (agorot), whole. */
export const toMinor = (text: string): number | null => {
  const n = parse(text);
  return n === null ? null : Math.round(n * 100);
};

/** Minor units -> the text an amount field starts with ("699", "699.9"). */
export const fromMinor = (minor: number): string => String(minor / 100);

/** The page to show when the rows have shrunk under the page asked for. */
export const clampPage = (total: number, page: number, size: number): number =>
  Math.min(Math.max(1, page), Math.max(1, Math.ceil(total / size)));
