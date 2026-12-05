// The first screen of the admin console: how many offices, what they pay, what
// was collected, what the AI cost, and what needs attention — for a period,
// beside the same figures for the period before, and month by month for the
// last twelve months.
//
// Every figure is read from the registry, the payment ledger and the usage
// counts. One that cannot be worked out is null (with the reason beside it);
// none is filled in.

import type { Env } from '../db';
import type { Result } from './audit';
import { countAlerts, deriveAlerts } from './alerts';
import { addDays, addMonths, dayStartMs, israelDay, monthFirstDay, monthsIn, previousPeriod, readPeriod, type Period } from './dates';
import { billingOf, isOutstanding, loadOffices, type OfficeRow } from './offices';
import { loadPayments, type PaymentRow } from './payments';
import { exVat, takesAllocation } from './profit';
import { scanUsage, UsageSum, type CostedRow } from './pricing';
import { getSettings, type Settings } from './settings';

function periodFigures(
  env: Env,
  p: Period,
  offices: OfficeRow[],
  payments: PaymentRow[],
  usage: CostedRow[],
  settings: Settings,
) {
  const startIso = new Date(dayStartMs(p.from)).toISOString();
  const endIso = new Date(dayStartMs(addDays(p.to, 1))).toISOString();

  let collected = 0;
  let paymentsCount = 0;
  let nonIls = 0;
  for (const pay of payments) {
    if (pay.created_at < startIso || pay.created_at >= endIso) continue;
    if ((pay.currency || 'ILS') !== 'ILS') {
      nonIls++; // never added to shekels
      continue;
    }
    collected += Number(pay.amount) || 0;
    paymentsCount++;
  }

  const all = new UsageSum();
  const officesAi = new UsageSum();
  const operatorAi = new UsageSum();
  for (const r of usage) {
    if (r.day < p.from || r.day > p.to) continue;
    all.add(r);
    (r.tenant_id === env.USER_ID ? operatorAi : officesAi).add(r);
  }

  const customers = offices.filter((o) => o.id !== env.USER_ID);
  const newOffices = customers.filter((o) => {
    const d = israelDay(o.created_at);
    return d >= p.from && d <= p.to;
  }).length;

  // Contribution on a cash basis: what was collected, less what the offices'
  // AI cost, the fee estimate and the allocated costs. The operator's own
  // office is not a customer, so its AI use is not set against the takings.
  const collectedExVat = Math.round(exVat(collected, settings));
  const fees = Math.round((collectedExVat * settings.payment_fee_percent) / 100);
  const allocated = Math.round(
    settings.other_direct_cost_per_office_ils * monthsIn(p) * customers.filter((o) => takesAllocation(o, p)).length,
  );
  const ai = officesAi.out();
  const contribution = ai.cost_ils === null ? null : collectedExVat - ai.cost_ils - fees - allocated;

  return {
    collected,
    collectedExVat,
    paymentsCount,
    nonIls,
    newOffices,
    all: all.out(),
    officesAi: ai,
    operatorAi: operatorAi.out(),
    contribution,
    // Why there is no figure: the AI cost could not be put in shekels.
    contributionReason: contribution !== null ? null : ai.fx_missing ? 'fx_missing' : 'ai_unpriced',
    components: { collected_ex_vat: collectedExVat, ai_cost_ils: ai.cost_ils, payment_fees: fees, allocated_costs: allocated },
  };
}

