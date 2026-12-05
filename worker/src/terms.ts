// The record that an office's account accepted the terms of use and the
// privacy policy (the texts are the app's: lib/legalTexts.ts, shown at /terms
// and /privacy).
//
// One row per account and version of the texts, in the control database: who,
// which version, when, and from where. A row is never changed or removed — it
// is the evidence of the acceptance. When the texts change, TERMS_VERSION here
// and in lib/legalTexts.ts is changed TOGETHER, and every office is asked again
// the next time it opens the app.
//
// The operator's own office provides the service and is not asked.

import { createAuth } from './auth';
import type { Env } from './db';

/** The version of the texts in force. Keep the same as lib/legalTexts.ts. */
export const TERMS_VERSION = '2026-12-05';

let ready = false;
async function ensure(env: Env): Promise<void> {
  if (ready) return;
  await env.CONTROL_DB.prepare(
    `CREATE TABLE IF NOT EXISTS terms_acceptance (
       user_id TEXT NOT NULL,
       version TEXT NOT NULL,
       tenant_id TEXT NOT NULL DEFAULT '',
       email TEXT NOT NULL DEFAULT '',
       accepted_at TEXT NOT NULL,
       address TEXT NOT NULL DEFAULT '',
       user_agent TEXT NOT NULL DEFAULT '',
       PRIMARY KEY (user_id, version)
     )`,
  ).run();
  ready = true;
}

type Who = { userId: string; email: string; tenantId: string; exempt: boolean };

/** The account behind a request, or null when it carries no valid session. */
async function who(request: Request, env: Env): Promise<Who | null> {
  // The operator office's original app token: no account, never asked.
  const hdr = request.headers.get('Authorization') || '';
  const bearer = hdr.startsWith('Bearer ') ? hdr.slice(7).trim() : '';
  const appTokens = (env.APP_TOKEN || '').split(',').map((t) => t.trim()).filter(Boolean);
  if (bearer && appTokens.includes(bearer)) {
    return { userId: '', email: '', tenantId: env.USER_ID, exempt: true };
  }
  const session = await createAuth(env)
    .api.getSession({ headers: request.headers })
    .catch(() => null);
  const userId = session?.user?.id;
  if (!userId) return null;
  const row = await env.CONTROL_DB.prepare('SELECT tenant_id FROM membership WHERE user_id = ?1 LIMIT 1')
    .bind(userId)
    .first<{ tenant_id: string }>();
  const tenantId = row?.tenant_id || '';
  return {
    userId,
    email: String(session?.user?.email || '').trim().toLowerCase(),
    tenantId,
    exempt: !!tenantId && tenantId === env.USER_ID,
  };
}

// An acceptance never goes away, so a "yes" is remembered for the isolate's
// life; a "no" is always asked again.
const accepted = new Set<string>();

/** GET /api/terms — the version in force and whether this account accepted it. */
export async function termsStatus(request: Request, env: Env): Promise<{ status: number; body: unknown }> {
  const w = await who(request, env);
  if (!w) return { status: 401, body: { error: 'unauthorized' } };
  if (w.exempt) return { status: 200, body: { version: TERMS_VERSION, accepted: true } };
  const key = w.userId + '|' + TERMS_VERSION;
  if (!accepted.has(key)) {
    await ensure(env);
    const row = await env.CONTROL_DB.prepare(
      'SELECT accepted_at FROM terms_acceptance WHERE user_id = ?1 AND version = ?2',
    )
      .bind(w.userId, TERMS_VERSION)
      .first<{ accepted_at: string }>();
    if (!row) return { status: 200, body: { version: TERMS_VERSION, accepted: false } };
    accepted.add(key);
  }
  return { status: 200, body: { version: TERMS_VERSION, accepted: true } };
}

/** POST /api/terms/accept — `{ version }`: the version of the texts the account
 *  was shown. Recorded only when it is the version in force. */
export async function acceptTerms(
  request: Request,
  env: Env,
  body: { version?: unknown },
): Promise<{ status: number; body: unknown }> {
  const w = await who(request, env);
  if (!w) return { status: 401, body: { error: 'unauthorized' } };
  if (w.exempt) return { status: 200, body: { version: TERMS_VERSION, accepted: true } };
  const shown = String(body?.version || '').trim();
  if (shown !== TERMS_VERSION) {
    // the page holds older texts: it reloads and shows the ones in force
    return { status: 409, body: { error: 'version_mismatch', version: TERMS_VERSION } };
  }
  await ensure(env);
  await env.CONTROL_DB.prepare(
    `INSERT OR IGNORE INTO terms_acceptance (user_id, version, tenant_id, email, accepted_at, address, user_agent)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)`,
  )
    .bind(
      w.userId,
      TERMS_VERSION,
      w.tenantId,
      w.email,
      new Date().toISOString(),
      (request.headers.get('CF-Connecting-IP') || '').slice(0, 64),
      (request.headers.get('User-Agent') || '').slice(0, 300),
    )
    .run();
  accepted.add(w.userId + '|' + TERMS_VERSION);
  return { status: 200, body: { version: TERMS_VERSION, accepted: true } };
}
