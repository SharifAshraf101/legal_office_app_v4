// The AI usage report of the admin console: calls, tokens and cost by office,
// model, feature, day or provider.
//
// The figures are counts (measured) and their cost (computed from the price
// versions; the ILS figure is an estimate — see pricing.ts). The report never
// carries a prompt, an answer, or anything else of what was asked.

import type { Env } from '../db';
import type { Result } from './audit';
import { israelDay, monthFirstDay, readPeriod } from './dates';
import { loadPlans, planOf } from './plans';
import { loadFx, loadPrices, providerOf, scanUsage, sumBy, unpricedModels, UsageSum, type CostedRow } from './pricing';
import { effectiveBudget } from './quota';

export type AiCategory =
  | 'drafting'
  | 'case_analysis'
  | 'decision_analysis'
  | 'translation'
  | 'briefing'
  | 'document_summarization'
  | 'document_classification'
  | 'whatsapp_automation'
  | 'other';

// What kind of work each counted feature is. A feature is the label usage.ts
// stored: the path of the request, or the name a background job gave itself.
// Exact labels first; then the families that share a beginning.
const EXACT: Record<string, AiCategory> = {
  '/api/draft': 'drafting',
  '/api/draft-decision': 'drafting',
  '/api/suggest-action': 'case_analysis',
  '/api/split-decision': 'decision_analysis',
  '/api/translate': 'translation',
  '/api/briefing': 'briefing',
  '/api/briefing-argument': 'briefing',
  'mail-inbox': 'document_classification',
  'prospect-bot': 'whatsapp_automation',
};
const PREFIX: Array<[string, AiCategory]> = [
  ['doc-pipeline:', 'document_summarization'],
  ['/api/mail/', 'document_classification'],
  ['/api/netmishpat/', 'document_classification'],
];

export function categoryOf(feature: string): AiCategory {
  const exact = EXACT[feature];
  if (exact) return exact;
  for (const [start, category] of PREFIX) {
    if (feature.startsWith(start)) return category;
  }
  return 'other';
}

const GROUPS = ['office', 'model', 'feature', 'day', 'provider'] as const;
type Group = (typeof GROUPS)[number];

/** GET /api/admin/ai?from&to&group&tenantId&model&feature */
export async function aiReport(env: Env, url: URL): Promise<Result> {
  const period = readPeriod(url);
  if (!period) return { status: 400, body: { error: 'bad_period' } };
  const group = ((url.searchParams.get('group') || 'office').trim() || 'office') as Group;
  if (!GROUPS.includes(group)) return { status: 400, body: { error: 'bad_group' } };
  const filter = {
    ...period,
    tenantId: (url.searchParams.get('tenantId') || '').trim() || undefined,
    model: (url.searchParams.get('model') || '').trim() || undefined,
    feature: (url.searchParams.get('feature') || '').trim() || undefined,
  };

  const [prices, fx] = await Promise.all([loadPrices(env), loadFx(env)]);
  const rows = await scanUsage(env, filter, { tenant: group === 'office', feature: group === 'feature' }, prices, fx);

  const total = new UsageSum();
  for (const r of rows) total.add(r);

  const keyOf: Record<Group, (r: CostedRow) => string> = {
    office: (r) => r.tenant_id,
    model: (r) => r.model,
    feature: (r) => r.feature,
    day: (r) => r.day,
    provider: (r) => providerOf(r.model),
  };
  const sums = [...sumBy(rows, keyOf[group]).entries()];

  let out: Array<Record<string, unknown>>;
  let categories: Array<Record<string, unknown>> | undefined;
  let budgetMonth: string | undefined;

  if (group === 'office') {
    // The budget is a monthly one, so what is left of it is always told for the
    // running month (Israel) — whatever period the report itself covers.
    const today = israelDay();
    budgetMonth = today.slice(0, 7);
    const [offices, plans, monthRows] = await Promise.all([
      env.CONTROL_DB.prepare('SELECT id, name, plan_id, ai_budget_usd FROM tenant').all<{
        id: string;
        name: string;
        plan_id: string | null;
        ai_budget_usd: number | null;
      }>(),
      loadPlans(env),
      scanUsage(env, { from: monthFirstDay(today), to: today, tenantId: filter.tenantId }, { tenant: true }, prices, fx),
    ]);
    const byId = new Map((offices.results ?? []).map((o) => [o.id, o]));
    const month = sumBy(monthRows, (r) => r.tenant_id);
    out = sums.map(([tenantId, s]) => {
      const o = byId.get(tenantId);
      const isOperator = tenantId === env.USER_ID;
      const plan = o ? planOf(plans, o.plan_id) : null;
      const budget = o && !isOperator ? effectiveBudget(o.ai_budget_usd, plan?.ai_budget_usd) : null;
      const used = month.get(tenantId)?.out().cost_usd ?? 0;
      return {
        tenant_id: tenantId,
        // Null for usage that belongs to no office in the registry ('unknown',
        // or an office that was rejected since).
        office_name: o?.name ?? null,
        is_operator: isOperator,
        ...s.out(),
        budget_usd: budget,
        overage_policy: o && !isOperator ? (plan?.overage_policy ?? 'allow') : null,
        month_cost_usd: used,
        remaining_usd: budget === null ? null : Math.round((budget - used) * 1e6) / 1e6,
        used_pct: budget === null ? null : budget > 0 ? Math.round((used / budget) * 1000) / 10 : used > 0 ? 100 : 0,
      };
    });
    out.sort((a, b) => Number(b.cost_usd ?? 0) - Number(a.cost_usd ?? 0));
  } else if (group === 'model') {
    out = sums.map(([model, s]) => ({ model, provider: providerOf(model), ...s.out() }));
    out.sort((a, b) => Number(b.cost_usd ?? 0) - Number(a.cost_usd ?? 0));
  } else if (group === 'feature') {
    out = sums.map(([feature, s]) => ({ feature, category: categoryOf(feature), ...s.out() }));
    out.sort((a, b) => Number(b.cost_usd ?? 0) - Number(a.cost_usd ?? 0));
    categories = [...sumBy(rows, (r) => categoryOf(r.feature)).entries()]
      .map(([category, s]) => ({ category, ...s.out() }))
      .sort((a, b) => Number(b.cost_usd ?? 0) - Number(a.cost_usd ?? 0));
  } else if (group === 'day') {
    out = sums.map(([day, s]) => ({ day, ...s.out() })).sort((a, b) => String(a.day).localeCompare(String(b.day)));
  } else {
    out = sums.map(([provider, s]) => ({ provider, ...s.out() }));
    out.sort((a, b) => Number(b.cost_usd ?? 0) - Number(a.cost_usd ?? 0));
  }

  return {
    status: 200,
    body: {
      from: period.from,
      to: period.to,
      group,
      rows: out,
      ...(categories ? { categories } : {}),
      ...(budgetMonth ? { budget_month: budgetMonth } : {}),
      totals: total.out(),
      unpriced_models: unpricedModels(rows),
      // Every ILS figure here is USD at the rate the operator entered.
      estimated: true,
    },
  };
}
