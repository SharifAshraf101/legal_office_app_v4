// The offices, as the admin console sees them: the registry row of each, its
// derived billing standing, its users, its plan and its AI use — and the
// changes the operator may make to an office's own details.
//
// Nothing here reads an office's database. The console is given the registry
// (control database) only: no case, client or document of any office.

import {
  billingPayload,
  computeBilling,
  operatorBilling,
  type BillingState,
  type TenantBillingRow,
} from '../billing';
import type { Env } from '../db';
import { paging, readAudit, reasonOf, writeAudit, type AuditEntry, type Result } from './audit';
import { addMonths, isoOf, israelDay, monthFirstDay } from './dates';
import { categoryOf } from './ai';
import { loadPlans, planOf, type Plan } from './plans';
import { loadFx, loadPrices, scanUsage, sumBy, UsageSum, type CostedRow } from './pricing';
import { clearAiGateCache, effectiveBudget } from './quota';

/** A tenant row as the office list reads it. */
export type OfficeRow = TenantBillingRow & {
  id: string;
  name: string;
  slug: string | null;
  status: string;
  data_db_name: string | null;
  created_at: string;
  approved_at: string | null;
  billing_note: string | null;
  phone: string | null;
  preferred_lang: string | null;
  admin_note: string | null;
  suspended_at: string | null;
  suspend_reason: string | null;
  archived_at: string | null;
  plan_id: string | null;
  ai_budget_usd: number | null;
  last_activity_at: string | null;
  owner_email: string | null;
  owner_name: string | null;
  last_period_start: string | null;
  last_period_end: string | null;
  last_paid_at: string | null;
  users_count: number;
};

// The same columns the list has always returned (t.* and the owner / latest
// payment lookups), plus the number of users.
const OFFICE_SELECT = `SELECT t.*,
        (SELECT u.email FROM membership m JOIN user u ON u.id = m.user_id
          WHERE m.tenant_id = t.id ORDER BY m.created_at ASC LIMIT 1) AS owner_email,
        (SELECT u.name FROM membership m JOIN user u ON u.id = m.user_id
          WHERE m.tenant_id = t.id ORDER BY m.created_at ASC LIMIT 1) AS owner_name,
        -- The latest payment = the subscription period paid for now.
        (SELECT p.period_start FROM payment p WHERE p.tenant_id = t.id
          ORDER BY p.created_at DESC LIMIT 1) AS last_period_start,
        (SELECT p.period_end FROM payment p WHERE p.tenant_id = t.id
          ORDER BY p.created_at DESC LIMIT 1) AS last_period_end,
        (SELECT p.created_at FROM payment p WHERE p.tenant_id = t.id
          ORDER BY p.created_at DESC LIMIT 1) AS last_paid_at,
        (SELECT COUNT(*) FROM membership m WHERE m.tenant_id = t.id) AS users_count
   FROM tenant t`;

export async function loadOffices(env: Env): Promise<OfficeRow[]> {
  const rs = await env.CONTROL_DB.prepare(`${OFFICE_SELECT} ORDER BY t.created_at DESC`).all<OfficeRow>();
  return rs.results ?? [];
}

/** The billing standing of an office — the operator's own is never billed. */
export function billingOf(env: Env, row: TenantBillingRow & { id: string }, now?: number): BillingState {
  return row.id === env.USER_ID ? operatorBilling() : computeBilling(row, now);
}

/** An office that owes: in its days of grace, or lapsed after having paid. */
export function isOutstanding(row: { paid_until?: string | null }, b: BillingState): boolean {
  return b.effective === 'past_due' || (b.effective === 'expired' && b.status === 'active' && !!row.paid_until);
}

