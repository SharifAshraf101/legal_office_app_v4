// What needs the operator's attention. Nothing is stored about an alert except
// what the operator did with it: every alert is worked out again, from the
// data itself, each time the list is read — the same rule the billing follows
// (nothing depends on a job having run).
//
// An alert carries a stable key, a type, a severity and the numbers and dates
// its text needs (`params`). It carries no sentence: the console writes the
// wording in the language it is shown in.
//
// The key holds what makes the occurrence itself (the office and the date or
// month), so an alert the operator acknowledged or resolved stays that way,
// and the next occurrence — next month's quota, the next unpaid period — is a
// new one.

import type { Env } from '../db';
import { reasonOf, writeAudit, type Result } from './audit';
import { addMonths, israelDay, monthFirstDay, monthLastDay } from './dates';
import { billingOf, loadOffices, type OfficeRow } from './offices';
import { loadPayments } from './payments';
import { loadPlans, planOf } from './plans';
import { computeProfit } from './profit';
import { loadFx, loadPrices, scanUsage, sumBy, unpricedModels } from './pricing';
import { effectiveBudget } from './quota';
import { getSettings } from './settings';

export type Severity = 'info' | 'warning' | 'critical';
export type AlertState = 'open' | 'acknowledged' | 'resolved';

export type Alert = {
  key: string;
  type: string;
  severity: Severity;
  tenant_id: string | null;
  office_name: string | null;
  params: Record<string, unknown>;
  /** When the condition began, where the data says so; otherwise null. */
  created_at: string | null;
  state: AlertState;
  state_by: string | null;
  state_at: string | null;
  state_note: string | null;
};

const DAY_MS = 86_400_000;
const TRIAL_EXPIRING_DAYS = 2;
const SUBSCRIPTION_EXPIRING_DAYS = 5;
/** A trial that ran out is reported for this long; after that it is history. */
const TRIAL_EXPIRED_SHOWN_DAYS = 30;
const SPIKE_FACTOR = 3;
const SPIKE_MIN_USD = 5;

const day = (iso: string | null | undefined) => (iso ? israelDay(iso) : '');

