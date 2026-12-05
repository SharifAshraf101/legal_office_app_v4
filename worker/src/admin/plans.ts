// The plans the operator offers. A plan is a description — its price, how many
// users it covers, its monthly AI allowance and what happens past it. Nothing
// here bills anyone: an office's own price stays `tenant.price_amount`, which a
// plan changes only when the operator assigns it with "apply the plan's price".
//
// An office that was given no plan (`tenant.plan_id` NULL — every office that
// existed before plans did) is on 'standard'.
//
// A plan is never deleted; one that is no longer offered is archived.

import type { Env } from '../db';
import { reasonOf, writeAudit, type Result } from './audit';
import { clearAiGateCache } from './quota';

export type Plan = {
  id: string;
  name_he: string;
  name_ar: string;
  name_en: string;
  description: string;
  monthly_price: number;
  annual_price: number;
  currency: string;
  included_users: number;
  max_users: number | null;
  ai_budget_usd: number | null;
  overage_policy: 'block' | 'allow';
  status: 'active' | 'inactive' | 'archived';
  created_at: string;
  updated_at: string;
};

export const DEFAULT_PLAN_ID = 'standard';

export async function loadPlans(env: Env): Promise<Map<string, Plan>> {
  const rs = await env.CONTROL_DB.prepare('SELECT * FROM plan ORDER BY created_at ASC').all<Plan>();
  return new Map((rs.results ?? []).map((p) => [p.id, p]));
}

/** The plan an office is on: the one assigned, else 'standard' — null when
 *  that plan does not exist. */
export function planOf(plans: Map<string, Plan>, planId: string | null | undefined): Plan | null {
  return plans.get(planId || DEFAULT_PLAN_ID) || null;
}

/** GET /api/admin/plans */
export async function listPlans(env: Env): Promise<Result> {
  const [plans, counts] = await Promise.all([
    loadPlans(env),
    env.CONTROL_DB.prepare(
      `SELECT COALESCE(plan_id, '${DEFAULT_PLAN_ID}') AS plan_id, COUNT(*) AS n
         FROM tenant WHERE archived_at IS NULL AND id != ?1
        GROUP BY COALESCE(plan_id, '${DEFAULT_PLAN_ID}')`,
    )
      .bind(env.USER_ID)
      .all<{ plan_id: string; n: number }>(),
  ]);
  const n = new Map((counts.results ?? []).map((c) => [c.plan_id, Number(c.n) || 0]));
  return {
    status: 200,
    body: {
      plans: [...plans.values()].map((p) => ({ ...p, offices_count: n.get(p.id) || 0 })),
      default_plan_id: DEFAULT_PLAN_ID,
    },
  };
}

type PlanBody = {
  id?: unknown;
  nameHe?: unknown;
  nameAr?: unknown;
  nameEn?: unknown;
  description?: unknown;
  monthlyPrice?: unknown;
  annualPrice?: unknown;
  currency?: unknown;
  includedUsers?: unknown;
  maxUsers?: unknown;
  aiBudgetUsd?: unknown;
  overagePolicy?: unknown;
  status?: unknown;
  reason?: unknown;
};

const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);
/** A whole number of agorot / users, not negative — or undefined when it is not one. */
const whole = (v: unknown): number | undefined =>
  typeof v === 'number' && Number.isInteger(v) && v >= 0 && v <= 1_000_000_000 ? v : undefined;

/** POST /api/admin/plan — creates the plan when `id` is new (or absent), else
 *  changes the fields that were sent. */