/** The AI budget facts of an office for the running month. */
export function aiStanding(env: Env, row: OfficeRow, plan: Plan | null, monthCostUsd: number | null) {
  // The operator's office is never limited, whatever the tables say.
  const isOperator = row.id === env.USER_ID;
  const budget = isOperator ? null : effectiveBudget(row.ai_budget_usd, plan?.ai_budget_usd);
  const own = row.ai_budget_usd !== null && row.ai_budget_usd !== undefined;
  const used = monthCostUsd ?? 0;
  return {
    ai_budget_usd: budget,
    ai_budget_source: budget === null ? null : own ? 'office' : 'plan',
    ai_budget_override_usd: row.ai_budget_usd ?? null,
    ai_overage_policy: isOperator ? null : (plan?.overage_policy ?? 'allow'),
    ai_remaining_usd: budget === null ? null : Math.round((budget - used) * 1e6) / 1e6,
    // No budget: nothing to be a percentage of. A budget of 0 that was used at
    // all reads as 100.
    ai_quota_used_pct:
      budget === null ? null : budget > 0 ? Math.round((used / budget) * 1000) / 10 : used > 0 ? 100 : 0,
  };
}

/** One office in the shape the list and the detail both return. */
export function officeView(env: Env, row: OfficeRow, plans: Map<string, Plan>, month: UsageSum | undefined) {
  const plan = planOf(plans, row.plan_id);
  const m = month?.out();
  return {
    ...row,
    users_count: Number(row.users_count) || 0,
    billing: billingPayload(billingOf(env, row)),
    is_operator: row.id === env.USER_ID,
    effective_plan_id: plan?.id ?? null,
    plan_name_he: plan?.name_he ?? null,
    plan_name_ar: plan?.name_ar ?? null,
    plan_name_en: plan?.name_en ?? null,
    ai_cost_month_usd: m ? m.cost_usd : 0,
    ai_cost_month_unpriced: m ? m.unpriced : false,
    ai_calls_month: m ? m.calls : 0,
    ...aiStanding(env, row, plan, m ? m.cost_usd : 0),
  };
}

type OfficeView = ReturnType<typeof officeView>;

/** This month's AI use of every office, by office id. */
export async function monthUsageByOffice(env: Env, tenantId?: string): Promise<Map<string, UsageSum>> {
  const today = israelDay();
  const rows = await scanUsage(env, { from: monthFirstDay(today), to: today, tenantId }, { tenant: true });
  return sumBy(rows, (r) => r.tenant_id);
}

const STATUS_FILTERS = ['all', 'pending', 'active', 'suspended', 'archived'] as const;
const BILLING_FILTERS = ['trialing', 'active', 'paying', 'past_due', 'expired', 'canceled', 'manual', 'outstanding'] as const;

/** Whether an office belongs under a status filter. An archived office is
 *  only ever under 'archived'. */
function inStatus(o: OfficeView, f: string): boolean {
  const archived = !!o.archived_at;
  if (f === 'archived') return archived;
  if (archived) return false;
  return f === 'all' || o.status === f;
}

/** Whether an office belongs under a billing filter. These speak of offices
 *  that are open (status 'active'), not archived and not the operator's own: a
 *  pending or suspended office has no billing standing worth counting. */
function inBilling(o: OfficeView, f: string): boolean {
  if (o.archived_at || o.status !== 'active' || o.is_operator) return false;
  const e = o.billing.effective;
  if (f === 'paying') return e === 'active' || e === 'past_due';
  if (f === 'outstanding') return e === 'past_due' || (e === 'expired' && o.billing.status === 'active' && !!o.paid_until);
  return e === f;
}

const SORTS: Record<string, (a: OfficeView, b: OfficeView) => number> = {
  created_desc: (a, b) => String(b.created_at).localeCompare(String(a.created_at)),
  created_asc: (a, b) => String(a.created_at).localeCompare(String(b.created_at)),
  name: (a, b) => String(a.name).localeCompare(String(b.name)),
  activity_desc: (a, b) => String(b.last_activity_at || '').localeCompare(String(a.last_activity_at || '')),
  ai_cost_desc: (a, b) => (b.ai_cost_month_usd ?? 0) - (a.ai_cost_month_usd ?? 0),
  paid_until_asc: (a, b) => String(a.paid_until || '9999').localeCompare(String(b.paid_until || '9999')),
};

