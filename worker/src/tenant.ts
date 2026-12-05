// Per-request TENANT CONTEXT — the one place that decides WHOSE data a request
// may touch, and WHICH database it lives in. Dual-mode (Phase 2b):
//
//   • App-token  -> your original office, on the NATIVE D1 binding (env.DB).
//                   Fast and 100% unchanged — your office never leaves this path.
//   • Session    -> the logged-in office (Better Auth), on ITS OWN D1 reached
//                   over the Cloudflare REST API. Resolves ONLY once the office
//                   is ACTIVE and has a database assigned (Phase 2d); until then
//                   a session gets no data access (null -> 401).
//
// Handlers read ctx.db / ctx.tenantId instead of env.DB / env.USER_ID (migrated
// in Phase 2c), so the SAME handler serves your office and any tenant office.

import { createAuth } from './auth';
import { D1HttpDatabase } from './d1http';
import { computeBilling, operatorBilling, type BillingState } from './billing';
import type { Env } from './db';

/** The resolved identity + database a request may read/write. */
export interface Ctx {
  /** Tenant key — bound to the D1 `user_id` column on every query. */
  tenantId: string;
  /** The database this request runs against (native binding or REST client). */
  db: D1Database;
  /** How we resolved: your office ('legacy') vs a logged-in tenant ('tenant'). */
  mode: 'legacy' | 'tenant';
  /** Subscription standing (Phase 4). `blocked` means reads only. */
  billing: BillingState;
  /** The e-mail of the signed-in account (a session only; shown in settings). */
  email?: string;
}

/**
 * Resolve the tenant for a request, or null if it isn't authorized for data.
 * The app-token is checked FIRST, so your office never pays the session lookup.
 */
// A logged-in office's requests each built a Better Auth instance and ran two
// control-database lookups before doing any work — on every 15–30 second poll.
// The answer for one session is remembered for a minute per isolate. A sign-out
// or a suspended office therefore takes effect within a minute, not at once.
const SESSION_CACHE_MS = 60_000;
const sessionCache = new Map<string, { ctx: Ctx; until: number }>();

export async function resolveTenant(
  request: Request,
  env: Env,
): Promise<Ctx | null> {
  // 1) App-token → the original single office, on the native binding.
  const hdr = request.headers.get('Authorization') || '';
  const bearer = hdr.startsWith('Bearer ') ? hdr.slice(7).trim() : '';
  const appTokens = (env.APP_TOKEN || '')
    .split(',')
    .map((t) => t.trim())
    .filter(Boolean);
  if (bearer && appTokens.includes(bearer)) {
    return {
      tenantId: env.USER_ID,
      db: env.DB,
      mode: 'legacy',
      billing: operatorBilling(),
    };
  }

  // 2) Better Auth session → the caller's OWN office, on its own D1 (REST).
  const cacheKey = hdr || request.headers.get('Cookie') ? hdr + '\n' + (request.headers.get('Cookie') || '') : '';
  if (cacheKey) {
    const hit = sessionCache.get(cacheKey);
    if (hit && hit.until > Date.now()) return hit.ctx;
    if (hit) sessionCache.delete(cacheKey);
  }
  const remember = (ctx: Ctx): Ctx => {
    if (cacheKey) {
      if (sessionCache.size > 200) sessionCache.clear();
      sessionCache.set(cacheKey, { ctx, until: Date.now() + SESSION_CACHE_MS });
    }
    return ctx;
  };

  const authResult = await createAuth(env)
    .api.getSession({ headers: request.headers })
    .catch(() => null);
  const userId = authResult?.user?.id;
  const email = String(authResult?.user?.email || '').trim().toLowerCase();
  if (userId) {
    const row = await env.CONTROL_DB.prepare(
      `SELECT t.id AS tenant_id, t.status AS status, t.data_db_name AS data_db,
              t.plan AS plan, t.billing_status AS billing_status,
              t.trial_ends_at AS trial_ends_at, t.paid_until AS paid_until,
              t.price_amount AS price_amount, t.price_currency AS price_currency
         FROM membership m
         JOIN tenant t ON t.id = m.tenant_id
        WHERE m.user_id = ?1
        LIMIT 1`,
    )
      .bind(userId)
      .first<{
        tenant_id: string;
        status: string;
        data_db: string | null;
        plan: string | null;
        billing_status: string | null;
        trial_ends_at: string | null;
        paid_until: string | null;
        price_amount: number | null;
        price_currency: string | null;
      }>();
    if (row?.status === 'active' && row.data_db) {
      // The operator's own office is never billed. It is identified the same way
      // usesDropbox() identifies it — tenant #1's registry id IS env.USER_ID,
      // because the native DB's rows are keyed by that value.
      const billing =
        row.tenant_id === env.USER_ID ? operatorBilling() : computeBilling(row);
      // Fast path: an office whose database IS this Worker's native binding
      // (your original office = tenant #1) uses env.DB directly — no REST hop.
      if (row.data_db === env.NATIVE_DB_ID) {
        return remember({ tenantId: row.tenant_id, db: env.DB, mode: 'tenant', billing, email });
      }
      // Every other office is reached over the D1 REST API.
      if (env.CF_ACCOUNT_ID && env.CF_D1_TOKEN) {
        const db = new D1HttpDatabase({
          accountId: env.CF_ACCOUNT_ID,
          apiToken: env.CF_D1_TOKEN,
          databaseId: row.data_db,
        }) as unknown as D1Database;
        return remember({ tenantId: row.tenant_id, db, mode: 'tenant', billing, email });
      }
    }
  }

  return null;
}
