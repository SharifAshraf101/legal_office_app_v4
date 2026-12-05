// Typed client for every `/api/admin/*` endpoint of the Worker.
// The types mirror docs/super-admin-api.md exactly — field names, nullability,
// units (ILS = agorot integers, USD = dollars). Build screens from these types
// and from that document only.
//
// Usage (inside the console):
//   const { api } = useAdmin();
//   const { data, error, loading, reload } = useLoad(() => api.overview(period), [period.from, period.to]);
//   await api.deactivate({ tenantId, reason });
//
// Errors: every failure throws an `AdminApiError` with `status` and `code`
// (the API's `error` string; `network` when the request did not arrive).
// `apiErrorText(err, t)` (components/admin/AdminContext) turns it into a
// sentence in the interface language. A 401 also calls `onUnauthorized`, which
// sends the page back to its gate.

// ---------------------------------------------------------------------------
// Shared shapes
// ---------------------------------------------------------------------------

export interface UsageTotals {
  calls: number;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_write_tokens: number;
  /** null = none of this usage has a model price */
  cost_usd: number | null;
  /** agorot, estimated; null when cost_usd is null or fx_missing */
  cost_ils: number | null;
  /** true = some usage has no price; cost_usd is then a lower bound */
  unpriced: boolean;
  /** true = a day with a cost has no exchange rate on or before it */
  fx_missing: boolean;
}

export type BillingStored = 'trialing' | 'active' | 'canceled' | 'manual';
export type BillingEffective = 'trialing' | 'active' | 'past_due' | 'expired' | 'canceled' | 'manual';

export interface Billing {
  /** legacy label: 'standard' | 'monthly' | 'annual' | 'operator' */
  plan: string;
  status: BillingStored;
  effective: BillingEffective;
  entitled_until: string | null;
  /** negative when lapsed; null = no end (manual, operator) */
  days_left: number | null;
  in_grace: boolean;
  /** true = the office is read-only */
  blocked: boolean;
  /** agorot; the price that applies */
  price_amount: number;
  price_currency: string;
}

export type OfficeStatus = 'pending' | 'active' | 'suspended';
export type OveragePolicy = 'block' | 'allow';
export type OfficeLang = 'he' | 'ar' | 'en';

export interface Office {
  id: string;
  name: string;
  slug: string | null;
  status: OfficeStatus;
  data_db_name: string | null;
  created_at: string;
  approved_at: string | null;
  plan: string;
  billing_status: string;
  trial_ends_at: string | null;
  paid_until: string | null;
  /** the stored column (0 when never set) — show `billing.price_amount` */
  price_amount: number;
  price_currency: string;
  billing_note: string | null;
  owner_email: string | null;
  owner_name: string | null;
  last_period_start: string | null;
  last_period_end: string | null;
  last_paid_at: string | null;
  billing: Billing;
  is_operator: boolean;
  users_count: number;
  phone: string | null;
  preferred_lang: OfficeLang | null;
  admin_note: string | null;
  suspended_at: string | null;
  suspend_reason: string | null;
  archived_at: string | null;
  /** good to about an hour; null = not seen since this shipped */
  last_activity_at: string | null;
  plan_id: string | null;
  effective_plan_id: string | null;
  plan_name_he: string | null;
  plan_name_ar: string | null;
  plan_name_en: string | null;
  ai_calls_month: number;
  /** null = all of it unpriced */
  ai_cost_month_usd: number | null;
  ai_cost_month_unpriced: boolean;
  /** EFFECTIVE monthly budget; null = no limit */
  ai_budget_usd: number | null;
  ai_budget_source: 'office' | 'plan' | null;
  ai_budget_override_usd: number | null;
  ai_overage_policy: OveragePolicy | null;
  ai_remaining_usd: number | null;
  ai_quota_used_pct: number | null;
}

export interface AdminUser {
  id: string;
  name: string | null;
  email: string | null;
  /** 'owner' | 'staff' */
  role: string;
  tenant_id: string;
  office_name: string | null;
  created_at: string | null;
  /** start of the newest session the account still has — not a sign-in log */
  last_sign_in_at: string | null;
}

