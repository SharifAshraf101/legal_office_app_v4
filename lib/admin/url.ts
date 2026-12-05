// Where the console is — module, selection, filters — lives in the URL query
// (`/admin/?m=offices&office=<id>&tab=billing`), so a refresh and the browser's
// back / forward keep the place, and a language switch never loses it.
//
// Usage (through the context — see components/admin/AdminContext.tsx):
//   const { nav } = useAdmin();
//   nav.module                      // 'offices'
//   nav.params.tab                  // 'billing' | undefined
//   nav.set({ q: 'cohen', page: null })        // merge into this module's params (replaceState)
//   nav.set({ tab: 'ai' }, { push: true })     // …as a new history entry
//   nav.go('alerts', { state: 'open' })        // another module: its params replace everything
//   nav.openOffice(id, 'billing')              // the office profile
//
// Each module owns the names of its own parameters; `m` is the module.
// Changing module drops the other module's parameters.

import { useSyncExternalStore } from 'react';

const EVENT = 'sa-urlchange';

const subscribe = (onChange: () => void) => {
  window.addEventListener('popstate', onChange);
  window.addEventListener(EVENT, onChange);
  return () => {
    window.removeEventListener('popstate', onChange);
    window.removeEventListener(EVENT, onChange);
  };
};

const snapshot = () => window.location.search;
const serverSnapshot = () => '';

export type QueryParams = Record<string, string>;
export type QueryPatch = Record<string, string | number | null | undefined>;

export function parseQuery(search: string): QueryParams {
  const out: QueryParams = {};
  new URLSearchParams(search).forEach((value, key) => {
    out[key] = value;
  });
  return out;
}

export function buildQuery(params: QueryPatch): string {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === null || value === undefined || value === '') continue;
    qs.set(key, String(value));
  }
  const text = qs.toString();
  return text ? `?${text}` : '';
}

/** Writes the query string without a navigation (no reload, no remount). */
export function writeQuery(params: QueryPatch, push = false): void {
  const next = buildQuery(params);
  if (next === window.location.search) return;
  const url = window.location.pathname + next + window.location.hash;
  if (push) window.history.pushState(window.history.state, '', url);
  else window.history.replaceState(window.history.state, '', url);
  window.dispatchEvent(new Event(EVENT));
}

/** The current query string as an object; re-renders on every change. */
export function useQueryParams(): QueryParams {
  const search = useSyncExternalStore(subscribe, snapshot, serverSnapshot);
  return parseQuery(search);
}
