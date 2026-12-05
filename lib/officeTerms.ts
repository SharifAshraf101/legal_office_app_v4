'use client';

// Whether this office's account accepted the terms of use and the privacy
// policy in force, and the request that records its acceptance. The Worker
// keeps the record (worker/src/terms.ts); the texts are lib/legalTexts.ts.

import { TERMS_VERSION } from './legalTexts';
import { officeAuthHeader } from './officeToken';

const WORKER_URL = process.env.NEXT_PUBLIC_WORKER_URL || '';

/** true / false as the Worker answered; null when it could not be asked (no
 *  connection, no session) — the app is then not held back. */
export async function termsAccepted(): Promise<boolean | null> {
  try {
    const res = await fetch(WORKER_URL + '/api/terms', { headers: officeAuthHeader(), cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as { accepted?: boolean };
    return data.accepted === true;
  } catch {
    return null;
  }
}

/** Records the acceptance of the texts this page holds.
 *  'stale' = the texts were replaced since this page was loaded. */
export async function acceptTerms(): Promise<'ok' | 'stale' | 'failed'> {
  try {
    const res = await fetch(WORKER_URL + '/api/terms/accept', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...officeAuthHeader() },
      body: JSON.stringify({ version: TERMS_VERSION }),
    });
    if (res.ok) return 'ok';
    return res.status === 409 ? 'stale' : 'failed';
  } catch {
    return 'failed';
  }
}
