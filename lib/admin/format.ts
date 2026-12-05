// The ONE place the Super Admin console formats dates, numbers and money.
//
// The language changes how a value is written (order, separators, month
// names) — never the value, the currency or a calculation. ILS amounts arrive
// from the API as agorot (integers) and are always written with ₪; AI costs
// are US dollars and are always written with $.
//
// Usage:
//   const { fmt } = useAdmin();            // inside a component
//   fmt.ils(69900)        -> "₪699"
//   fmt.usd(1.2345)       -> "$1.23"
//   fmt.dateTime(iso)     -> "05/12/2026, 12:00"   (Asia/Jerusalem)
//   fmt.day('2026-12-05') -> "05/12/2026"          (a calendar day, no shift)
//   fmt.month('2026-12')  -> "דצמ׳ 2026"
//
// A formatter never receives null: the caller decides what an absent value
// means (see <Money>, which prints a dash with the reason).

import type { Lang } from '@/types';

/** Formatting locale per language. Arabic prints Western digits (0-9).
 *  Change a locale here only. */
export const ADMIN_LOCALE: Record<Lang, string> = {
  he: 'he-IL',
  ar: 'ar-IL-u-nu-latn',
  en: 'en-IL',
};

/** Every timestamp is shown on the office's clock, whatever the device. */
export const ADMIN_TZ = 'Asia/Jerusalem';

/** What stands in for a value that does not exist. */
export const DASH = '—';

export const ADMIN_LANGS: { code: Lang; label: string }[] = [
  { code: 'he', label: 'עברית' },
  { code: 'ar', label: 'العربية' },
  { code: 'en', label: 'English' },
];

export const langDir = (lang: Lang): 'rtl' | 'ltr' => (lang === 'en' ? 'ltr' : 'rtl');

export const toAdminLang = (value: string | null | undefined): Lang =>
  value === 'ar' || value === 'en' || value === 'he' ? value : 'he';

/** Wraps a name of unknown direction so it cannot reorder the sentence around
 *  it. For plain strings (messages built in a dictionary); in JSX use <bdi>. */
export const isolate = (s: string) => `⁨${s}⁩`;

/** The same for a technical value that always reads left-to-right (e-mail,
 *  id, model name, amount). In JSX use <Tech>. */
export const isolateLtr = (s: string) => `⁦${s}⁩`;

const DAY_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_ONLY = /^(\d{4})-(\d{2})$/;

/** Numeric dates come out of Intl with direction marks (Arabic, Hebrew). They are always shown inside an
 *  isolate (<Tech>, isolate()), where the marks only scramble the order — so they are removed. */
const bare = (text: string): string => text.replace(/[‎‏؜]/g, '');

export function makeFormat(lang: Lang) {
  const locale = ADMIN_LOCALE[lang];
  const dayFmt = (timeZone: string) =>
    new Intl.DateTimeFormat(locale, { timeZone, day: '2-digit', month: '2-digit', year: 'numeric' });
  const stampDay = dayFmt(ADMIN_TZ);
  const plainDay = dayFmt('UTC');
  const stamp = new Intl.DateTimeFormat(locale, {
    timeZone: ADMIN_TZ,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const clock = new Intl.DateTimeFormat(locale, {
    timeZone: ADMIN_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const monthLong = new Intl.DateTimeFormat(locale, { timeZone: 'UTC', month: 'long', year: 'numeric' });
  const monthShort = new Intl.DateTimeFormat(locale, { timeZone: 'UTC', month: 'short', year: '2-digit' });
  const compactFmt = new Intl.NumberFormat(locale, { notation: 'compact', maximumFractionDigits: 1 });

  const num = (n: number, min: number, max: number) =>
    n.toLocaleString(locale, { minimumFractionDigits: min, maximumFractionDigits: max });

  /** A calendar day: `YYYY-MM-DD` is written as it is (no time-zone shift);
   *  a timestamp is written as the Israel day it falls on. */
  const date = (value: string): string => {
    const m = DAY_ONLY.exec(value);
    if (m) return bare(plainDay.format(new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]))));
    const at = new Date(value);
    return Number.isNaN(at.getTime()) ? value : bare(stampDay.format(at));
  };

  return {
    lang,
    locale,
    date,
    /** Alias of `date` for the API's `YYYY-MM-DD` days — reads better at the call. */
    day: date,
    /** Day and clock time of a timestamp, Israel time. */
    dateTime: (value: string): string => {
      if (DAY_ONLY.test(value)) return date(value);
      const at = new Date(value);
      return Number.isNaN(at.getTime()) ? value : bare(stamp.format(at));
    },
    /** Clock time only (Israel time). */
    time: (value: string): string => {
      const at = new Date(value);
      return Number.isNaN(at.getTime()) ? value : bare(clock.format(at));
    },
    /** `YYYY-MM` -> "December 2026" (`short`: "Dec 26"). */
    month: (value: string, style: 'long' | 'short' = 'long'): string => {
      const m = MONTH_ONLY.exec(value.slice(0, 7));
      if (!m) return value;
      const at = new Date(Date.UTC(+m[1], +m[2] - 1, 1));
      return (style === 'long' ? monthLong : monthShort).format(at);
    },
    /** agorot -> "₪1,200", or "₪17.20" when there are agorot (then always two decimals). */
    ils: (agorot: number): string => {
      const major = agorot / 100;
      const body = num(Math.abs(major), Number.isInteger(major) ? 0 : 2, 2);
      return (major < 0 ? '-' : '') + '₪' + body;
    },
    /** Minor units of any currency. ILS gets ₪, anything else its code. */
    money: (minor: number, currency = 'ILS'): string => {
      const major = minor / 100;
      const body = num(Math.abs(major), Number.isInteger(major) ? 0 : 2, 2);
      const sign = major < 0 ? '-' : '';
      return currency === 'ILS' ? `${sign}₪${body}` : `${sign}${body} ${currency}`;
    },
    /** US dollars. Two decimals; a non-zero amount under one cent keeps four,
     *  so a real cost is never printed as $0.00. */
    usd: (dollars: number, digits = 2): string => {
      const abs = Math.abs(dollars);
      const d = abs > 0 && abs < 0.01 ? Math.max(digits, 4) : digits;
      return (dollars < 0 ? '-' : '') + '$' + num(abs, d, d);
    },
    /** A whole count (offices, calls, tokens). */
    count: (n: number): string => num(n, 0, 0),
    /** A large count, shortened: 1.2K, 3.4M. */
    compact: (n: number): string => compactFmt.format(n),
    /** A plain number with up to `digits` decimals. */
    number: (n: number, digits = 2): string => num(n, 0, digits),
    /** 12.5 -> "12.5%". The API sends percentages as numbers 0-100. */
    pct: (n: number, digits = 1): string => num(n, 0, digits) + '%',
  };
}

export type AdminFormat = ReturnType<typeof makeFormat>;