/** GET /api/admin/overview?from&to */
export async function overview(env: Env, url: URL): Promise<Result> {
  const period = readPeriod(url);
  if (!period) return { status: 400, body: { error: 'bad_period' } };
  const previous = previousPeriod(period);
  const today = israelDay();
  const thisMonth = today.slice(0, 7);
  const seriesFrom = monthFirstDay(addMonths(thisMonth, -11));
  const usageFrom = previous.from < seriesFrom ? previous.from : seriesFrom;
  const usageTo = period.to > today ? period.to : today;

  const [offices, payments, settings, usage, alerts] = await Promise.all([
    loadOffices(env),
    loadPayments(env),
    getSettings(env),
    scanUsage(env, { from: usageFrom, to: usageTo }, { tenant: true }),
    deriveAlerts(env),
  ]);

  // ---- the offices as they stand now ---------------------------------------
  const byStatus = { pending: 0, active: 0, suspended: 0, archived: 0 };
  const byBilling = { trialing: 0, active: 0, past_due: 0, expired: 0, canceled: 0, manual: 0 };
  let total = 0;
  let outstanding = 0;
  let outstandingAmount = 0;
  let mrr = 0;
  for (const o of offices) {
    if (o.id === env.USER_ID) continue;
    total++;
    if (o.archived_at) {
      byStatus.archived++;
      continue;
    }
    if (o.status === 'pending' || o.status === 'active' || o.status === 'suspended') byStatus[o.status]++;
    // Billing standing is counted for open offices only: a pending or
    // suspended office is not using the system, whatever its dates say.
    if (o.status !== 'active') continue;
    const b = billingOf(env, o);
    byBilling[b.effective]++;
    const price = b.priceCurrency === 'ILS' ? b.priceAmount : 0;
    if (b.effective === 'active' || b.effective === 'past_due') mrr += price;
    if (isOutstanding(o, b)) {
      outstanding++;
      outstandingAmount += price;
    }
  }

  const now = periodFigures(env, period, offices, payments, usage, settings);
  const before = periodFigures(env, previous, offices, payments, usage, settings);

  // ---- month by month, the last twelve --------------------------------------
  const series = [];
  for (let i = 0; i < 12; i++) {
    const month = addMonths(thisMonth, i - 11);
    const first = monthFirstDay(month);
    const f = periodFigures(env, { from: first, to: addDays(monthFirstDay(addMonths(month, 1)), -1) }, offices, payments, usage, settings);
    series.push({
      month,
      collected: f.collected,
      payments_count: f.paymentsCount,
      ai_calls: f.all.calls,
      ai_cost_usd: f.all.cost_usd,
      ai_cost_ils: f.all.cost_ils,
      ai_unpriced: f.all.unpriced,
      new_offices: f.newOffices,
    });
  }

  // The running month against what the operator means to spend on AI in a month.
  const monthNow = series[series.length - 1]!;
  const budget = settings.platform_ai_monthly_budget_usd;

  return {
    status: 200,
    body: {
      generated_at: new Date().toISOString(),
      period,
      previous_period: previous,
      currency: 'ILS',
      offices: {
        total,
        by_status: byStatus,
        by_billing: byBilling,
        paying: byBilling.active + byBilling.past_due,
        trial: byBilling.trialing,
        pending: byStatus.pending,
        complimentary: byBilling.manual,
        outstanding,
        new_in_period: now.newOffices,
        new_in_previous_period: before.newOffices,
      },
      revenue: {
        mrr,
        collected: now.collected,
        collected_previous: before.collected,
        collected_ex_vat: now.collectedExVat,
        collected_ex_vat_previous: before.collectedExVat,
        payments_count: now.paymentsCount,
        payments_count_previous: before.paymentsCount,
        outstanding_amount: outstandingAmount,
        // One month's price for each office that owes — not an invoice.
        outstanding_estimated: true,
        non_ils_payments: now.nonIls,
      },
      ai: {
        calls: now.all.calls,
        calls_previous: before.all.calls,
        cost_usd: now.all.cost_usd,
        cost_usd_previous: before.all.cost_usd,
        cost_ils: now.all.cost_ils,
        cost_ils_previous: before.all.cost_ils,
        unpriced: now.all.unpriced,
        fx_missing: now.all.fx_missing,
        estimated: true,
        by_scope: { offices: now.officesAi, operator: now.operatorAi },
        previous_by_scope: { offices: before.officesAi, operator: before.operatorAi },
        platform_budget: {
          month: thisMonth,
          budget_usd: budget,
          cost_usd: monthNow.ai_cost_usd,
          used_pct:
            budget === null || monthNow.ai_cost_usd === null
              ? null
              : budget > 0
                ? Math.round((monthNow.ai_cost_usd / budget) * 1000) / 10
                : monthNow.ai_cost_usd > 0
                  ? 100
                  : 0,
        },
      },
      contribution: {
        amount: now.contribution,
        amount_previous: before.contribution,
        reason: now.contributionReason,
        reason_previous: before.contributionReason,
        estimated: true,
        components: now.components,
        components_previous: before.components,
      },
      alerts: countAlerts(alerts),
      series,
    },
  };
}