export interface Payment {
  id: string;
  tenant_id: string;
  /** null if the office no longer exists; absent in the office detail */
  office_name?: string | null;
  /** agorot */
  amount: number;
  currency: string;
  /** always 'manual' */
  method: string;
  reference: string | null;
  period_start: string | null;
  period_end: string | null;
  note: string | null;
  created_at: string;
}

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

export interface AuditRow {
  id: string;
  at: string;
  /** the admin's e-mail, 'admin-token', or 'system' */
  actor: string;
  action: string;
  target_type: string;
  target_id: string;
  tenant_id: string | null;
  office_name: string | null;
  prev: Record<string, unknown> | null;
  next: Record<string, unknown> | null;
  reason: string | null;
  result: 'ok' | 'error';
  ip: string;
  user_agent: string;
}

// ---------------------------------------------------------------------------
// Overview
// ---------------------------------------------------------------------------

export type SeverityCounts = { info: number; warning: number; critical: number };
export type AlertCounts = { open: SeverityCounts; acknowledged: SeverityCounts; resolved: SeverityCounts };

export interface ContributionComponents {
  collected_ex_vat: number;
  ai_cost_ils: number | null;
  payment_fees: number;
  allocated_costs: number;
}

export interface OverviewSeriesPoint {
  month: string;
  collected: number;
  payments_count: number;
  ai_calls: number;
  ai_cost_usd: number | null;
  ai_cost_ils: number | null;
  ai_unpriced: boolean;
  new_offices: number;
}

export interface Overview {
  generated_at: string;
  period: { from: string; to: string };
  previous_period: { from: string; to: string };
  currency: 'ILS';
  offices: {
    total: number;
    by_status: { pending: number; active: number; suspended: number; archived: number };
    by_billing: { trialing: number; active: number; past_due: number; expired: number; canceled: number; manual: number };
    paying: number;
    trial: number;
    pending: number;
    complimentary: number;
    outstanding: number;
    new_in_period: number;
    new_in_previous_period: number;
  };
  revenue: {
    mrr: number;
    collected: number;
    collected_previous: number;
    collected_ex_vat: number;
    collected_ex_vat_previous: number;
    payments_count: number;
    payments_count_previous: number;
    outstanding_amount: number;
    outstanding_estimated: true;
    non_ils_payments: number;
  };
  ai: {
    calls: number;
    calls_previous: number;
    cost_usd: number | null;
    cost_usd_previous: number | null;
    cost_ils: number | null;
    cost_ils_previous: number | null;
    unpriced: boolean;
    fx_missing: boolean;
    estimated: true;
    by_scope: { offices: UsageTotals; operator: UsageTotals };
    previous_by_scope: { offices: UsageTotals; operator: UsageTotals };
    platform_budget: {
      month: string;
      budget_usd: number | null;
      cost_usd: number | null;
      used_pct: number | null;
    };
  };
  contribution: {
    amount: number | null;
    amount_previous: number | null;
    reason: null | 'fx_missing' | 'ai_unpriced';
    reason_previous: null | 'fx_missing' | 'ai_unpriced';
    estimated: true;
    components: ContributionComponents;
    components_previous: ContributionComponents;
  };
  alerts: AlertCounts;
  /** exactly 12 items, oldest first, the running month last */
  series: OverviewSeriesPoint[];
}

// ---------------------------------------------------------------------------
// Offices
// ---------------------------------------------------------------------------

export type OfficeStatusFilter = 'all' | 'pending' | 'active' | 'suspended' | 'archived';
export type OfficeBillingFilter =
  | 'trialing'
  | 'active'
  | 'paying'
  | 'past_due'
  | 'expired'
  | 'canceled'
  | 'manual'
  | 'outstanding';
export type OfficeSort =
  | 'created_desc'
  | 'created_asc'
  | 'name'
  | 'activity_desc'
  | 'ai_cost_desc'
  | 'paid_until_asc';

export interface OfficesQuery {
  q?: string;
  status?: OfficeStatusFilter;
  billing?: OfficeBillingFilter;
  plan?: string;
  sort?: OfficeSort;
  /** 1–500. Not sent: all matching offices. */
  limit?: number;
  offset?: number;
}

