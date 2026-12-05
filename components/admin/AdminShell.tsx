'use client';

// The frame of the Super Admin console: header (title, language selector, back to the app, sign
// out), sidebar (the registered modules, with counters), workspace (the module on screen), the
// notice line, and the host element for dialogs and menus. It provides AdminContext.
//
// The module on screen and its selection come from the URL (`?m=…`), never from component state,
// and the language is plain state owned by the page — so switching language re-renders the texts
// in place: the module, its filters, an open dialog and half-typed forms all stay.

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Lang } from '@/types';
import { createAdminApi } from '@/lib/admin/api';
import { ADMIN_LANGS, langDir, makeFormat } from '@/lib/admin/format';
import { commonTexts, type AdminModuleId } from '@/lib/admin/i18n/common';
import { shellTexts } from '@/lib/admin/i18n/shell';
import { useQueryParams, writeQuery, type QueryPatch } from '@/lib/admin/url';
import { AdminContext, apiErrorText, type AdminContextValue, type AdminCounters, type NoticeText } from './AdminContext';
import { ADMIN_MODULES, DEFAULT_MODULE, MODULE_ORDER } from './modules';
import { EmptyState } from './ui/States';
import { cx, Icon, PORTAL_ID } from './ui/util';

interface Notice {
  id: number;
  kind: 'ok' | 'error';
  text: NoticeText;
}

export function LangSwitch({ lang, onChange, label }: { lang: Lang; onChange: (lang: Lang) => void; label: string }) {
  return (
    <div className="sa-lang" role="group" aria-label={label}>
      {ADMIN_LANGS.map((l) => (
        <button
          key={l.code}
          type="button"
          lang={l.code}
          className={cx('sa-lang-btn', l.code === lang && 'sa-lang-on')}
          aria-pressed={l.code === lang}
          onClick={() => onChange(l.code)}
        >
          {l.label}
        </button>
      ))}
    </div>
  );
}