export async function deriveAlerts(env: Env): Promise<Alert[]> {
  const today = israelDay();
  const thisMonth = today.slice(0, 7);
  const lastMonth = addMonths(thisMonth, -1);
  const lastMonthPeriod = { from: monthFirstDay(lastMonth), to: monthLastDay(lastMonth) };

  const [offices, plans, settings, prices, fx, payments, states] = await Promise.all([
    loadOffices(env),
    loadPlans(env),
    getSettings(env),
    loadPrices(env),
    loadFx(env),
    loadPayments(env),
    env.CONTROL_DB.prepare('SELECT alert_key, status, by, at, note FROM admin_alert_state').all<{
      alert_key: string;
      status: string;
      by: string;
      at: string;
      note: string | null;
    }>(),
  ]);
  // Last month and this one, by office: enough for the quota, the spike, the
  // unpriced models and last month's contribution.
  const usage = await scanUsage(env, { from: lastMonthPeriod.from, to: today }, { tenant: true }, prices, fx);
  const monthNow = sumBy(usage.filter((r) => r.day >= monthFirstDay(today)), (r) => r.tenant_id);
  const monthBefore = sumBy(usage.filter((r) => r.day <= lastMonthPeriod.to), (r) => r.tenant_id);
  const profit = await computeProfit(env, lastMonthPeriod, { offices, payments, settings, usage });

  const out: Array<Omit<Alert, 'state' | 'state_by' | 'state_at' | 'state_note'>> = [];
  const add = (
    type: string,
    severity: Severity,
    o: OfficeRow | null,
    keyRest: string,
    params: Record<string, unknown>,
    createdAt: string | null = null,
  ) => {
    out.push({
      key: [type, ...(o ? [o.id] : []), ...(keyRest ? [keyRest] : [])].join(':'),
      type,
      severity,
      tenant_id: o?.id ?? null,
      office_name: o?.name ?? null,
      params,
      created_at: createdAt,
    });
  };

  const now = Date.now();
  for (const o of offices) {
    if (o.archived_at || o.id === env.USER_ID) continue;

    if (o.status === 'pending') {
      add('pending_approval', 'warning', o, '', { created_at: o.created_at }, o.created_at);
      continue;
    }
    if (o.status !== 'active') continue;

    // ---- billing --------------------------------------------------------
    const b = billingOf(env, o, now);
    if (b.effective === 'trialing' && b.daysLeft <= TRIAL_EXPIRING_DAYS) {
      add('trial_expiring', 'info', o, day(o.trial_ends_at), { trial_ends_at: o.trial_ends_at, days_left: b.daysLeft });
    }
    if (b.status === 'trialing' && b.effective === 'expired' && o.trial_ends_at) {
      const ended = Date.parse(o.trial_ends_at);
      if (now - ended <= TRIAL_EXPIRED_SHOWN_DAYS * DAY_MS) {
        add(
          'trial_expired',
          'info',
          o,
          day(o.trial_ends_at),
          { trial_ends_at: o.trial_ends_at, days_since: -b.daysLeft },
          o.trial_ends_at,
        );
      }
    }
    if (b.effective === 'past_due') {
      add(
        'payment_past_due',
        'warning',
        o,
        day(o.paid_until),
        { paid_until: o.paid_until, days_overdue: -b.daysLeft, price_amount: b.priceAmount, price_currency: b.priceCurrency },
        o.paid_until ?? null,
      );
    }
    if (b.status === 'active' && b.effective === 'expired' && o.paid_until) {
      add(
        'subscription_expired',
        'critical',
        o,
        day(o.paid_until),
        { paid_until: o.paid_until, days_overdue: -b.daysLeft, price_amount: b.priceAmount, price_currency: b.priceCurrency },
        o.paid_until,
      );
    }
    if (b.effective === 'active' && b.daysLeft <= SUBSCRIPTION_EXPIRING_DAYS) {
      add('subscription_expiring', 'info', o, day(o.paid_until), { paid_until: o.paid_until, days_left: b.daysLeft });
    }

    // ---- AI allowance ---------------------------------------------------
    const plan = planOf(plans, o.plan_id);
    const budget = effectiveBudget(o.ai_budget_usd, plan?.ai_budget_usd);
    const used = monthNow.get(o.id)?.out().cost_usd ?? 0;
    if (budget !== null) {
      const usedPct = budget > 0 ? (used / budget) * 100 : used > 0 ? 100 : 0;
      const policy = plan?.overage_policy ?? 'allow';
      const params = {
        month: thisMonth,
        budget_usd: budget,
        used_usd: Math.round(used * 1e6) / 1e6,
        used_pct: Math.round(usedPct * 10) / 10,
        overage_policy: policy,
      };
      if (usedPct >= 100) {
        add('ai_quota_exceeded', 'critical', o, thisMonth, params);
      } else {
        // The highest threshold passed so far. Passing the next one makes a new
        // alert (a new key); 100 itself is "exceeded" above.
        const passed = settings.quota_thresholds.filter((t) => t < 100 && usedPct >= t).pop();
        if (passed !== undefined) add('ai_quota_warning', 'warning', o, `${thisMonth}:${passed}`, { ...params, threshold: passed });
      }
    }

    // ---- a month that costs three times the one before -----------------
    const before = monthBefore.get(o.id)?.out().cost_usd ?? 0;
    //      (an office with no cost at all the month before counts too, once it
    //      passes the floor: its factor has no number)
    if (used >= SPIKE_MIN_USD && used >= SPIKE_FACTOR * before) {
      add('ai_cost_spike', 'warning', o, thisMonth, {
        month: thisMonth,
        cost_usd: Math.round(used * 1e6) / 1e6,
        previous_month: lastMonth,
        previous_cost_usd: Math.round(before * 1e6) / 1e6,
        factor: before > 0 ? Math.round((used / before) * 10) / 10 : null,
      });
    }
  }

  // ---- last full month: an office that cost more than it brought in -------
  const byId = new Map(offices.map((o) => [o.id, o]));
  for (const r of profit.rows) {
    if (r.contribution === null || r.contribution >= 0 || r.archived) continue;
    const o = byId.get(r.tenant_id);
    if (!o) continue;
    // An office on trial or switched on without payment is expected to bring
    // in nothing: worth knowing, not worth a warning.
    add('negative_contribution', r.is_trial || r.is_complimentary ? 'info' : 'warning', o, lastMonth, {
      month: lastMonth,
      revenue: r.revenue,
      ai_cost_ils: r.ai_cost_ils,
      total_direct_costs: r.total_direct_costs,
      contribution: r.contribution,
      is_trial: r.is_trial,
      is_complimentary: r.is_complimentary,
    });
  }

  // ---- models that were used and have no price ------------------------------
  for (const m of unpricedModels(usage)) {
    add('ai_model_unpriced', 'warning', null, m.model, m);
  }

  // ---- AI was used and no exchange rate was ever entered --------------------
  if (!fx.length) {
    const any = await env.CONTROL_DB.prepare('SELECT 1 AS x FROM ai_usage LIMIT 1').first<{ x: number }>();
    if (any) add('fx_missing', 'warning', null, '', {});
  }

  const state = new Map((states.results ?? []).map((s) => [s.alert_key, s]));
  const rank: Record<Severity, number> = { critical: 0, warning: 1, info: 2 };
  return out
    .map((a) => {
      const s = state.get(a.key);
      const st: AlertState = s?.status === 'acknowledged' || s?.status === 'resolved' ? s.status : 'open';
      return {
        ...a,
        state: st,
        state_by: st === 'open' ? null : (s?.by ?? null),
        state_at: st === 'open' ? null : (s?.at ?? null),
        state_note: st === 'open' ? null : (s?.note ?? null),
      };
    })
    .sort((a, b) => rank[a.severity] - rank[b.severity] || a.type.localeCompare(b.type) || a.key.localeCompare(b.key));
}