/** GET /api/admin/offices?q&status&billing&plan&limit&offset&sort */
export async function listOffices(env: Env, url: URL): Promise<Result> {
  const [rows, plans, month] = await Promise.all([loadOffices(env), loadPlans(env), monthUsageByOffice(env)]);
  const all = rows.map((r) => officeView(env, r, plans, month.get(r.id)));

  const q = (url.searchParams.get('q') || '').trim().toLowerCase();
  const status = (url.searchParams.get('status') || '').trim();
  const billing = (url.searchParams.get('billing') || '').trim();
  const plan = (url.searchParams.get('plan') || '').trim();
  const sort = (url.searchParams.get('sort') || '').trim();
  if (status && !(STATUS_FILTERS as readonly string[]).includes(status)) return { status: 400, body: { error: 'bad_filter' } };
  if (billing && !(BILLING_FILTERS as readonly string[]).includes(billing)) return { status: 400, body: { error: 'bad_filter' } };
  if (sort && !SORTS[sort]) return { status: 400, body: { error: 'bad_sort' } };

  // Counted over every office, whatever is being searched or filtered now.
  const counts = {
    status: Object.fromEntries(STATUS_FILTERS.map((f) => [f, all.filter((o) => inStatus(o, f)).length])),
    billing: Object.fromEntries(BILLING_FILTERS.map((f) => [f, all.filter((o) => inBilling(o, f)).length])),
  };

  let list = all.filter((o) => inStatus(o, status || 'all'));
  if (billing) list = list.filter((o) => inBilling(o, billing));
  if (plan) list = list.filter((o) => o.effective_plan_id === plan);
  if (q) {
    list = list.filter((o) =>
      [o.name, o.owner_email, o.owner_name, o.phone, o.id].some((v) => String(v || '').toLowerCase().includes(q)),
    );
  }
  if (sort) list = [...list].sort(SORTS[sort]); // default: newest first, as loaded

  // No `limit`: every office, as this endpoint has always answered.
  const hasLimit = url.searchParams.get('limit') !== null;
  const { limit, offset } = paging(url, 100, 500);
  const page = hasLimit ? list.slice(offset, offset + limit) : list.slice(offset);
  return {
    status: 200,
    body: { offices: page, total: list.length, limit: hasLimit ? limit : null, offset, counts },
  };
}

/** The users of offices — never anything of the password. */
const USER_SELECT = `SELECT u.id AS id, u.name AS name, u.email AS email, m.role AS role,
        m.tenant_id AS tenant_id, t.name AS office_name,
        m.created_at AS created_at,
        (SELECT MAX(s.createdAt) FROM session s WHERE s.userId = u.id) AS last_sign_in_at
   FROM membership m
   JOIN user u ON u.id = m.user_id
   LEFT JOIN tenant t ON t.id = m.tenant_id`;

function userView(r: Record<string, unknown>) {
  return {
    id: String(r.id),
    name: (r.name as string | null) ?? null,
    email: (r.email as string | null) ?? null,
    role: String(r.role ?? ''),
    tenant_id: String(r.tenant_id ?? ''),
    office_name: (r.office_name as string | null) ?? null,
    created_at: isoOf(r.created_at),
    // The start of the newest session the account still has. Sessions end
    // (30 days unused, sign-out, a password reset), so this is null for an
    // account with none left — not a record of every sign-in.
    last_sign_in_at: isoOf(r.last_sign_in_at),
  };
}

/** GET /api/admin/users?q&limit&offset */
export async function listUsers(env: Env, url: URL): Promise<Result> {
  const q = (url.searchParams.get('q') || '').trim().toLowerCase();
  const { limit, offset } = paging(url, 100, 500);
  const where = q
    ? "WHERE lower(u.email) LIKE '%' || ?1 || '%' OR lower(u.name) LIKE '%' || ?1 || '%' OR lower(t.name) LIKE '%' || ?1 || '%'"
    : '';
  const binds = q ? [q] : [];
  const [rows, count] = await env.CONTROL_DB.batch<Record<string, unknown>>([
    env.CONTROL_DB.prepare(`${USER_SELECT} ${where} ORDER BY m.created_at DESC LIMIT ${limit} OFFSET ${offset}`).bind(...binds),
    env.CONTROL_DB.prepare(
      `SELECT COUNT(*) AS n FROM membership m JOIN user u ON u.id = m.user_id LEFT JOIN tenant t ON t.id = m.tenant_id ${where}`,
    ).bind(...binds),
  ]);
  return {
    status: 200,
    body: { users: (rows!.results ?? []).map(userView), total: Number(count!.results?.[0]?.n) || 0, limit, offset },
  };
}

