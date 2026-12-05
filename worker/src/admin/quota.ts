// The AI allowance of an office, checked on the server before a model call is
// made for it (usage.ts calls aiGate from the two places that talk to the API;
// the router calls it for the app's AI endpoints so that they answer with the
// refusal itself).
//
// Who is never limited: the operator's own office, and a call that belongs to
// no known office.
//
// What can refuse a call:
//   • the emergency switch (`ai_emergency_off`) — every office but the
//     operator's, HTTP 503;
//   • a monthly budget that is used up, when the office's plan says 'block' —
//     HTTP 402. The budget is the office's own (`tenant.ai_budget_usd`) or,
//     without one, its plan's. With plan policy 'allow' the call goes ahead and
//     only the admin console's alert reports it.
//
// With no budget set anywhere and the switch off — the state this ships in —
// nothing is refused and nothing changes for any office.
//
// The model asked for is never changed here.
//
// LIMITATION, stated plainly: the check compares the budget with the usage
// already RECORDED this month (Israel calendar). Calls that are running at the
// same moment are not yet recorded, so together they can pass the budget by
// their own cost; there is no step that reserves budget before a call. Usage
// of a model that has no price counts as nothing. And the answer is remembered
// per office for a minute in each isolate, so a change of budget, plan or the
// switch takes up to a minute to be obeyed everywhere.

import type { Env } from '../db';
import { israelDay, monthFirstDay } from './dates';
import { costUsd, indexPrices, priceOn, priceVersionsStatement, type PriceVersion } from './pricing';
import { ensureAdminSchema } from './schema';

export type Refusal = { status: number; body: Record<string, unknown> };

type State = { until: number; refusal: Refusal | null };

const REMEMBER_MS = 60_000;
const remembered = new Map<string, State>();

/** Forget what was worked out — after the operator changed a budget, a plan, a
 *  price or the switch. Other isolates catch up within the minute. */
export function clearAiGateCache(): void {
  remembered.clear();
}

/** The office's budget in force: its own, else its plan's, else none. */
export function effectiveBudget(officeBudget: unknown, planBudget: unknown): number | null {
  for (const v of [officeBudget, planBudget]) {
    if (v !== null && v !== undefined && Number.isFinite(Number(v))) return Number(v);
  }
  return null;
}

async function work(env: Env, tenantId: string): Promise<Refusal | null> {
  await ensureAdminSchema(env);
  const monthStart = monthFirstDay(israelDay());
  const [sw, office, usage, versions] = await env.CONTROL_DB.batch<Record<string, unknown>>([
    env.CONTROL_DB.prepare("SELECT value FROM admin_setting WHERE key = 'ai_emergency_off'"),
    // An office that was given no plan is on 'standard' (what every office has
    // been on until now).
    env.CONTROL_DB.prepare(
      `SELECT t.ai_budget_usd AS office_budget, p.ai_budget_usd AS plan_budget, p.overage_policy AS policy
         FROM tenant t LEFT JOIN plan p ON p.id = COALESCE(t.plan_id, 'standard')
        WHERE t.id = ?1`,
    ).bind(tenantId),
    env.CONTROL_DB.prepare(
      `SELECT day, model,
              SUM(calls) AS calls,
              SUM(input_tokens) AS input_tokens,
              SUM(output_tokens) AS output_tokens,
              SUM(cache_read_tokens) AS cache_read_tokens,
              SUM(cache_write_tokens) AS cache_write_tokens
         FROM ai_usage
        WHERE tenant_id = ?1 AND day >= ?2
        GROUP BY day, model`,
    ).bind(tenantId, monthStart),
    priceVersionsStatement(env),
  ]);

  const row = office!.results?.[0];
  if (!row) return null; // not an office this system knows: never limited

  if (String(sw!.results?.[0]?.value ?? '') === 'true') {
    return { status: 503, body: { error: 'ai_unavailable' } };
  }

  const budget = effectiveBudget(row.office_budget, row.plan_budget);
  if (budget === null) return null;

  const idx = indexPrices((versions!.results ?? []) as unknown as PriceVersion[]);
  let used = 0;
  for (const u of usage!.results ?? []) {
    const v = priceOn(idx, String(u.model), String(u.day));
    if (!v) continue;
    used += costUsd(
      {
        calls: Number(u.calls) || 0,
        input_tokens: Number(u.input_tokens) || 0,
        output_tokens: Number(u.output_tokens) || 0,
        cache_read_tokens: Number(u.cache_read_tokens) || 0,
        cache_write_tokens: Number(u.cache_write_tokens) || 0,
      },
      v,
    );
  }
  if (used >= budget && String(row.policy || 'allow') === 'block') {
    return {
      status: 402,
      body: {
        error: 'ai_quota_exceeded',
        budget_usd: budget,
        used_usd: Math.round(used * 1e6) / 1e6,
      },
    };
  }
  return null;
}

/**
 * Whether a model call for this office must be refused now: the refusal (HTTP
 * status and JSON body), or null to go ahead. Never throws — if the check
 * itself fails, the call goes ahead: an office must not lose its AI because the
 * control database could not be read.
 */
export async function aiGate(env: Env, tenantId: string): Promise<Refusal | null> {
  if (!tenantId || tenantId === 'unknown' || tenantId === env.USER_ID) return null;
  const now = Date.now();
  const hit = remembered.get(tenantId);
  if (hit && hit.until > now) return hit.refusal;
  try {
    const refusal = await work(env, tenantId);
    if (remembered.size > 500) remembered.clear();
    remembered.set(tenantId, { until: now + REMEMBER_MS, refusal });
    return refusal;
  } catch (e) {
    console.warn('[ai-quota] the check could not be made; the call goes ahead', e);
    return null;
  }
}