export interface OfficesResponse {
  offices: Office[];
  total: number;
  limit: number | null;
  offset: number;
  counts: {
    /** includes the operator office */
    status: { all: number; pending: number; active: number; suspended: number; archived: number };
    /** does not include the operator office */
    billing: {
      trialing: number;
      active: number;
      paying: number;
      past_due: number;
      expired: number;
      canceled: number;
      manual: number;
      outstanding: number;
    };
  };
}

export interface OfficeAiMonth extends UsageTotals {
  month: string;
  budget_usd: number | null;
  budget_source: 'office' | 'plan' | null;
  overage_policy: OveragePolicy | null;
  remaining_usd: number | null;
  used_pct: number | null;
}

export interface OfficeDetail {
  office: Office;
  users: AdminUser[];
  /** the last 100, newest first (no office_name here) */
  payments: Payment[];
  ai: {
    from: string;
    to: string;
    by_month: Array<{ month: string } & UsageTotals>;
    by_model: Array<{ model: string } & UsageTotals>;
    by_feature: Array<{ feature: string; category: AiCategory } & UsageTotals>;
    month: OfficeAiMonth;
  };
  terms: Array<{ version: string; accepted_at: string; email: string }>;
  /** the last 100 for this office, newest first */
  audit: AuditRow[];
}

export interface OfficeUpdateBody {
  tenantId: string;
  name?: string;
  phone?: string | null;
  preferredLang?: OfficeLang | null;
  adminNote?: string | null;
  aiBudgetUsd?: number | null;
  planId?: string | null;
  /** with planId: also set the office's price to the plan's — reason required */
  applyPlanPrice?: boolean;
  reason?: string;
}

export interface TenantReasonBody {
  tenantId: string;
  reason?: string;
}

export interface BillingBody {
  tenantId: string;
  /** record a payment received: 1–60 */
  months?: number;
  /** agorot; default = monthly price × months */
  amount?: number;
  currency?: string;
  reference?: string;
  note?: string;
  /** the legacy label (not plan_id) */
  plan?: string;
  /** agorot, ≥ 0 — reason required */
  priceAmount?: number;
  billingNote?: string;
  /** 1–365 — reason required */
  trialDays?: number;
  /** true: access without payment (reason required); false: end it */
  manual?: boolean;
  cancel?: boolean;
  reactivate?: boolean;
  reason?: string;
}

// ---------------------------------------------------------------------------
// Users, plans, payments
// ---------------------------------------------------------------------------

export interface UsersResponse {
  users: AdminUser[];
  total: number;
  limit: number;
  offset: number;
}

export type PlanStatus = 'active' | 'inactive' | 'archived';

export interface Plan {
  id: string;
  name_he: string;
  name_ar: string;
  name_en: string;
  description: string;
  /** agorot */
  monthly_price: number;
  /** agorot */
  annual_price: number;
  currency: string;
  included_users: number;
  max_users: number | null;
  /** null = no limit */
  ai_budget_usd: number | null;
  overage_policy: OveragePolicy;
  status: PlanStatus;
  created_at: string;
  updated_at: string;
}

export interface PlansResponse {
  plans: Array<Plan & { offices_count: number }>;
  default_plan_id: 'standard';
}

export interface PlanBody {
  id?: string;
  nameHe?: string;
  nameAr?: string;
  nameEn?: string;
  description?: string;
  monthlyPrice?: number;
  annualPrice?: number;
  currency?: string;
  includedUsers?: number;
  maxUsers?: number | null;
  aiBudgetUsd?: number | null;
  overagePolicy?: OveragePolicy;
  status?: PlanStatus;
  reason?: string;
}

export interface PaymentsQuery {
  tenantId?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}

export interface PaymentsResponse {
  payments: Payment[];
  from: string | null;
  to: string | null;
  limit: number;
  offset: number;
  totals: {
    count: number;
    /** agorot; ILS payments only */
    amount_ils: number;
    by_currency: Array<{ currency: string; count: number; amount: number }>;
  };
}

/** A hand-typed request for payment. A record only: it never changes an office's access. */
export interface Charge {
  id: string;
  tenant_id: string;
  /** null if the office no longer exists */
  office_name: string | null;
  /** agorot */
  amount: number;
  currency: string;
  description: string;
  period_start: string | null;
  period_end: string | null;
  due_date: string;
  status: 'open' | 'paid' | 'canceled';
  /** open and past its due day */
  overdue: boolean;
  payment_id: string | null;
  closed_at: string | null;
  closed_by: string | null;
  close_note: string | null;
  created_at: string;
  created_by: string;
}