function usageGroup<K extends string>(rows: CostedRow[], key: (r: CostedRow) => string, name: K, extra?: (k: string) => Record<string, unknown>) {
  return [...sumBy(rows, key).entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([k, s]) => ({ [name]: k, ...(extra ? extra(k) : {}), ...s.out() }));
}

/** GET /api/admin/office?tenantId */
export async function officeDetail(env: Env, url: URL): Promise<Result> {
  const tenantId = (url.searchParams.get('tenantId') || '').trim();
  if (!tenantId) return { status: 400, body: { error: 'tenant_required' } };
  const row = await env.CONTROL_DB.prepare(`${OFFICE_SELECT} WHERE t.id = ?1`).bind(tenantId).first<OfficeRow>();
  if (!row) return { status: 404, body: { error: 'office_not_found' } };

  const today = israelDay();
  const sixMonthsFrom = monthFirstDay(addMonths(today.slice(0, 7), -5));
  const [plans, prices, fx] = await Promise.all([loadPlans(env), loadPrices(env), loadFx(env)]);
  const [usage, users, payments, audit, terms] = await Promise.all([
    scanUsage(env, { from: sixMonthsFrom, to: today, tenantId }, { feature: true }, prices, fx),
    env.CONTROL_DB.prepare(`${USER_SELECT} WHERE m.tenant_id = ?1 ORDER BY m.created_at ASC`).bind(tenantId).all<Record<string, unknown>>(),
    env.CONTROL_DB.prepare('SELECT * FROM payment WHERE tenant_id = ?1 ORDER BY created_at DESC LIMIT 100').bind(tenantId).all(),
    readAudit(env, ['a.tenant_id = ?1'], [tenantId], 100, 0),
    // Created by terms.ts the first time an account accepts: until then there
    // is no table, and no acceptance.
    env.CONTROL_DB.prepare(
      'SELECT version, accepted_at, email FROM terms_acceptance WHERE tenant_id = ?1 ORDER BY accepted_at DESC LIMIT 100',
    )
      .bind(tenantId)
      .all<{ version: string; accepted_at: string; email: string }>()
      .then((r) => r.results ?? [])
      .catch(() => []),
  ]);

  const thisMonth = usage.filter((r) => r.day >= monthFirstDay(today));
  const monthSum = new UsageSum();
  for (const r of thisMonth) monthSum.add(r);
  const office = officeView(env, row, plans, monthSum);

  return {
    status: 200,
    body: {
      office,
      users: (users.results ?? []).map(userView),
      payments: payments.results ?? [],
      ai: {
        from: sixMonthsFrom,
        to: today,
        by_month: usageGroup(usage, (r) => r.day.slice(0, 7), 'month'),
        by_model: usageGroup(usage, (r) => r.model, 'model'),
        by_feature: usageGroup(usage, (r) => r.feature, 'feature', (k) => ({ category: categoryOf(k) })),
        month: {
          month: today.slice(0, 7),
          ...monthSum.out(),
          budget_usd: office.ai_budget_usd,
          budget_source: office.ai_budget_source,
          overage_policy: office.ai_overage_policy,
          remaining_usd: office.ai_remaining_usd,
          used_pct: office.ai_quota_used_pct,
        },
      },
      terms,
      audit: audit.rows,
    },
  };
}

type UpdateBody = {
  tenantId?: unknown;
  name?: unknown;
  phone?: unknown;
  preferredLang?: unknown;
  adminNote?: unknown;
  aiBudgetUsd?: unknown;
  planId?: unknown;
  applyPlanPrice?: unknown;
  reason?: unknown;
};