export async function savePlan(env: Env, request: Request, body: PlanBody): Promise<Result> {
  const bad = (field: string): Result => ({ status: 400, body: { error: 'bad_field', field } });
  const given = (k: keyof PlanBody) => body?.[k] !== undefined;

  let id = text(body?.id, 40).toLowerCase();
  if (id && !/^[a-z0-9][a-z0-9_-]{1,39}$/.test(id)) return bad('id');
  const existing = id
    ? await env.CONTROL_DB.prepare('SELECT * FROM plan WHERE id = ?1').bind(id).first<Plan>()
    : null;

  // Read every field that was sent; a field that was not sent keeps its value
  // (or, for a new plan, takes its default).
  const next: Partial<Plan> = {};
  if (given('nameHe')) next.name_he = text(body.nameHe, 80);
  if (given('nameAr')) next.name_ar = text(body.nameAr, 80);
  if (given('nameEn')) next.name_en = text(body.nameEn, 80);
  if (given('description')) next.description = text(body.description, 1000);
  if (given('monthlyPrice')) {
    const n = whole(body.monthlyPrice);
    if (n === undefined) return bad('monthlyPrice');
    next.monthly_price = n;
  }
  if (given('annualPrice')) {
    const n = whole(body.annualPrice);
    if (n === undefined) return bad('annualPrice');
    next.annual_price = n;
  }
  if (given('currency')) {
    const c = text(body.currency, 3).toUpperCase();
    if (!/^[A-Z]{3}$/.test(c)) return bad('currency');
    next.currency = c;
  }
  if (given('includedUsers')) {
    const n = whole(body.includedUsers);
    if (n === undefined || n < 1) return bad('includedUsers');
    next.included_users = n;
  }
  if (given('maxUsers')) {
    if (body.maxUsers === null) next.max_users = null;
    else {
      const n = whole(body.maxUsers);
      if (n === undefined || n < 1) return bad('maxUsers');
      next.max_users = n;
    }
  }
  if (given('aiBudgetUsd')) {
    if (body.aiBudgetUsd === null) next.ai_budget_usd = null;
    else {
      const n = body.aiBudgetUsd;
      if (typeof n !== 'number' || !Number.isFinite(n) || n < 0) return bad('aiBudgetUsd');
      next.ai_budget_usd = n;
    }
  }
  if (given('overagePolicy')) {
    if (body.overagePolicy !== 'block' && body.overagePolicy !== 'allow') return bad('overagePolicy');
    next.overage_policy = body.overagePolicy;
  }
  if (given('status')) {
    if (body.status !== 'active' && body.status !== 'inactive' && body.status !== 'archived') return bad('status');
    next.status = body.status;
  }

  const now = new Date().toISOString();
  const reason = reasonOf(body?.reason);

  if (!existing) {
    if (!next.name_he && !next.name_ar && !next.name_en) return bad('nameHe');
    if (next.monthly_price === undefined) return bad('monthlyPrice');
    if (!id) id = 'plan-' + crypto.randomUUID().slice(0, 8);
    const plan: Plan = {
      id,
      name_he: next.name_he ?? '',
      name_ar: next.name_ar ?? '',
      name_en: next.name_en ?? '',
      description: next.description ?? '',
      monthly_price: next.monthly_price,
      annual_price: next.annual_price ?? next.monthly_price * 12,
      currency: next.currency ?? 'ILS',
      included_users: next.included_users ?? 1,
      max_users: next.max_users ?? null,
      ai_budget_usd: next.ai_budget_usd ?? null,
      overage_policy: next.overage_policy ?? 'allow',
      status: next.status ?? 'active',
      created_at: now,
      updated_at: now,
    };
    if (plan.max_users !== null && plan.max_users < plan.included_users) return bad('maxUsers');
    await env.CONTROL_DB.prepare(
      `INSERT INTO plan (id, name_he, name_ar, name_en, description, monthly_price, annual_price, currency,
                         included_users, max_users, ai_budget_usd, overage_policy, status, created_at, updated_at)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14, ?15)`,
    )
      .bind(
        plan.id,
        plan.name_he,
        plan.name_ar,
        plan.name_en,
        plan.description,
        plan.monthly_price,
        plan.annual_price,
        plan.currency,
        plan.included_users,
        plan.max_users,
        plan.ai_budget_usd,
        plan.overage_policy,
        plan.status,
        plan.created_at,
        plan.updated_at,
      )
      .run();
    await writeAudit(env, request, {
      action: 'plan.create',
      targetType: 'plan',
      targetId: plan.id,
      prev: null,
      next: plan,
      reason,
    });
    return { status: 200, body: { ok: true, created: true, plan } };
  }

  const changed = (Object.keys(next) as Array<keyof Plan>).filter((k) => next[k] !== existing[k]);
  const plan: Plan = { ...existing, ...next, updated_at: changed.length ? now : existing.updated_at };
  if (plan.max_users !== null && plan.max_users < plan.included_users) return bad('maxUsers');
  if (changed.length) {
    await env.CONTROL_DB.prepare(
      `UPDATE plan SET name_he = ?2, name_ar = ?3, name_en = ?4, description = ?5, monthly_price = ?6,
                       annual_price = ?7, currency = ?8, included_users = ?9, max_users = ?10,
                       ai_budget_usd = ?11, overage_policy = ?12, status = ?13, updated_at = ?14
        WHERE id = ?1`,
    )
      .bind(
        plan.id,
        plan.name_he,
        plan.name_ar,
        plan.name_en,
        plan.description,
        plan.monthly_price,
        plan.annual_price,
        plan.currency,
        plan.included_users,
        plan.max_users,
        plan.ai_budget_usd,
        plan.overage_policy,
        plan.status,
        plan.updated_at,
      )
      .run();
    // The plan's AI allowance and policy are what the quota check reads.
    clearAiGateCache();
    const pick = (p: Plan) => Object.fromEntries(changed.map((k) => [k, p[k]]));
    await writeAudit(env, request, {
      action: 'plan.update',
      targetType: 'plan',
      targetId: plan.id,
      prev: pick(existing),
      next: pick(plan),
      reason,
    });
  }
  return { status: 200, body: { ok: true, created: false, plan } };
}
