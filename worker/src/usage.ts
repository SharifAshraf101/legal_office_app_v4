// What each office spends on the model: every call the Worker makes to the
// Anthropic API is counted against the office it was made for.
//
// The count is kept per office, day, feature and model in the CONTROL database
// (calls and tokens — the figures the API itself reports with every answer).
// Money is worked out when the figures are read, from the per-model prices the
// operator enters in the admin console: prices change, the counts do not.
//
// How a call finds its office: each request (and each queued document job) runs
// inside a scope that carries the office and the feature; the two places that
// talk to the API (callAnthropicWithRetry and anthropicFetch) read it. Nothing
// has to be passed down through the handlers.
//
// Not counted here, because the Worker does not make these calls: the client
// bot and the summary fallback (the Next app), speech-to-text (Workers AI),
// the operator's make.com scenarios, and Adam (the lawyer's own subscription).

import { AsyncLocalStorage } from 'node:async_hooks';
import type { Env } from './db';
import { aiGate } from './admin/quota';

type Scope = { env: Env; tenantId: string; feature: string };
const scope = new AsyncLocalStorage<Scope>();

/** Run a request / a job with a usage scope. The office is filled in once it
 *  is known (setUsageTenant), or given here when it already is. */
export function withUsageScope<T>(env: Env, feature: string, fn: () => T, tenantId = ''): T {
  return scope.run({ env, tenantId, feature }, fn);
}

export function setUsageTenant(tenantId: string): void {
  const s = scope.getStore();
  if (s) s.tenantId = tenantId;
}

let ready = false;
async function ensure(env: Env): Promise<void> {
  if (ready) return;
  await env.CONTROL_DB.batch([
    env.CONTROL_DB.prepare(
      `CREATE TABLE IF NOT EXISTS ai_usage (
         tenant_id TEXT NOT NULL,
         day TEXT NOT NULL,
         feature TEXT NOT NULL,
         model TEXT NOT NULL,
         calls INTEGER NOT NULL DEFAULT 0,
         input_tokens INTEGER NOT NULL DEFAULT 0,
         output_tokens INTEGER NOT NULL DEFAULT 0,
         cache_read_tokens INTEGER NOT NULL DEFAULT 0,
         cache_write_tokens INTEGER NOT NULL DEFAULT 0,
         PRIMARY KEY (tenant_id, day, feature, model)
       )`,
    ),
    env.CONTROL_DB.prepare(
      `CREATE TABLE IF NOT EXISTS ai_price (
         model TEXT PRIMARY KEY,
         input_usd REAL NOT NULL DEFAULT 0,
         output_usd REAL NOT NULL DEFAULT 0,
         updated_at TEXT NOT NULL
       )`,
    ),
  ]);
  ready = true;
}

/** The office's calendar day (Israel), as the usage is grouped. */
function officeDay(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
}

type ApiUsage = {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
};

/**
 * Count one answered call. Reads a COPY of the answer, so the caller still
 * reads the original; never throws and never changes the answer — a failure to
 * count must not cost the office its result.
 */
export async function meterAnthropic(response: Response | null): Promise<void> {
  const s = scope.getStore();
  if (!s || !response || !response.ok) return;
  try {
    const data = (await response.clone().json()) as { model?: string; usage?: ApiUsage };
    const u = data?.usage;
    if (!u) return;
    // The bridges (e-mail filing, net sync) write to the operator's office and
    // carry no office session.
    const tenantId =
      s.tenantId ||
      (s.feature.startsWith('/api/mail/') || s.feature.startsWith('/api/netmishpat/') ? s.env.USER_ID : 'unknown');
    await ensure(s.env);
    await s.env.CONTROL_DB.prepare(
      `INSERT INTO ai_usage (tenant_id, day, feature, model, calls, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens)
       VALUES (?1, ?2, ?3, ?4, 1, ?5, ?6, ?7, ?8)
       ON CONFLICT(tenant_id, day, feature, model) DO UPDATE SET
         calls = calls + 1,
         input_tokens = input_tokens + excluded.input_tokens,
         output_tokens = output_tokens + excluded.output_tokens,
         cache_read_tokens = cache_read_tokens + excluded.cache_read_tokens,
         cache_write_tokens = cache_write_tokens + excluded.cache_write_tokens`,
    )
      .bind(
        tenantId,
        officeDay(),
        s.feature.slice(0, 80),
        String(data.model || 'unknown').slice(0, 80),
        Number(u.input_tokens) || 0,
        Number(u.output_tokens) || 0,
        Number(u.cache_read_input_tokens) || 0,
        Number(u.cache_creation_input_tokens) || 0,
      )
      .run();
  } catch (e) {
    console.warn('[usage] could not count a model call', e);
  }
}

