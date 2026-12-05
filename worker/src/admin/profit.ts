// What each office brings in against what it directly costs, for a period.
//
// Four components, and how far each can be trusted:
//   • revenue          — MEASURED: the payments recorded for the office. Each
//                        payment is spread evenly over the period it paid for
//                        (period_start → period_end) and the part that falls
//                        inside the asked period is counted. VAT is taken out
//                        when the settings say prices include it.
//   • AI cost          — tokens are MEASURED and priced in USD; the ILS figure
//                        is an ESTIMATE at the exchange rate the operator
//                        entered. Null when a rate is missing.
//   • payment fees     — ESTIMATED: a percentage (setting) of the revenue.
//   • other costs      — ALLOCATED: the same amount per open office per month
//                        (setting). Nothing measures it.
//
// The operator's own office is not a customer and is left out of the rows.

import type { Env } from '../db';
import type { Result } from './audit';
import { addDays, dayStartMs, israelDay, monthsIn, readPeriod, type Period } from './dates';
import { billingOf, loadOffices, type OfficeRow } from './offices';
import { loadPayments, type PaymentRow } from './payments';
import { scanUsage, sumBy, UsageSum, type CostedRow, type UsageTotals } from './pricing';
import { getSettings, type Settings } from './settings';

export type Band = 'green' | 'amber' | 'orange' | 'red' | 'na';

export function bandOf(marginPct: number | null, t: Settings['margin_thresholds']): Band {
  if (marginPct === null) return 'na';
  if (marginPct >= t.green) return 'green';
  if (marginPct >= t.amber) return 'amber';
  return marginPct >= 0 ? 'orange' : 'red';
}

/** An amount without the VAT in it, when the settings say amounts include VAT. */
export function exVat(amount: number, s: Settings): number {
  return s.prices_include_vat ? amount / (1 + s.vat_rate) : amount;
}

/** The part of a payment that belongs to [startMs, endMs). */
function recognised(p: PaymentRow, startMs: number, endMs: number): number {
  const a = Date.parse(p.period_start || '');
  const b = Date.parse(p.period_end || '');
  if (!Number.isFinite(a) || !Number.isFinite(b) || b <= a) {
    // No period on the payment: it counts whole, on the day it was recorded.
    const at = Date.parse(p.created_at);
    return Number.isFinite(at) && at >= startMs && at < endMs ? p.amount : 0;
  }
  const overlap = Math.min(b, endMs) - Math.max(a, startMs);
  return overlap > 0 ? (p.amount * overlap) / (b - a) : 0;
}

/** Whether an office takes a share of the allocated costs for a period: it is
 *  open now and existed by the period's end. */
export function takesAllocation(o: OfficeRow, period: Period): boolean {
  return o.status === 'active' && !o.archived_at && israelDay(o.created_at) <= period.to;
}

export type ProfitRow = {
  tenant_id: string;
  office_name: string;
  status: string;
  archived: boolean;
  billing_effective: string;
  is_trial: boolean;
  is_complimentary: boolean;
  revenue: number;
  ai_calls: number;
  ai_cost_usd: number | null;
  ai_cost_ils: number | null;
  ai_unpriced: boolean;
  fx_missing: boolean;
  payment_fees: number;
  allocated_costs: number;
  total_direct_costs: number | null;
  contribution: number | null;
  margin_pct: number | null;
  band: Band;
};

export type Profit = {
  rows: ProfitRow[];
  totals: Omit<ProfitRow, 'tenant_id' | 'office_name' | 'status' | 'archived' | 'billing_effective' | 'is_trial' | 'is_complimentary'>;
  outside_offices: { operator: UsageTotals; unattributed: UsageTotals };
  notes: Record<string, unknown>;
};

const pct = (part: number, whole: number): number | null => (whole > 0 ? Math.round((part / whole) * 1000) / 10 : null);