export type AlertCounts = Record<AlertState, Record<Severity, number>>;

export function countAlerts(alerts: Alert[]): AlertCounts {
  const zero = () => ({ info: 0, warning: 0, critical: 0 });
  const c: AlertCounts = { open: zero(), acknowledged: zero(), resolved: zero() };
  for (const a of alerts) c[a.state][a.severity]++;
  return c;
}

/** GET /api/admin/alerts?status */
export async function listAlerts(env: Env, url: URL): Promise<Result> {
  const status = (url.searchParams.get('status') || 'all').trim() || 'all';
  if (!['all', 'open', 'acknowledged', 'resolved'].includes(status)) return { status: 400, body: { error: 'bad_status' } };
  const all = await deriveAlerts(env);
  return {
    status: 200,
    body: {
      alerts: status === 'all' ? all : all.filter((a) => a.state === status),
      counts: countAlerts(all),
      generated_at: new Date().toISOString(),
    },
  };
}

/** POST /api/admin/alert — `{ key, status: 'acknowledged'|'resolved'|'open', note? }` */
export async function setAlertState(
  env: Env,
  request: Request,
  actor: string,
  body: { key?: unknown; status?: unknown; note?: unknown },
): Promise<Result> {
  const key = String(body?.key || '').trim().slice(0, 300);
  const status = String(body?.status || '');
  if (!key) return { status: 400, body: { error: 'key_required' } };
  if (!['open', 'acknowledged', 'resolved'].includes(status)) return { status: 400, body: { error: 'bad_status' } };
  const note = reasonOf(body?.note) || null;
  const before = await env.CONTROL_DB.prepare('SELECT status, by, at, note FROM admin_alert_state WHERE alert_key = ?1')
    .bind(key)
    .first<{ status: string; by: string; at: string; note: string | null }>();
  const at = new Date().toISOString();
  await env.CONTROL_DB.prepare(
    `INSERT INTO admin_alert_state (alert_key, status, by, at, note) VALUES (?1, ?2, ?3, ?4, ?5)
     ON CONFLICT(alert_key) DO UPDATE SET status = excluded.status, by = excluded.by, at = excluded.at, note = excluded.note`,
  )
    .bind(key, status, actor, at, note)
    .run();
  // The office an alert is about is the second part of its key, when it has one.
  const parts = key.split(':');
  const tenant = parts.length > 1
    ? await env.CONTROL_DB.prepare('SELECT id FROM tenant WHERE id = ?1').bind(parts[1]).first<{ id: string }>()
    : null;
  await writeAudit(env, request, {
    action: status === 'open' ? 'alert.reopen' : status === 'acknowledged' ? 'alert.acknowledge' : 'alert.resolve',
    targetType: 'alert',
    targetId: key,
    tenantId: tenant?.id ?? null,
    prev: { status: before?.status ?? 'open' },
    next: { status },
    reason: note,
  });
  return { status: 200, body: { ok: true, key, state: status, state_by: actor, state_at: at, state_note: note } };
}