/** How many calls were counted today for one office and one feature — for a
 *  feature that keeps a daily ceiling. Unknown reads as none. */
export async function usageCallsToday(env: Env, tenantId: string, feature: string): Promise<number> {
  try {
    await ensure(env);
    const row = await env.CONTROL_DB.prepare(
      'SELECT SUM(calls) AS n FROM ai_usage WHERE tenant_id = ?1 AND day = ?2 AND feature = ?3',
    )
      .bind(tenantId, officeDay(), feature)
      .first<{ n: number | null }>();
    return Number(row?.n) || 0;
  } catch {
    return 0;
  }
}

/**
 * The office's AI allowance, asked before a model call is made for it
 * (worker/src/admin/quota.ts): null to go ahead, or the answer to give INSTEAD
 * of calling the model — HTTP 402 `ai_quota_exceeded` or 503 `ai_unavailable`,
 * with a JSON body. It reads as a failed model call (not ok), so every caller
 * treats it as it already treats one: a background job skips its AI step, a
 * handler reports that no answer could be written. Calls made outside a usage
 * scope, for the operator's office or for no known office are never refused.
 */
export async function aiRefusal(): Promise<Response | null> {
  const s = scope.getStore();
  if (!s || !s.tenantId) return null;
  const stop = await aiGate(s.env, s.tenantId);
  if (!stop) return null;
  console.warn('[ai-quota] model call refused', s.tenantId, s.feature, stop.status, stop.body.error);
  return new Response(JSON.stringify(stop.body), {
    status: stop.status,
    headers: { 'content-type': 'application/json', 'x-ai-refused': '1' },
  });
}

/** A direct call to the Messages API, counted like the others. */
export async function anthropicFetch(init: RequestInit): Promise<Response> {
  const refused = await aiRefusal();
  if (refused) return refused;
  const response = await fetch('https://api.anthropic.com/v1/messages', init);
  await meterAnthropic(response);
  return response;
}

/** GET /api/admin/usage?month=YYYY-MM — per office and model, plus the prices. */
export async function usageReport(env: Env, month: string): Promise<{ month: string; rows: unknown[]; prices: unknown[] }> {
  await ensure(env);
  const m = /^\d{4}-\d{2}$/.test(month) ? month : officeDay().slice(0, 7);
  const rows = await env.CONTROL_DB.prepare(
    `SELECT tenant_id, model,
            SUM(calls) AS calls,
            SUM(input_tokens) AS input_tokens,
            SUM(output_tokens) AS output_tokens,
            SUM(cache_read_tokens) AS cache_read_tokens,
            SUM(cache_write_tokens) AS cache_write_tokens
       FROM ai_usage
      WHERE day LIKE ?1
      GROUP BY tenant_id, model`,
  )
    .bind(m + '-%')
    .all();
  const prices = await env.CONTROL_DB.prepare('SELECT model, input_usd, output_usd, updated_at FROM ai_price').all();
  return { month: m, rows: rows.results ?? [], prices: prices.results ?? [] };
}

/** POST /api/admin/usage-prices — `{ model, input_usd, output_usd }`, USD per million tokens. */
export async function setUsagePrice(
  env: Env,
  body: { model?: unknown; input_usd?: unknown; output_usd?: unknown },
): Promise<{ status: number; body: unknown }> {
  const model = String(body?.model || '').trim().slice(0, 80);
  const input = Number(body?.input_usd);
  const output = Number(body?.output_usd);
  if (!model || !Number.isFinite(input) || !Number.isFinite(output) || input < 0 || output < 0) {
    return { status: 400, body: { error: 'model, input_usd and output_usd required' } };
  }
  await ensure(env);
  await env.CONTROL_DB.prepare(
    `INSERT INTO ai_price (model, input_usd, output_usd, updated_at) VALUES (?1, ?2, ?3, ?4)
     ON CONFLICT(model) DO UPDATE SET input_usd = excluded.input_usd, output_usd = excluded.output_usd, updated_at = excluded.updated_at`,
  )
    .bind(model, input, output, new Date().toISOString())
    .run();
  return { status: 200, body: { ok: true } };
}
