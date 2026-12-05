'use client';

// The "not a robot" check on opening a new office (Cloudflare Turnstile).
//
// It usually runs unseen; a suspicious visitor gets a box to tick. When it
// passes it hands back a one-time token, which is sent with the sign-up
// request and checked by the Worker (worker/src/guard.ts) — the check on this
// side alone would stop nobody, a program does not load the page at all.
//
// The site key is public (it is in the page of every site that uses the
// service). The secret key is a Worker secret (TURNSTILE_SECRET_KEY) and is
// not in this repository. With no site key set, nothing is rendered and the
// Worker, having no secret, asks for no token.

import { useEffect, useRef } from 'react';
import type { Lang } from '@/types';

/** The public key of the system's widget ('' = the check is off). */
export const ROBOT_CHECK_SITE_KEY = '0x4AAAAAAGgyce_cv5_E3wnh';
/** The request header the token travels in. */
export const ROBOT_CHECK_HEADER = 'X-Turnstile-Token';

const SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';

type TurnstileApi = {
  render: (el: HTMLElement, options: Record<string, unknown>) => string;
  remove: (id: string) => void;
};

let loading: Promise<TurnstileApi | null> | null = null;
function load(): Promise<TurnstileApi | null> {
  const ready = () => (window as unknown as { turnstile?: TurnstileApi }).turnstile || null;
  if (ready()) return Promise.resolve(ready());
  if (!loading) {
    loading = new Promise((resolve) => {
      const script = document.createElement('script');
      script.src = SCRIPT_URL;
      script.async = true;
      script.onload = () => resolve(ready());
      script.onerror = () => {
        loading = null; // the next visit to the form tries again
        resolve(null);
      };
      document.head.appendChild(script);
    });
  }
  return loading;
}

/**
 * Renders the check and reports its token ('' while there is none: not yet
 * passed, expired, or failed). Change `round` to ask for a new token — one
 * token is good for one request.
 */
export function RobotCheck({
  lang,
  round,
  onToken,
}: {
  lang: Lang;
  round: number;
  onToken: (token: string) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const report = useRef(onToken);
  report.current = onToken;

  useEffect(() => {
    if (!ROBOT_CHECK_SITE_KEY) return;
    let alive = true;
    let widget = '';
    let api: TurnstileApi | null = null;
    report.current('');
    load().then((loaded) => {
      if (!alive || !loaded || !box.current) return;
      api = loaded;
      widget = loaded.render(box.current, {
        sitekey: ROBOT_CHECK_SITE_KEY,
        language: lang,
        action: 'signup',
        callback: (token: string) => report.current(token),
        'expired-callback': () => report.current(''),
        'error-callback': () => report.current(''),
      });
    });
    return () => {
      alive = false;
      if (api && widget) {
        try {
          api.remove(widget);
        } catch {
          /* already gone */
        }
      }
    };
  }, [lang, round]);

  if (!ROBOT_CHECK_SITE_KEY) return null;
  return <div ref={box} style={{ display: 'flex', justifyContent: 'center', minHeight: 65 }} />;
}
