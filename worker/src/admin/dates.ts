// Dates of the admin console. Every day and month it speaks of is the Israel
// calendar's (the offices' own), whatever the clock of the machine that runs
// the Worker says. Days are 'YYYY-MM-DD', months 'YYYY-MM'.

export const TZ = 'Asia/Jerusalem';

const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: TZ });
const wallFormat = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});

/** The Israel day of an instant (default: now). Empty for an unreadable value. */
export function israelDay(at: number | string | Date = Date.now()): string {
  const d = at instanceof Date ? at : new Date(at);
  return Number.isFinite(d.getTime()) ? dayFormat.format(d) : '';
}

/** True for a real calendar day written 'YYYY-MM-DD'. */
export function isDay(s: unknown): s is string {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

export function addDays(day: string, n: number): string {
  const d = new Date(day + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** 'YYYY-MM' moved by n months. */
export function addMonths(month: string, n: number): string {
  const y = Number(month.slice(0, 4));
  const m = Number(month.slice(5, 7)) - 1 + n;
  const d = new Date(Date.UTC(y, m, 1));
  return d.toISOString().slice(0, 7);
}

export const monthFirstDay = (month: string): string => month.slice(0, 7) + '-01';

export function monthLastDay(month: string): string {
  return addDays(monthFirstDay(addMonths(month.slice(0, 7), 1)), -1);
}

/** Days from a to b, both included (0 when b is before a). */
export function daysInclusive(a: string, b: string): number {
  const n = Math.round((Date.parse(b + 'T00:00:00Z') - Date.parse(a + 'T00:00:00Z')) / 86_400_000) + 1;
  return n > 0 ? n : 0;
}

function israelOffsetMs(at: number): number {
  const p: Record<string, number> = {};
  for (const part of wallFormat.formatToParts(new Date(at))) {
    if (part.type !== 'literal') p[part.type] = Number(part.value);
  }
  const wall = Date.UTC(p.year!, p.month! - 1, p.day!, p.hour!, p.minute!, p.second!);
  return wall - Math.floor(at / 1000) * 1000;
}

/** The instant (ms) at which an Israel day begins. The offset is read twice:
 *  the first reading is taken at UTC midnight, which on the two days a year the
 *  clock changes is already on the other side of the change. */
export function dayStartMs(day: string): number {
  const utcMidnight = Date.parse(day + 'T00:00:00Z');
  const near = utcMidnight - israelOffsetMs(utcMidnight);
  return utcMidnight - israelOffsetMs(near);
}

export type Period = { from: string; to: string };

/** The period asked for (`from`, `to`, both included), or the current Israel
 *  month when neither is given. Null when what was given is not a period. */
export function readPeriod(url: URL): Period | null {
  const f = (url.searchParams.get('from') || '').trim();
  const t = (url.searchParams.get('to') || '').trim();
  const today = israelDay();
  if (!f && !t) return { from: monthFirstDay(today), to: monthLastDay(today) };
  const from = f || monthFirstDay(t);
  const to = t || monthLastDay(f);
  if (!isDay(from) || !isDay(to) || from > to) return null;
  // Ten years is far beyond anything the console shows; it only stops a typo
  // from asking the database for everything, a day at a time.
  if (daysInclusive(from, to) > 3660) return null;
  return { from, to };
}

/** True when the period is whole calendar months. */
function wholeMonths(p: Period): boolean {
  return p.from === monthFirstDay(p.from) && p.to === monthLastDay(p.to);
}

/** The period of the same length just before: the months before, for whole
 *  months; otherwise the same number of days. */
export function previousPeriod(p: Period): Period {
  if (wholeMonths(p)) {
    const months =
      (Number(p.to.slice(0, 4)) - Number(p.from.slice(0, 4))) * 12 + Number(p.to.slice(5, 7)) - Number(p.from.slice(5, 7)) + 1;
    const fromMonth = addMonths(p.from.slice(0, 7), -months);
    return { from: monthFirstDay(fromMonth), to: monthLastDay(addMonths(p.from.slice(0, 7), -1)) };
  }
  const n = daysInclusive(p.from, p.to);
  return { from: addDays(p.from, -n), to: addDays(p.from, -1) };
}

/** How many months a period is: each calendar month it touches counts for the
 *  share of its days that fall inside (a whole month is exactly 1). */
export function monthsIn(p: Period): number {
  let total = 0;
  let month = p.from.slice(0, 7);
  const last = p.to.slice(0, 7);
  for (let guard = 0; month <= last && guard < 1200; guard++) {
    const first = monthFirstDay(month);
    const end = monthLastDay(month);
    const a = first > p.from ? first : p.from;
    const b = end < p.to ? end : p.to;
    total += daysInclusive(a, b) / daysInclusive(first, end);
    month = addMonths(month, 1);
  }
  return total;
}

/** A timestamp as Better Auth stored it (ISO text, or a number of seconds or
 *  milliseconds), as ISO text. Null when there is none. */
export function isoOf(v: unknown): string | null {
  if (v === null || v === undefined || v === '') return null;
  if (typeof v === 'number') {
    const d = new Date(v < 1e11 ? v * 1000 : v);
    return Number.isFinite(d.getTime()) ? d.toISOString() : null;
  }
  const s = String(v);
  if (/^\d+$/.test(s)) return isoOf(Number(s));
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : s;
}