/** POST /api/admin/office-update */
export async function updateOffice(env: Env, request: Request, body: UpdateBody): Promise<Result> {
  const tenantId = String(body?.tenantId || '');
  if (!tenantId) return { status: 400, body: { error: 'tenant_required' } };
  const office = await env.CONTROL_DB.prepare(
    `SELECT id, name, phone, preferred_lang, admin_note, ai_budget_usd, plan_id, price_amount, price_currency
       FROM tenant WHERE id = ?1`,
  )
    .bind(tenantId)
    .first<{
      id: string;
      name: string;
      phone: string | null;
      preferred_lang: string | null;
      admin_note: string | null;
      ai_budget_usd: number | null;
      plan_id: string | null;
      price_amount: number | null;
      price_currency: string | null;
    }>();
  if (!office) return { status: 404, body: { error: 'office_not_found' } };

  const bad = (field: string): Result => ({ status: 400, body: { error: 'bad_field', field } });
  const reason = reasonOf(body.reason);
  const sets: string[] = [];
  const binds: unknown[] = [tenantId];
  const set = (col: string, v: unknown) => {
    binds.push(v);
    sets.push(`${col} = ?${binds.length}`);
  };
  const audits: AuditEntry[] = [];
  const base = { targetType: 'office', targetId: tenantId, tenantId, reason };

  // --- the office's own details -------------------------------------------
  const prevDetails: Record<string, unknown> = {};
  const nextDetails: Record<string, unknown> = {};
  const detail = (col: 'name' | 'phone' | 'preferred_lang' | 'admin_note', v: string | null) => {
    if ((office[col] ?? null) === v) return;
    prevDetails[col] = office[col] ?? null;
    nextDetails[col] = v;
    set(col, v);
  };
  if (body.name !== undefined) {
    const name = String(body.name ?? '').trim().slice(0, 120);
    if (!name) return bad('name');
    detail('name', name);
  }
  if (body.phone !== undefined) {
    const phone = String(body.phone ?? '').trim();
    if (phone.length > 40 || (phone && !/^[0-9+\-() .]+$/.test(phone))) return bad('phone');
    detail('phone', phone || null);
  }
  if (body.preferredLang !== undefined) {
    const lang = body.preferredLang === null || body.preferredLang === '' ? null : String(body.preferredLang);
    if (lang !== null && !['he', 'ar', 'en'].includes(lang)) return bad('preferredLang');
    detail('preferred_lang', lang);
  }
  if (body.adminNote !== undefined) {
    detail('admin_note', String(body.adminNote ?? '').trim().slice(0, 4000) || null);
  }
  if (Object.keys(nextDetails).length) {
    audits.push({ ...base, action: 'office.update', prev: prevDetails, next: nextDetails });
  }

  // --- the office's own monthly AI allowance (null = the plan's) ----------
  if (body.aiBudgetUsd !== undefined) {
    const v = body.aiBudgetUsd;
    if (v !== null && (typeof v !== 'number' || !Number.isFinite(v) || v < 0)) return bad('aiBudgetUsd');
    if ((office.ai_budget_usd ?? null) !== v) {
      set('ai_budget_usd', v);
      audits.push({
        ...base,
        action: 'office.ai_budget',
        prev: { ai_budget_usd: office.ai_budget_usd ?? null },
        next: { ai_budget_usd: v },
      });
    }
  }

  // --- the plan -------------------------------------------------------------
  if (body.planId !== undefined) {
    const planId = body.planId === null || body.planId === '' ? null : String(body.planId);
    let plan: Plan | null = null;
    if (planId !== null) {
      plan = await env.CONTROL_DB.prepare('SELECT * FROM plan WHERE id = ?1').bind(planId).first<Plan>();
      if (!plan) return { status: 404, body: { error: 'plan_not_found' } };
      // An archived plan is no longer offered; the offices already on it stay.
      if (plan.status === 'archived' && planId !== office.plan_id) return { status: 400, body: { error: 'plan_archived' } };
    }
    const applyPrice = body.applyPlanPrice === true && plan !== null;
    const priceChanges =
      applyPrice &&
      (Number(office.price_amount) !== plan!.monthly_price || (office.price_currency || 'ILS') !== plan!.currency);
    // Changing what an office pays is a financial override: it needs a reason.
    if (priceChanges && !reason) return { status: 400, body: { error: 'reason_required' } };
    if ((office.plan_id ?? null) !== planId) set('plan_id', planId);
    if (priceChanges) {
      set('price_amount', plan!.monthly_price);
      set('price_currency', plan!.currency);
    }
    if ((office.plan_id ?? null) !== planId || priceChanges) {
      audits.push({
        ...base,
        action: 'office.plan_assign',
        prev: { plan_id: office.plan_id ?? null },
        next: { plan_id: planId, apply_plan_price: !!priceChanges },
      });
    }
    if (priceChanges) {
      audits.push({
        ...base,
        action: 'billing.price_change',
        prev: { price_amount: office.price_amount ?? 0, price_currency: office.price_currency || 'ILS' },
        next: { price_amount: plan!.monthly_price, price_currency: plan!.currency, from_plan: planId },
      });
    }
  }

  if (sets.length) {
    await env.CONTROL_DB.prepare(`UPDATE tenant SET ${sets.join(', ')} WHERE id = ?1`).bind(...binds).run();
    clearAiGateCache();
    await writeAudit(env, request, audits);
  }
  const [row, plans, month] = await Promise.all([
    env.CONTROL_DB.prepare(`${OFFICE_SELECT} WHERE t.id = ?1`).bind(tenantId).first<OfficeRow>(),
    loadPlans(env),
    monthUsageByOffice(env, tenantId),
  ]);
  return {
    status: 200,
    body: { ok: true, tenantId, changed: sets.length > 0, office: row ? officeView(env, row, plans, month.get(tenantId)) : null },
  };
}