export default function AdminShell({
  token,
  lang,
  onLang,
  onUnauthorized,
  onSignOut,
  onBackToApp,
}: {
  token: string;
  lang: Lang;
  onLang: (lang: Lang) => void;
  /** a request answered 401 */
  onUnauthorized: () => void;
  /** undefined when signed in through the app's own session (no sign-out here) */
  onSignOut?: () => void;
  onBackToApp: () => void;
}) {
  const dir = langDir(lang);
  const t = commonTexts[lang];
  const fmt = useMemo(() => makeFormat(lang), [lang]);

  const unauthorized = useRef(onUnauthorized);
  unauthorized.current = onUnauthorized;
  const api = useMemo(() => createAdminApi({ token, onUnauthorized: () => unauthorized.current() }), [token]);

  // -- where we are ----------------------------------------------------------
  const query = useQueryParams();
  const queryKey = JSON.stringify(query);
  const requested = query.m as AdminModuleId | undefined;
  const moduleId: AdminModuleId = requested && ADMIN_MODULES[requested] ? requested : DEFAULT_MODULE;
  const nav = useMemo(() => {
    const { m: _m, ...params } = JSON.parse(queryKey) as Record<string, string>;
    void _m;
    return {
      module: moduleId,
      params,
      has: (id: AdminModuleId) => !!ADMIN_MODULES[id],
      go: (id: AdminModuleId, next: QueryPatch = {}) => writeQuery({ m: id === DEFAULT_MODULE ? null : id, ...next }, true),
      set: (patch: QueryPatch, options?: { push?: boolean }) =>
        writeQuery({ m: moduleId === DEFAULT_MODULE ? null : moduleId, ...params, ...patch }, !!options?.push),
      openOffice: (tenantId: string, tab?: string) => writeQuery({ m: 'offices', office: tenantId, tab: tab || null }, true),
    };
  }, [moduleId, queryKey]);

  // -- counters --------------------------------------------------------------
  const [counters, setCounters] = useState<AdminCounters>({ pendingOffices: null, openAlerts: null });
  // An older Worker answers `offices` without the counts: the console cannot work against it.
  const [serverOutdated, setServerOutdated] = useState(false);
  const refreshCounters = useCallback(() => {
    api
      .offices({ limit: 1 })
      .then((res) => {
        const pending = res?.counts?.status?.pending;
        if (typeof pending !== 'number') {
          setServerOutdated(true);
          return;
        }
        setServerOutdated(false);
        setCounters((c) => ({ ...c, pendingOffices: pending }));
      })
      .catch(() => undefined);
    api
      .alerts('open')
      .then((res) => {
        const open = res?.counts?.open;
        if (!open) return;
        setCounters((c) => ({ ...c, openAlerts: open.info + open.warning + open.critical }));
      })
      .catch(() => undefined);
  }, [api]);
  useEffect(() => {
    refreshCounters();
  }, [refreshCounters]);

  // -- notices ---------------------------------------------------------------
  const [notices, setNotices] = useState<Notice[]>([]);
  const noticeId = useRef(0);
  const notify = useCallback((kind: 'ok' | 'error', text: NoticeText) => {
    const id = ++noticeId.current;
    setNotices((list) => [...list.slice(-3), { id, kind, text }]);
    if (kind === 'ok') setTimeout(() => setNotices((list) => list.filter((n) => n.id !== id)), 7000);
  }, []);
  const notifyError = useCallback(
    (err: unknown) => notify('error', (l) => apiErrorText(err, commonTexts[l])),
    [notify],
  );

  const value = useMemo<AdminContextValue>(
    () => ({
      lang,
      dir,
      setLang: onLang,
      t,
      fmt,
      api,
      nav,
      counters,
      refreshCounters,
      notify,
      notifyError,
      errorText: (err: unknown) => apiErrorText(err, t),
    }),
    [lang, dir, onLang, t, fmt, api, nav, counters, refreshCounters, notify, notifyError],
  );

  // -- frame -----------------------------------------------------------------
  const [menuOpen, setMenuOpen] = useState(false);
  const work = useRef<HTMLElement>(null);
  const place = `${moduleId}|${nav.params.office || ''}`;
  useEffect(() => {
    work.current?.scrollTo({ top: 0 });
    setMenuOpen(false);
  }, [place]);

  const Module = ADMIN_MODULES[moduleId]?.component;

  return (
    <AdminContext.Provider value={value}>
      <div className="sa-root" dir={dir} lang={lang}>
        <a className="sa-skip" href="#sa-main">
          {t.skipToContent}
        </a>
        <header className="sa-header">
          <button
            type="button"
            className="sa-icon-btn sa-menu-toggle"
            aria-label={menuOpen ? t.closeMenu : t.openMenu}
            aria-expanded={menuOpen}
            aria-controls="sa-sidebar"
            onClick={() => setMenuOpen((v) => !v)}
          >
            <Icon name={menuOpen ? 'fa-xmark' : 'fa-bars'} />
          </button>
          <div className="sa-brand">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img className="sa-brand-logo" src="/icons/app-icon-192.png?v=3" alt="" width={32} height={32} />
            <span className="sa-brand-title">{t.appTitle}</span>
          </div>
          <div className="sa-header-tools">
            <LangSwitch lang={lang} onChange={onLang} label={t.languageLabel} />
            <button type="button" className="sa-btn sa-btn-sm" onClick={onBackToApp}>
              <Icon name="fa-arrow-left" flip /> {t.backToApp}
            </button>
            {onSignOut && (
              <button type="button" className="sa-btn sa-btn-sm" onClick={onSignOut}>
                <Icon name="fa-right-from-bracket" flip /> {t.signOut}
              </button>
            )}
          </div>
        </header>

        <nav id="sa-sidebar" className={cx('sa-sidebar', menuOpen && 'sa-sidebar-open')} aria-label={t.navAria}>
          {MODULE_ORDER.map((id) => {
            const entry = ADMIN_MODULES[id];
            if (!entry) return null;
            const count = entry.counter ? counters[entry.counter] : null;
            const countLabel =
              count && entry.counter === 'pendingOffices'
                ? t.counterPending(count)
                : count && entry.counter === 'openAlerts'
                  ? t.counterAlerts(count)
                  : undefined;
            return (
              <button
                key={id}
                type="button"
                className={cx('sa-nav-btn', id === moduleId && 'sa-nav-on')}
                aria-current={id === moduleId ? 'page' : undefined}
                title={t.nav[id]}
                onClick={() => nav.go(id)}
              >
                <Icon name={entry.icon} />
                <span className="sa-nav-label">{t.nav[id]}</span>
                {!!count && (
                  <span className="sa-count sa-nav-count" title={countLabel}>
                    <span aria-hidden="true">{fmt.count(count)}</span>
                    <span className="sa-sr-only">{countLabel}</span>
                  </span>
                )}
              </button>
            );
          })}
        </nav>
        <div className="sa-scrim" onClick={() => setMenuOpen(false)} aria-hidden="true" />

        <main id="sa-main" className="sa-work" ref={work} tabIndex={-1}>
          <div className="sa-work-inner">{serverOutdated ? (
              <EmptyState
                icon="fa-cloud-arrow-up"
                title={shellTexts[lang].serverOutdatedTitle}
                text={shellTexts[lang].serverOutdatedText}
              />
            ) : (
              Module && <Module key={moduleId} />
            )}</div>
        </main>

        <div className="sa-notices">
          {notices.map((n) => (
            <div key={n.id} className={cx('sa-notice', n.kind === 'error' && 'sa-notice-error')} role={n.kind === 'error' ? 'alert' : 'status'}>
              <Icon name={n.kind === 'error' ? 'fa-triangle-exclamation' : 'fa-circle-check'} />
              <div className="sa-notice-text">{typeof n.text === 'function' ? n.text(lang) : n.text}</div>
              <button type="button" className="sa-icon-btn" aria-label={t.close} onClick={() => setNotices((list) => list.filter((x) => x.id !== n.id))}>
                <Icon name="fa-xmark" />
              </button>
            </div>
          ))}
        </div>
        <div id={PORTAL_ID} />
      </div>
    </AdminContext.Provider>
  );
}