export interface ChargesQuery {
  tenantId?: string;
  /** open | overdue | paid | canceled | all */
  status?: string;
  limit?: number;
  offset?: number;
}

export interface ChargesResponse {
  charges: Charge[];
  today: string;
  limit: number;
  offset: number;
  /** rows matching the filters */
  count: number;
  /** open charges of the office filter, whatever the status filter; amounts in agorot, ILS only */
  totals: {
    open_count: number;
    overdue_count: number;
    open_amount_ils: number;
    overdue_amount_ils: number;
    non_ils_open: number;
  };
}

export type ChargeBody =
  | {
      action: 'create';
      tenantId: string;
      /** agorot, > 0 */
      amount: number;
      dueDate: string;
      description?: string;
      periodStart?: string;
      periodEnd?: string;
      currency?: string;
      reason?: string;
    }
  | { action: 'paid'; id: string; paymentId?: string; note?: string }
  /** reason required */
  | { action: 'cancel' | 'reopen'; id: string; reason: string };

// ---------------------------------------------------------------------------
// AI usage, model prices, exchange rate
// ---------------------------------------------------------------------------

export type AiGroup = 'office' | 'model' | 'feature' | 'day' | 'provider';

export interface AiQuery {
  from?: string;
  to?: string;
  tenantId?: string;
  model?: string;
  feature?: string;
}

export type AiOfficeRow = UsageTotals & {
  /** can be 'unknown' or the id of an office that no longer exists */
  tenant_id: string;
  office_name: string | null;
  is_operator: boolean;
  /** the four below always speak of the running Israel month (`budget_month`) */
  budget_usd: number | null;
  overage_policy: OveragePolicy | null;
  month_cost_usd: number;
  remaining_usd: number | null;
  used_pct: number | null;
};
export type AiModelRow = UsageTotals & { model: string; provider: string };
export type AiFeatureRow = UsageTotals & { feature: string; category: AiCategory };
export type AiDayRow = UsageTotals & { day: string };
export type AiProviderRow = UsageTotals & { provider: 'anthropic' | 'openai' | 'google' | 'other' };

export interface AiRowByGroup {
  office: AiOfficeRow;
  model: AiModelRow;
  feature: AiFeatureRow;
  day: AiDayRow;
  provider: AiProviderRow;
}

export interface UnpricedModel {
  model: string;
  calls: number;
  first_day: string;
  last_day: string;
}

export interface AiResponse<G extends AiGroup = AiGroup> {
  from: string;
  to: string;
  group: G;
  rows: Array<AiRowByGroup[G]>;
  /** only with group=feature */
  categories?: Array<{ category: AiCategory } & UsageTotals>;
  /** only with group=office: the month the budget figures speak of */
  budget_month?: string;
  totals: UsageTotals;
  unpriced_models: UnpricedModel[];
  /** applies to every cost_ils */
  estimated: true;
}

/** `GET /api/admin/usage` — the old endpoint, unchanged shape. */
export interface LegacyUsageResponse {
  month: string;
  rows: Array<{
    tenant_id: string;
    model: string;
    calls: number;
    input_tokens: number;
    output_tokens: number;
    cache_read_tokens: number;
    cache_write_tokens: number;
  }>;
  prices: Array<{ model: string; input_usd: number; output_usd: number; updated_at: string }>;
}

export type PriceVersionStatus = 'active' | 'disabled' | 'archived';

export interface PriceVersion {
  id: string;
  provider: string;
  model: string;
  /** USD per million tokens */
  input_usd: number;
  output_usd: number;
  /** null falls back to the input price */
  cache_read_usd: number | null;
  cache_write_usd: number | null;
  effective_from: string;
  source_url: string | null;
  note: string | null;
  status: PriceVersionStatus;
  created_at: string;
  created_by: string;
}

