'use client';

// What every part of the Super Admin console reads: the interface language
// and its formatters, the API client, where the console is (the URL), the
// sidebar counters and the notice line.
//
// Usage:
//   const { lang, dir, t, fmt, api, nav, notify, notifyError, counters, refreshCounters } = useAdmin();
//   const tx = useTexts(officesTexts);       // a module's own dictionary, in the current language
//
//   notify('ok', (l) => officesTexts[l].saved(isolate(office.name)));
//   notifyError(err);                         // any thrown error, worded in the current language
//   errorText(err)                            // the same sentence, to show inline
//
// A notice's text is a FUNCTION of the language, so a notice on screen follows
// a language switch.

import { createContext, useContext } from 'react';
import type { Lang } from '@/types';
import { AdminApiError, type AdminApi } from '@/lib/admin/api';
import type { AdminFormat } from '@/lib/admin/format';
import { errorTextFor, type AdminModuleId, type CommonTexts, type Dict } from '@/lib/admin/i18n/common';
import type { QueryParams, QueryPatch } from '@/lib/admin/url';

export interface AdminNav {
  /** the module on screen */
  module: AdminModuleId;
  /** every URL parameter except `m` */
  params: QueryParams;
  /** is this module registered (built)? Link to a module only when it is. */
  has: (module: AdminModuleId) => boolean;
  /** open a module; its parameters replace all others (a new history entry) */
  go: (module: AdminModuleId, params?: QueryPatch) => void;
  /** merge parameters into the current module's (replaceState unless `push`) */
  set: (patch: QueryPatch, options?: { push?: boolean }) => void;
  /** open an office's profile, optionally on a tab */
  openOffice: (tenantId: string, tab?: string) => void;
}

export interface AdminCounters {
  /** offices waiting for approval; null until loaded */
  pendingOffices: number | null;
  /** open alerts of every severity; null until loaded */
  openAlerts: number | null;
}

export type NoticeText = string | ((lang: Lang) => string);

export interface AdminContextValue {
  lang: Lang;
  dir: 'rtl' | 'ltr';
  setLang: (lang: Lang) => void;
  /** the common dictionary in the current language */
  t: CommonTexts;
  fmt: AdminFormat;
  api: AdminApi;
  nav: AdminNav;
  counters: AdminCounters;
  /** call after an action that can change a counter (approve, reject, alert state…) */
  refreshCounters: () => void;
  notify: (kind: 'ok' | 'error', text: NoticeText) => void;
  notifyError: (err: unknown) => void;
  errorText: (err: unknown) => string;
}

export const AdminContext = createContext<AdminContextValue | null>(null);

export function useAdmin(): AdminContextValue {
  const value = useContext(AdminContext);
  if (!value) throw new Error('useAdmin must be used inside the admin console');
  return value;
}

/** A module's dictionary in the current interface language. */
export function useTexts<T>(dict: Dict<T>): T {
  return dict[useAdmin().lang];
}

/** Any thrown value -> a sentence in the given language. */
export function apiErrorText(err: unknown, t: CommonTexts): string {
  if (err instanceof AdminApiError) return errorTextFor(t, err.code, err.data);
  return t.errors.generic('⁦client⁩');
}
