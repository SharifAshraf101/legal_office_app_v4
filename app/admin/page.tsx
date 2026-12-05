'use client';

// The operator's Super Admin Control Center. Deliberately NOT part of the office app: it lives at
// /admin and talks straight to the Worker's /api/admin/* endpoints.
//
// This page is only the gate; the console itself is components/admin/AdminShell.
// Two ways in, as before:
//  - the system owner's own signed-in session (the dashboard button next to Settings) — the Worker
//    accepts that login only; any other signed-in office gets "no access";
//  - the ADMIN_TOKEN typed once and kept in this browser's localStorage (never in the bundle).
// A stored admin token wins over the session. Every request carries `Authorization: Bearer`.
// On a 401: with the session -> "no access"; with a typed token -> the token is forgotten and the
// gate says it was wrong.

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import type { Lang } from '@/types';
import { OFFICE_ADMIN_TOKEN_KEY, getOfficeToken } from '@/lib/officeToken';
import { LS } from '@/lib/storage';
import { AdminApiError, createAdminApi } from '@/lib/admin/api';
import { langDir, toAdminLang } from '@/lib/admin/format';
import { commonTexts } from '@/lib/admin/i18n/common';
import AdminShell, { LangSwitch } from '@/components/admin/AdminShell';
import './admin.css';

export default function AdminPage() {
  const router = useRouter();
  // Interface language: plain state at the root, so changing it re-renders the texts and the
  // direction in place. Kept under the app's own key.
  const [lang, setLang] = useState<Lang>('he');
  const t = commonTexts[lang];
  const dir = langDir(lang);
  const [token, setToken] = useState('');
  // true = signed in through the app (the owner's own session), not the token.
  const [viaSession, setViaSession] = useState(false);
  // A signed-in account that is NOT the system owner: no prompt, no data.
  const [denied, setDenied] = useState(false);
  const [tokenInput, setTokenInput] = useState('');
  const [authError, setAuthError] = useState(false);
  // The token was accepted by the Worker (or the Worker could not be asked — the console then
  // shows its own error states).
  const [verified, setVerified] = useState(false);
  const [started, setStarted] = useState(false);

  useEffect(() => {
    try {
      setLang(toAdminLang(localStorage.getItem(LS.LANG)));
    } catch {
      /* ignore */
    }
    try {
      const stored = localStorage.getItem(OFFICE_ADMIN_TOKEN_KEY) || '';
      if (stored) {
        setToken(stored);
      } else if (getOfficeToken()) {
        setViaSession(true);
        setToken(getOfficeToken());
      }
    } catch {
      /* ignore */
    }
    setStarted(true);
  }, []);

  // The document follows the page's language while the page is shown.
  useEffect(() => {
    document.documentElement.lang = lang;
    document.documentElement.dir = langDir(lang);
  }, [lang]);

  const changeLang = useCallback((next: Lang) => {
    setLang(next);
    try {
      localStorage.setItem(LS.LANG, next);
    } catch {
      /* ignore */
    }
  }, []);

  const forget = useCallback(() => {
    try {
      localStorage.removeItem(OFFICE_ADMIN_TOKEN_KEY);
    } catch {
      /* ignore */
    }
    setToken('');
    setTokenInput('');
    setVerified(false);
  }, []);

  const onUnauthorized = useCallback(() => {
    if (viaSession) {
      setDenied(true);
      return;
    }
    forget();
    setAuthError(true);
  }, [viaSession, forget]);

  // Ask the Worker once whether this token opens the console, before showing it.
  useEffect(() => {
    if (!token || verified) return;
    let live = true;
    createAdminApi({ token })
      .offices({ limit: 1 })
      .then(() => live && setVerified(true))
      .catch((err: unknown) => {
        if (!live) return;
        if (err instanceof AdminApiError && err.status === 401) onUnauthorized();
        else setVerified(true);
      });
    return () => {
      live = false;
    };
  }, [token, verified, onUnauthorized]);

  const enter = () => {
    const typed = tokenInput.trim();
    if (!typed) return;
    setAuthError(false);
    try {
      localStorage.setItem(OFFICE_ADMIN_TOKEN_KEY, typed);
    } catch {
      /* ignore */
    }
    setToken(typed);
  };

  const gate = (content: React.ReactNode) => (
    <div className="sa-root sa-gate" dir={dir} lang={lang}>
      <div className="sa-gate-box">
        <div className="sa-gate-lang">
          <LangSwitch lang={lang} onChange={changeLang} label={t.languageLabel} />
        </div>
        {content}
      </div>
    </div>
  );

  // ---- No access (signed in, but not the system owner) ----------------------
  if (denied) {
    return gate(
      <div className="sa-gate-card">
        <i className="fa-solid fa-lock sa-icon" aria-hidden="true" />
        <h1 className="sa-gate-title">{t.noAccessTitle}</h1>
        <p className="sa-gate-sub">{t.noAccessBody}</p>
        <button type="button" className="sa-btn" onClick={() => router.push('/')}>
          {t.backToApp}
        </button>
      </div>,
    );
  }

  // ---- Token gate -------------------------------------------------------------
  if (!token) {
    if (!started) return <div className="sa-root sa-gate" dir={dir} lang={lang} />;
    return gate(
      <form
        className="sa-gate-card"
        onSubmit={(e) => {
          e.preventDefault();
          enter();
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img className="sa-gate-logo" src="/icons/app-icon-512.png?v=3" alt="" width={60} height={60} />
        <h1 className="sa-gate-title">{t.appTitle}</h1>
        <p className="sa-gate-sub">{t.gateSubtitle}</p>
        <input
          type="password"
          dir="ltr"
          className="sa-input"
          value={tokenInput}
          placeholder={t.tokenPlaceholder}
          aria-label={t.tokenAria}
          autoComplete="off"
          onChange={(e) => setTokenInput(e.target.value)}
        />
        {authError && (
          <div className="sa-gate-error" role="alert">
            {t.badToken}
          </div>
        )}
        <button type="submit" className="sa-btn sa-btn-primary">
          {t.signIn}
        </button>
      </form>,
    );
  }

  // ---- Checking the token -------------------------------------------------------
  if (!verified) {
    return gate(
      <div className="sa-gate-card" role="status">
        <i className="fa-solid fa-rotate sa-icon sa-spin" aria-hidden="true" />
        <p className="sa-gate-sub">{t.checkingAccess}</p>
      </div>,
    );
  }

  // ---- Console --------------------------------------------------------------------
  return (
    <AdminShell
      token={token}
      lang={lang}
      onLang={changeLang}
      onUnauthorized={onUnauthorized}
      onSignOut={viaSession ? undefined : forget}
      onBackToApp={() => router.push('/')}
    />
  );
}