export interface ModelPricesResponse {
  /** all of them, newest effective_from first */
  versions: Array<PriceVersion & { current: boolean }>;
  models_without_price: Array<{
    model: string;
    provider: string;
    first_day: string;
    last_day: string;
    calls: number;
    reason: 'no_version' | 'usage_before_first_version';
    first_version_from: string | null;
  }>;
  today: string;
}

export interface ModelPriceCreateBody {
  model: string;
  inputUsd: number;
  outputUsd: number;
  cacheReadUsd?: number | null;
  cacheWriteUsd?: number | null;
  effectiveFrom?: string;
  provider?: string;
  sourceUrl?: string;
  note?: string;
  /** with a reason: allow a date before today / before the newest version */
  allowBackdate?: boolean;
  reason?: string;
}

export interface ModelPriceStatusBody {
  id: string;
  status: PriceVersionStatus;
  reason?: string;
}

export interface FxRate {
  day: string;
  /** ILS per 1 USD */
  usd_ils: number;
  source: string | null;
  created_at: string;
  created_by: string;
}

export interface FxResponse {
  /** newest day first */
  rates: FxRate[];
  /** the rate used for today; null when none was ever entered */
  current: FxRate | null;
  today: string;
}

export interface FxBody {
  day?: string;
  usdIls: number;
  source?: string;
  reason?: string;
}

// ---------------------------------------------------------------------------
// Profitability
// ---------------------------------------------------------------------------

export type MarginBand = 'green' | 'amber' | 'orange' | 'red' | 'na';

export interface ProfitFigures {
  /** agorot recognised in the period */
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
  /** null when revenue is 0 */
  margin_pct: number | null;
  band: MarginBand;
}

export interface ProfitRow extends ProfitFigures {
  tenant_id: string;
  office_name: string;
  status: string;
  archived: boolean;
  billing_effective: string;
  is_trial: boolean;
  is_complimentary: boolean;
}

export interface ProfitabilityResponse {
  from: string;
  to: string;
  currency: 'ILS';
  /** sorted by contribution, lowest first */
  rows: ProfitRow[];
  totals: ProfitFigures;
  /** AI use not in the rows or the totals */
  outside_offices: { operator: UsageTotals; unattributed: UsageTotals };
  notes: {
    revenue: {
      basis: 'measured';
      method: string;
      vat_removed: boolean;
      vat_rate: number;
      non_ils_payments_left_out: number;
    };
    ai_cost_usd: { basis: 'measured'; method: string };
    ai_cost_ils: { basis: 'estimated'; method: string };
    payment_fees: { basis: 'estimated'; percent_of_revenue: number };
    allocated_costs: { basis: 'allocated'; per_office_per_month: number; months: number; who: string };
    operator_office: string;
    unpriced_usage: string;
  };
}

// ---------------------------------------------------------------------------
// Alerts
// ---------------------------------------------------------------------------

export type AlertSeverity = 'info' | 'warning' | 'critical';
export type AlertState = 'open' | 'acknowledged' | 'resolved';
export type AlertType =
  | 'pending_approval'
  | 'trial_expiring'
  | 'trial_expired'
  | 'payment_past_due'
  | 'subscription_expired'
  | 'subscription_expiring'
  | 'ai_quota_warning'
  | 'ai_quota_exceeded'
  | 'ai_model_unpriced'
  | 'ai_cost_spike'
  | 'negative_contribution'
  | 'fx_missing';

export interface AdminAlert {
  /** stable for one occurrence */
  key: string;
  /** one of AlertType; a string so a type added later does not break the page */
  type: string;
  severity: AlertSeverity;
  tenant_id: string | null;
  office_name: string | null;
  params: Record<string, unknown>;
  created_at: string | null;
  state: AlertState;
  state_by: string | null;
  state_at: string | null;
  state_note: string | null;
}

export interface AlertsResponse {
  /** critical first, then warning, then info */
  alerts: AdminAlert[];
  /** over all alerts, whatever `status` */
  counts: AlertCounts;
  generated_at: string;
}

export interface AlertBody {
  key: string;
  status: 'acknowledged' | 'resolved' | 'open';
  note?: string;
}

export interface AlertUpdateResponse {
  ok: true;
  key: string;
  state: string;
  state_by: string;
  state_at: string;
  state_note: string | null;
}

// ---------------------------------------------------------------------------
// Audit, settings
// ---------------------------------------------------------------------------