/**
 * POST /api/admin/archive and /api/admin/unarchive — `{ tenantId, reason }`.
 * Archiving puts an office that is closed (suspended) or was never opened
 * (pending) out of the everyday lists. It only sets a date: nothing is deleted
 * and the office's access does not change — a suspended or pending office has
 * none.
 */
export async function archiveOffice(
  env: Env,
  request: Request,
  body: { tenantId?: unknown; reason?: unknown },
  archive: boolean,
): Promise<Result> {
  const tenantId = String(body?.tenantId || '');
  if (!tenantId) return { status: 400, body: { error: 'tenant_required' } };
  const reason = reasonOf(body?.reason);
  if (archive && !reason) return { status: 400, body: { error: 'reason_required' } };
  const office = await env.CONTROL_DB.prepare('SELECT id, status, archived_at FROM tenant WHERE id = ?1')
    .bind(tenantId)
    .first<{ id: string; status: string; archived_at: string | null }>();
  if (!office) return { status: 404, body: { error: 'office_not_found' } };
  if (archive) {
    if (tenantId === env.USER_ID || (office.status !== 'suspended' && office.status !== 'pending')) {
      return { status: 400, body: { error: 'only_suspended_or_pending' } };
    }
    if (office.archived_at) return { status: 200, body: { ok: true, tenantId, archived_at: office.archived_at } };
  } else if (!office.archived_at) {
    return { status: 200, body: { ok: true, tenantId, archived_at: null } };
  }
  const at = archive ? new Date().toISOString() : null;
  await env.CONTROL_DB.prepare('UPDATE tenant SET archived_at = ?2 WHERE id = ?1').bind(tenantId, at).run();
  await writeAudit(env, request, {
    action: archive ? 'office.archive' : 'office.unarchive',
    targetType: 'office',
    targetId: tenantId,
    tenantId,
    prev: { archived_at: office.archived_at, status: office.status },
    next: { archived_at: at },
    reason,
  });
  return { status: 200, body: { ok: true, tenantId, archived_at: at } };
}
