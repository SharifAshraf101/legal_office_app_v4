// "סנכרון נט" for every office: whose extension is calling.
//
// The browser extension (extensions/netmishpat-ext) carries no office login —
// it sends a token typed once into its settings. The operator office's token
// is the NM_BRIDGE_TOKEN secret, as it always was. Every other office has a
// token of its own, made here the first time its "סנכרון נט" screen is opened
// and shown there to be pasted into the extension.
//
// A token is looked up by its SHA-256 (the control database never has to be
// searched by the token itself); an encrypted copy is kept beside it so the
// office can see its token again when it installs the extension on another
// computer. Making a new token switches the old one off.

import { computeBilling, type TenantBillingRow } from './billing';
import type { Env } from './db';
import { sameToken, type NetOffice } from './netsync';
import { decrypt, encrypt, tenantDb } from './whatsapp';

let ready = false;
async function ensure(env: Env): Promise<void> {
  if (ready) return;
  await env.CONTROL_DB.prepare(
    `CREATE TABLE IF NOT EXISTS netsync_bridge (
       tenant_id TEXT PRIMARY KEY,
       token_hash TEXT NOT NULL UNIQUE,
       token_enc TEXT NOT NULL,
       created_at TEXT NOT NULL,
       last_used_at TEXT
     )`,
  ).run();
  ready = true;
}

async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function newToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(24));
  return 'nm_' + [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
}

async function makeToken(env: Env, tenantId: string): Promise<string> {
  const token = newToken();
  await env.CONTROL_DB.prepare(
    `INSERT INTO netsync_bridge (tenant_id, token_hash, token_enc, created_at)
     VALUES (?1, ?2, ?3, ?4)
     ON CONFLICT(tenant_id) DO UPDATE SET
       token_hash = excluded.token_hash, token_enc = excluded.token_enc,
       created_at = excluded.created_at, last_used_at = NULL`,
  )
    .bind(tenantId, await sha256Hex(token), await encrypt(env, token), new Date().toISOString())
    .run();
  return token;
}

/** GET /api/netmishpat/bridge — the office's own extension token (made on the
 *  first call). The operator office's token is a Worker secret and is never
 *  sent to a screen. */
export async function bridgeInfo(env: Env, tenantId: string): Promise<Record<string, unknown>> {
  if (tenantId === env.USER_ID) return { operator: true, token: '' };
  await ensure(env);
  const row = await env.CONTROL_DB.prepare(
    'SELECT token_enc, created_at, last_used_at FROM netsync_bridge WHERE tenant_id = ?1',
  )
    .bind(tenantId)
    .first<{ token_enc: string; created_at: string; last_used_at: string | null }>();
  if (row) {
    try {
      return { operator: false, token: await decrypt(env, row.token_enc), created_at: row.created_at, last_used_at: row.last_used_at };
    } catch {
      /* the encryption key was replaced: the token cannot be shown, a new one is made */
    }
  }
  return { operator: false, token: await makeToken(env, tenantId), created_at: new Date().toISOString(), last_used_at: null };
}

/** POST /api/netmishpat/bridge — a new token; the old one stops working. */
export async function bridgeRenew(env: Env, tenantId: string): Promise<{ status: number; body: Record<string, unknown> }> {
  if (tenantId === env.USER_ID) return { status: 400, body: { error: 'operator_token_is_a_secret' } };
  await ensure(env);
  return { status: 200, body: { operator: false, token: await makeToken(env, tenantId), last_used_at: null } };
}

export type BridgeAuth = { office: NetOffice } | { error: number };

/** The office behind the token an extension sent. 401: no such token.
 *  402: the office's subscription lapsed (it reads, it does not write).
 *  403: the office is not active. */
export async function bridgeOffice(request: Request, env: Env): Promise<BridgeAuth> {
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '').trim();
  if (!token) return { error: 401 };
  if (env.NM_BRIDGE_TOKEN && sameToken(token, env.NM_BRIDGE_TOKEN)) {
    return { office: { tenantId: env.USER_ID, db: env.DB } };
  }
  await ensure(env);
  const row = await env.CONTROL_DB.prepare('SELECT tenant_id FROM netsync_bridge WHERE token_hash = ?1')
    .bind(await sha256Hex(token))
    .first<{ tenant_id: string }>();
  if (!row) return { error: 401 };
  const db = await tenantDb(env, row.tenant_id);
  if (!db) return { error: 403 };
  const bill = await env.CONTROL_DB.prepare(
    'SELECT plan, billing_status, trial_ends_at, paid_until, price_amount, price_currency FROM tenant WHERE id = ?1',
  )
    .bind(row.tenant_id)
    .first<TenantBillingRow>();
  if (!bill || computeBilling(bill).blocked) return { error: 402 };
  // when the extension last reached the system — shown on the office's screen
  await env.CONTROL_DB.prepare('UPDATE netsync_bridge SET last_used_at = ?1 WHERE tenant_id = ?2')
    .bind(new Date().toISOString(), row.tenant_id)
    .run();
  return { office: { tenantId: row.tenant_id, db } };
}