export interface AuditQuery {
  tenantId?: string;
  /** an exact action, or a prefix ending in a dot (`billing.`) */
  action?: string;
  /** exact: `admin-token`, or the admin's e-mail in lower case */
  actor?: string;
  from?: string;
  to?: string;
  limit?: number;
  offset?: number;
}

export interface AuditResponse {
  /** newest first */
  audit: AuditRow[];
  total: number;
  limit: number;
  offset: number;
}

export interface Settings {
  /** 1–6 numbers, each 1–100 */
  quota_thresholds: number[];
  /** 0 ≤ amber < green ≤ 100 */
  margin_thresholds: { green: number; amber: number };
  /** shown on the overview; limits nothing */
  platform_ai_monthly_budget_usd: number | null;
  /** true = every office's AI calls are refused (not the operator's) */
  ai_emergency_off: boolean;
  prices_include_vat: boolean;
  /** 0 ≤ rate < 1 */
  vat_rate: number;
  /** AGOROT per office per month — an allocation */
  other_direct_cost_per_office_ils: number;
  /** 0–100 */
  payment_fee_percent: number;
}

export type SettingKey = keyof Settings;

export interface SettingsResponse {
  settings: Settings;
  defaults: Settings;
  /** only the keys that were ever saved */
  saved: Record<string, { updated_at: string; updated_by: string }>;
}

// ---------------------------------------------------------------------------
// Client
// ---------------------------------------------------------------------------

export class AdminApiError extends Error {
  /** HTTP status; 0 when the request did not arrive */
  status: number;
  /** the API's `error` string, or `network` / `bad_response` */
  code: string;
  /** the rest of the error body (`field`, `latest_effective_from`, `detail`…) */
  data: Record<string, unknown>;
  constructor(status: number, code: string, data: Record<string, unknown> = {}) {
    super(code);
    this.name = 'AdminApiError';
    this.status = status;
    this.code = code;
    this.data = data;
  }
}

type QueryValue = string | number | boolean | null | undefined;

export interface AdminApiOptions {
  token: string;
  /** default: NEXT_PUBLIC_WORKER_URL */
  baseUrl?: string;
  /** called on any 401, before the error is thrown */
  onUnauthorized?: () => void;
}