export async function computeProfit(
  env: Env,
  period: Period,
  given?: { offices?: OfficeRow[]; payments?: PaymentRow[]; settings?: Settings; usage?: CostedRow[] },
): Promise<Profit> {
  const [offices, payments, settings, usageAll] = await Promise.all([
    given?.offices ?? loadOffices(env),
    given?.payments ?? loadPayments(env),
    given?.settings ?? getSettings(env),
    given?.usage ?? scanUsage(env, period, { tenant: true }),
  ]);
  const usage = usageAll.filter((r) => r.day >= period.from && r.day <= period.to);
  const startMs = dayStartMs(period.from);
  const endMs = dayStartMs(addDays(period.to, 1));
  const months = monthsIn(period);
  const ai = sumBy(usage, (r) => r.tenant_id);

  const gross = new Map<string, number>();
  let nonIls = 0;
  for (const p of payments) {
    if ((p.currency || 'ILS') !== 'ILS') {
      // Amounts in another currency are never added to shekels.
      if (recognised(p, startMs, endMs) > 0) nonIls++;
      continue;
    }
    const part = recognised(p, startMs, endMs);
    if (part > 0) gross.set(p.tenant_id, (gross.get(p.tenant_id) || 0) + part);
  }

  const rows: ProfitRow[] = [];
  const known = new Set<string>();
  for (const o of offices) {
    known.add(o.id);
    if (o.id === env.USER_ID) continue;
    const u = ai.get(o.id)?.out();
    const revenue = Math.round(exVat(gross.get(o.id) || 0, settings));
    const allocated = takesAllocation(o, period) ? Math.round(settings.other_direct_cost_per_office_ils * months) : 0;
    // An office with nothing to show for the period is left out, unless it is open.
    if (o.status !== 'active' && !revenue && !u?.calls) continue;
    if (o.archived_at && !revenue && !u?.calls) continue;
    const fees = Math.round((revenue * settings.payment_fee_percent) / 100);
    const aiIls = u ? u.cost_ils : 0;
    const total = aiIls === null ? null : aiIls + fees + allocated;
    const contribution = total === null ? null : revenue - total;
    const margin = contribution === null ? null : pct(contribution, revenue);
    const b = billingOf(env, o);
    rows.push({
      tenant_id: o.id,
      office_name: o.name,
      status: o.status,
      archived: !!o.archived_at,
      billing_effective: b.effective,
      is_trial: b.effective === 'trialing',
      is_complimentary: b.effective === 'manual',
      revenue,
      ai_calls: u?.calls ?? 0,
      ai_cost_usd: u ? u.cost_usd : 0,
      ai_cost_ils: aiIls,
      ai_unpriced: u?.unpriced ?? false,
      fx_missing: u?.fx_missing ?? false,
      payment_fees: fees,
      allocated_costs: allocated,
      total_direct_costs: total,
      contribution,
      margin_pct: margin,
      band: bandOf(margin, settings.margin_thresholds),
    });
  }
  rows.sort((a, b) => (a.contribution ?? Infinity) - (b.contribution ?? Infinity));

  const sum = (f: (r: ProfitRow) => number) => rows.reduce((n, r) => n + f(r), 0);
  const anyNull = rows.some((r) => r.ai_cost_ils === null);
  const revenue = sum((r) => r.revenue);
  const fees = sum((r) => r.payment_fees);
  const allocated = sum((r) => r.allocated_costs);
  const aiIls = anyNull ? null : sum((r) => r.ai_cost_ils ?? 0);
  const total = aiIls === null ? null : aiIls + fees + allocated;
  const contribution = total === null ? null : revenue - total;
  const margin = contribution === null ? null : pct(contribution, revenue);

  const operator = new UsageSum();
  const unattributed = new UsageSum();
  for (const r of usage) {
    if (r.tenant_id === env.USER_ID) operator.add(r);
    else if (!known.has(r.tenant_id)) unattributed.add(r);
  }

  return {
    rows,
    totals: {
      revenue,
      ai_calls: sum((r) => r.ai_calls),
      ai_cost_usd: Math.round(sum((r) => r.ai_cost_usd ?? 0) * 1e6) / 1e6,
      ai_cost_ils: aiIls,
      ai_unpriced: rows.some((r) => r.ai_unpriced),
      fx_missing: rows.some((r) => r.fx_missing),
      payment_fees: fees,
      allocated_costs: allocated,
      total_direct_costs: total,
      contribution,
      margin_pct: margin,
      band: bandOf(margin, settings.margin_thresholds),
    },
    outside_offices: { operator: operator.out(), unattributed: unattributed.out() },
    notes: {
      revenue: {
        basis: 'measured',
        method: 'each payment spread evenly over its own period; the part inside the asked period',
        vat_removed: settings.prices_include_vat,
        vat_rate: settings.vat_rate,
        non_ils_payments_left_out: nonIls,
      },
      ai_cost_usd: { basis: 'measured', method: 'counted tokens at the model price in force on each day' },
      ai_cost_ils: { basis: 'estimated', method: 'USD at the latest exchange rate entered on or before each day' },
      payment_fees: { basis: 'estimated', percent_of_revenue: settings.payment_fee_percent },
      allocated_costs: {
        basis: 'allocated',
        per_office_per_month: settings.other_direct_cost_per_office_ils,
        months,
        who: 'offices that are open now and existed by the end of the period',
      },
      operator_office: 'left out of the rows and the totals; its AI use is under outside_offices.operator',
      unpriced_usage: 'usage of a model without a price costs nothing here; ai_unpriced marks the rows it touches',
    },
  };
}

/** GET /api/admin/profitability?from&to */
export async function profitability(env: Env, url: URL): Promise<Result> {
  const period = readPeriod(url);
  if (!period) return { status: 400, body: { error: 'bad_period' } };
  const p = await computeProfit(env, period);
  return { status: 200, body: { from: period.from, to: period.to, currency: 'ILS', ...p } };
}