export function createAdminApi({ token, baseUrl, onUnauthorized }: AdminApiOptions) {
  const base = (baseUrl ?? process.env.NEXT_PUBLIC_WORKER_URL ?? '').replace(/\/$/, '');

  async function request<T>(method: 'GET' | 'POST', path: string, query?: object, body?: unknown): Promise<T> {
    const qs = new URLSearchParams();
    for (const [key, value] of Object.entries((query || {}) as Record<string, QueryValue>)) {
      if (value === undefined || value === null || value === '') continue;
      qs.set(key, String(value));
    }
    const url = `${base}/api/admin/${path}${qs.toString() ? `?${qs}` : ''}`;
    let res: Response;
    try {
      res = await fetch(url, {
        method,
        headers:
          method === 'POST'
            ? { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
            : { Authorization: `Bearer ${token}` },
        body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
      });
    } catch {
      throw new AdminApiError(0, 'network');
    }
    const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    if (res.status === 401) {
      onUnauthorized?.();
      throw new AdminApiError(401, 'unauthorized');
    }
    if (!res.ok) {
      const { error, ...rest } = data || {};
      throw new AdminApiError(res.status, typeof error === 'string' && error ? error : 'bad_response', rest);
    }
    if (!data) throw new AdminApiError(res.status, 'bad_response');
    return data as T;
  }

  const get = <T,>(path: string, query?: object) => request<T>('GET', path, query);
  const post = <T,>(path: string, body?: unknown) => request<T>('POST', path, undefined, body);

  return {
    // -- overview
    overview: (period?: { from?: string; to?: string }) =>
      get<Overview>('overview', { from: period?.from, to: period?.to }),

    // -- offices
    offices: (query: OfficesQuery = {}) => get<OfficesResponse>('offices', query),
    office: (tenantId: string) => get<OfficeDetail>('office', { tenantId }),
    officeUpdate: (body: OfficeUpdateBody) =>
      post<{ ok: true; tenantId: string; changed: boolean; office: Office }>('office-update', body),
    /** opens a pending office, or gives a suspended one its access back */
    approve: (body: TenantReasonBody) =>
      post<{ ok: true; tenantId: string; dataDbId: string; trialEndsAt: string | null }>('approve', body),
    /** pending only; deletes the registration — reason required */
    reject: (body: TenantReasonBody & { reason: string }) =>
      post<{ ok: true; tenantId: string; rejected: true }>('reject', body),
    /** suspends an active office — reason required */
    deactivate: (body: TenantReasonBody & { reason: string }) =>
      post<{ ok: true; tenantId: string; status: 'suspended'; suspended_at: string }>('deactivate', body),
    /** suspended or pending only — reason required */
    archive: (body: TenantReasonBody & { reason: string }) =>
      post<{ ok: true; tenantId: string; archived_at: string }>('archive', body),
    unarchive: (body: TenantReasonBody) =>
      post<{ ok: true; tenantId: string; archived_at: null }>('unarchive', body),
    /** e-mails the owner a one-hour reset link; never returns a password */
    resetPassword: (body: TenantReasonBody) =>
      post<{ ok: true; tenantId: string; email: string; sent: true }>('reset-password', body),
    migrate: () => post<{ ok: true; migrated: true }>('migrate'),

    // -- users
    users: (query: { q?: string; limit?: number; offset?: number } = {}) => get<UsersResponse>('users', query),

    // -- plans
    plans: () => get<PlansResponse>('plans'),
    /** creates when `id` is absent or new; otherwise changes only the fields sent */
    plan: (body: PlanBody) => post<{ ok: true; created: boolean; plan: Plan }>('plan', body),

    // -- payments and billing
    payments: (query: PaymentsQuery = {}) => get<PaymentsResponse>('payments', query),
    /** one call may carry several actions; see BillingBody for what needs a reason */
    billing: (body: BillingBody) =>
      post<{ ok: true; tenantId: string; periodEnd: string | null; billing: Billing | null }>('billing', body),

    // -- charges (hand-typed requests for payment)
    charges: (query: ChargesQuery = {}) => get<ChargesResponse>('charges', query),
    charge: (body: ChargeBody) => post<{ ok: true; id: string }>('charge', body),

    // -- AI usage
    ai: <G extends AiGroup = 'office'>(group: G, query: AiQuery = {}) =>
      get<AiResponse<G>>('ai', { ...query, group }),
    /** the old per-month endpoint (`YYYY-MM`) */
    usage: (month: string) => get<LegacyUsageResponse>('usage', { month }),

    // -- model prices
    modelPrices: () => get<ModelPricesResponse>('model-prices'),
    modelPriceCreate: (body: ModelPriceCreateBody) =>
      post<{ ok: true; version: PriceVersion; backdated: boolean }>('model-price', body),
    modelPriceStatus: (body: ModelPriceStatusBody) =>
      post<{ ok: true; version: PriceVersion }>('model-price', body),
    /** the old one-price-per-model write; still works (adds a version effective today) */
    usagePrices: (body: { model: string; input_usd: number; output_usd: number }) =>
      post<{ ok: true }>('usage-prices', body),

    // -- exchange rate
    fx: () => get<FxResponse>('fx'),
    fxSet: (body: FxBody) => post<{ ok: true; rate: FxRate }>('fx', body),

    // -- profitability
    profitability: (period?: { from?: string; to?: string }) =>
      get<ProfitabilityResponse>('profitability', { from: period?.from, to: period?.to }),

    // -- alerts
    alerts: (status?: 'all' | AlertState) => get<AlertsResponse>('alerts', { status }),
    alert: (body: AlertBody) => post<AlertUpdateResponse>('alert', body),

    // -- audit
    audit: (query: AuditQuery = {}) => get<AuditResponse>('audit', query),

    // -- settings
    settings: () => get<SettingsResponse>('settings'),
    /** one key per call; `value` has the type of that key in `Settings` */
    settingSet: <K extends SettingKey>(body: { key: K; value: Settings[K]; reason?: string }) =>
      post<{ ok: true; key: K; value: Settings[K]; settings: Settings }>('settings', body),
  };
}

export type AdminApi = ReturnType<typeof createAdminApi>;
