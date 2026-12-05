# Super Admin Control Center — Worker API

Server side: `worker/src/admin/*` and the admin block of `worker/src/index.ts`.
This file describes every `/api/admin/*` endpoint, old and new, as the code answers today.
If the code and this file disagree, the code is right and this file has a bug.

## 1. Conventions

**Base URL** — the Worker (`NEXT_PUBLIC_WORKER_URL`), the same one the current admin page calls.

**Auth** — every endpoint needs `Authorization: Bearer <token>`, where the token is either the signed-in admin's Better Auth session token (the account's e-mail is in `ADMIN_EMAILS` and the account is a member of the operator office) or the operator token `ADMIN_TOKEN`. Anything else: `401 {"error":"unauthorized"}`.

**Methods** — only `GET` and `POST` (CORS allows nothing else). `POST` bodies are JSON (`Content-Type: application/json`).

**Errors** — `{"error": "<code>"}` with a 4xx/5xx status, sometimes with extra fields named below. An unexpected failure is `500 {"error":"worker_exception","detail":"…"}`. An unknown admin path is `404 {"error":"not found"}`.
The endpoints that existed before keep their old error strings, which contain spaces (`"tenantId required"`, `"office not found"`); the new ones use snake_case codes. Both are listed per endpoint.

**Request fields are camelCase; response fields are snake_case** (they are database columns), except the few camelCase response fields the old endpoints already had (`tenantId`, `periodEnd`, `dataDbId`, `trialEndsAt`).

**Money**

| Kind | Unit | Type |
|---|---|---|
| Every ILS amount (`price_amount`, `amount`, `revenue`, `mrr`, `collected`, `cost_ils`, `contribution`, fees, allocated costs, the setting `other_direct_cost_per_office_ils`) | **agorot** | integer |
| Every USD amount (`cost_usd`, `*_budget_usd`, `used_usd`, model prices) | **dollars** | number (REAL) |

USD is never added to ILS. An ILS figure made from USD (`cost_ils`, and everything computed from it) is an **estimate** at the exchange rate the admin entered; it is `null` when no rate covers the days involved.

**Dates**

- Query-string dates are `YYYY-MM-DD`, Israel calendar (`Asia/Jerusalem`). `from` and `to` are both inclusive.
- Default period when neither `from` nor `to` is sent: the current Israel month, first day to last day.
- A period that is not valid (`from` after `to`, not a real date, longer than 3660 days) answers `400 {"error":"bad_period"}`.
- Timestamps in responses are ISO-8601 UTC strings (`2026-12-05T10:00:00.000Z`). Days of usage (`day`) and months (`month`) are Israel-calendar `YYYY-MM-DD` / `YYYY-MM`.

**Reasons** — some writes are refused without a non-empty `reason` string in the body: `400 {"error":"reason_required"}`. They are marked **reason required** below. Every write accepts an optional `reason`; it is stored in the audit record.

**The operator office** — the operator's own office (tenant #1) is in the office list with `is_operator: true`. It is never billed, never limited, and is left out of every count of customers, of MRR, of profitability rows and of billing alerts. Its AI use is reported separately.

**No legal content** — no endpoint returns anything from an office's database: no case, client, document, prompt or model answer.

**Shared shape: `UsageTotals`** — appears wherever AI usage is summed:

```ts
{
  calls: number,
  input_tokens: number,
  output_tokens: number,
  cache_read_tokens: number,
  cache_write_tokens: number,
  cost_usd: number | null,   // null = none of this usage has a model price
  cost_ils: number | null,   // agorot, estimated; null when cost_usd is null or fx_missing
  unpriced: boolean,         // true = some of this usage has no price; cost_usd then covers only the priced part (a lower bound)
  fx_missing: boolean        // true = a day with a cost has no exchange rate on or before it
}
```

**Shared shape: `Billing`** (unchanged from today; derived on every read, never stored):

```ts
{
  plan: string,                 // legacy label: 'standard' | 'monthly' | 'annual' | 'operator'
  status: 'trialing' | 'active' | 'canceled' | 'manual',                       // stored
  effective: 'trialing' | 'active' | 'past_due' | 'expired' | 'canceled' | 'manual',  // what applies now
  entitled_until: string | null,
  days_left: number | null,     // negative when lapsed; null = no end (manual, operator)
  in_grace: boolean,
  blocked: boolean,             // true = the office is read-only
  price_amount: number,         // agorot; 69900 when the office has no price of its own
  price_currency: string
}
```

**Shared shape: `Office`** — a row of the office list and the `office` of the detail:

```ts
{
  // registry columns (as before)
  id: string, name: string, slug: string | null,
  status: 'pending' | 'active' | 'suspended',
  data_db_name: string | null, created_at: string, approved_at: string | null,
  plan: string, billing_status: string, trial_ends_at: string | null, paid_until: string | null,
  price_amount: number, price_currency: string, billing_note: string | null,
  // as before
  owner_email: string | null, owner_name: string | null,
  last_period_start: string | null, last_period_end: string | null, last_paid_at: string | null,
  billing: Billing,
  // new
  is_operator: boolean,
  users_count: number,
  phone: string | null,
  preferred_lang: 'he' | 'ar' | 'en' | null,
  admin_note: string | null,
  suspended_at: string | null, suspend_reason: string | null,
  archived_at: string | null,
  last_activity_at: string | null,       // good to about an hour; null = not seen since this shipped
  plan_id: string | null,                // the plan assigned; null = none assigned
  effective_plan_id: string | null,      // plan_id, or 'standard' when none is assigned; null only if that plan row is missing
  plan_name_he: string | null, plan_name_ar: string | null, plan_name_en: string | null,   // of the effective plan
  ai_calls_month: number,                // this Israel month so far
  ai_cost_month_usd: number | null,      // this Israel month so far; null = all of it unpriced
  ai_cost_month_unpriced: boolean,
  ai_budget_usd: number | null,          // EFFECTIVE monthly budget: the office's own, else its plan's; null = no limit
  ai_budget_source: 'office' | 'plan' | null,
  ai_budget_override_usd: number | null, // the office's own budget as stored (null = uses the plan's)
  ai_overage_policy: 'block' | 'allow' | null,   // of the effective plan; null for the operator office
  ai_remaining_usd: number | null,       // budget − month cost; can be negative; null when no budget
  ai_quota_used_pct: number | null       // one decimal; null when no budget
}
```

The operator office always has `ai_budget_usd: null`.

`price_amount` at the top level is the stored column and is `0` for an office whose price was never set; `billing.price_amount` is the price that applies (69900 in that case). Show `billing.price_amount`.

---

## 2. Overview

### `GET /api/admin/overview?from&to`

```ts
{
  generated_at: string,
  period: { from: string, to: string },
  previous_period: { from: string, to: string },
  currency: 'ILS',
  offices: {                      // as they stand NOW (not per period), operator office excluded
    total: number,                // pending + active + suspended + archived
    by_status: { pending: number, active: number, suspended: number, archived: number },
    by_billing: { trialing: number, active: number, past_due: number, expired: number, canceled: number, manual: number },
    paying: number,               // by_billing.active + by_billing.past_due
    trial: number,                // by_billing.trialing
    pending: number,              // by_status.pending
    complimentary: number,        // by_billing.manual
    outstanding: number,          // past_due, or expired after having paid
    new_in_period: number,        // offices created in the period
    new_in_previous_period: number
  },
  revenue: {
    mrr: number,                  // sum of price_amount of offices whose effective state is active or past_due
    collected: number,            // ILS payments recorded in the period (by created_at)
    collected_previous: number,
    collected_ex_vat: number,     // = collected unless setting prices_include_vat is true
    collected_ex_vat_previous: number,
    payments_count: number,
    payments_count_previous: number,
    outstanding_amount: number,   // one month's price for each outstanding office
    outstanding_estimated: true,
    non_ils_payments: number      // payments in the period in another currency: counted, never summed
  },
  ai: {                           // ALL usage in the period, the operator office included
    calls: number, calls_previous: number,
    cost_usd: number | null, cost_usd_previous: number | null,
    cost_ils: number | null, cost_ils_previous: number | null,
    unpriced: boolean, fx_missing: boolean,
    estimated: true,              // applies to the ILS figures
    by_scope: { offices: UsageTotals, operator: UsageTotals },          // offices = everything that is not the operator office
    previous_by_scope: { offices: UsageTotals, operator: UsageTotals },
    platform_budget: {            // the RUNNING Israel month, whatever the period
      month: string,
      budget_usd: number | null,  // setting platform_ai_monthly_budget_usd; limits nothing
      cost_usd: number | null,
      used_pct: number | null
    }
  },
  contribution: {
    amount: number | null,
    amount_previous: number | null,
    reason: null | 'fx_missing' | 'ai_unpriced',     // why amount is null
    reason_previous: null | 'fx_missing' | 'ai_unpriced',
    estimated: true,
    components: { collected_ex_vat: number, ai_cost_ils: number | null, payment_fees: number, allocated_costs: number },
    components_previous: { /* same */ }
  },
  alerts: {                       // counts of the alerts of GET /api/admin/alerts
    open:         { info: number, warning: number, critical: number },
    acknowledged: { info: number, warning: number, critical: number },
    resolved:     { info: number, warning: number, critical: number }
  },
  series: Array<{                 // exactly 12 items: the last twelve Israel months, oldest first, the running month last
    month: string,
    collected: number,
    payments_count: number,
    ai_calls: number,
    ai_cost_usd: number | null,
    ai_cost_ils: number | null,
    ai_unpriced: boolean,
    new_offices: number
  }>
}
```

Notes

- `by_billing`, `paying`, `trial`, `complimentary`, `outstanding`, `mrr`, `outstanding_amount` count only offices that are open (`status: 'active'`) and not archived. A pending or suspended office has no billing standing here.
- There is no history of office states or prices, so counts and `mrr` have no "previous" figure.
- `previous_period`: for whole calendar months, the same number of months before; otherwise the same number of days just before.
- `contribution.amount` = `collected_ex_vat` − `ai_cost_ils` of `by_scope.offices` − `payment_fees` (`payment_fee_percent` × `collected_ex_vat`) − `allocated_costs` (`other_direct_cost_per_office_ils` × months in the period × offices that are open now and existed by the period's end). It is a cash-basis figure; the profitability report recognises revenue over time instead, so the two differ.
- Measured: office counts, `collected`, payments, calls, tokens. Computed from measured counts and entered prices: `cost_usd`. Estimated: every `cost_ils`, `payment_fees`, `outstanding_amount`, `contribution`. Allocated: `allocated_costs`.
- `new_offices` cannot see offices that were rejected (their rows are deleted).

Errors: `400 bad_period`.

---

## 3. Offices

### `GET /api/admin/offices?q&status&billing&plan&limit&offset&sort`

With no query parameters it answers as before — every office, newest first — with the added fields and without archived offices.

| Param | Values |
|---|---|
| `q` | text searched (case-insensitive, substring) in name, owner e-mail, owner name, phone, id |
| `status` | `all` (default) · `pending` · `active` · `suspended` · `archived`. Archived offices appear only under `archived`. |
| `billing` | `trialing` · `active` · `paying` (active or past_due) · `past_due` · `expired` · `canceled` · `manual` · `outstanding`. Matches open, non-archived, non-operator offices only. |
| `plan` | a plan id, compared with `effective_plan_id` |
| `sort` | `created_desc` (default) · `created_asc` · `name` · `activity_desc` · `ai_cost_desc` · `paid_until_asc` |
| `limit` | 1–500. Not sent: all matching offices. |
| `offset` | default 0 |

```ts
{
  offices: Office[],
  total: number,            // offices matching the filters, before paging
  limit: number | null,     // null when no limit was sent
  offset: number,
  counts: {                 // over ALL offices, ignoring q and the filters
    status:  { all: number, pending: number, active: number, suspended: number, archived: number },
    billing: { trialing: number, active: number, paying: number, past_due: number, expired: number, canceled: number, manual: number, outstanding: number }
  }
}
```

`counts.status` includes the operator office; `counts.billing` does not.

Errors: `400 bad_filter` (unknown `status` / `billing`), `400 bad_sort`.

### `GET /api/admin/office?tenantId`

```ts
{
  office: Office,
  users: User[],                    // see GET /api/admin/users
  payments: Payment[],              // the last 100, newest first (no office_name here)
  ai: {
    from: string, to: string,       // first day of the month five months ago → today
    by_month:   Array<{ month: string } & UsageTotals>,
    by_model:   Array<{ model: string } & UsageTotals>,
    by_feature: Array<{ feature: string, category: AiCategory } & UsageTotals>,
    month: UsageTotals & {          // the running Israel month
      month: string,
      budget_usd: number | null, budget_source: 'office' | 'plan' | null,
      overage_policy: 'block' | 'allow' | null,
      remaining_usd: number | null, used_pct: number | null
    }
  },
  terms: Array<{ version: string, accepted_at: string, email: string }>,   // newest first; [] when none
  audit: AuditRow[]                 // the last 100 for this office, newest first
}
```

Errors: `400 tenant_required`, `404 office_not_found`.

### `POST /api/admin/office-update`

```ts
{
  tenantId: string,                 // required
  name?: string,                    // 1–120 characters
  phone?: string | null,            // up to 40 of digits + - ( ) . space; '' or null clears
  preferredLang?: 'he' | 'ar' | 'en' | null,
  adminNote?: string | null,        // up to 4000 characters; '' or null clears
  aiBudgetUsd?: number | null,      // ≥ 0; null = use the plan's
  planId?: string | null,           // an existing plan that is not archived; null = unassign (the office is on 'standard' again)
  applyPlanPrice?: boolean,         // with planId: also set price_amount / price_currency to the plan's monthly price
  reason?: string
}
```

Only the fields sent are changed. Assigning a plan does **not** change what the office pays unless `applyPlanPrice` is `true`; when that changes the price, it is a financial override — **reason required**.

Response: `{ ok: true, tenantId: string, changed: boolean, office: Office }`.

Errors: `400 tenant_required`, `404 office_not_found`, `400 {"error":"bad_field","field":"name"|"phone"|"preferredLang"|"aiBudgetUsd"}`, `404 plan_not_found`, `400 plan_archived`, `400 reason_required`.

A budget or plan change is obeyed by the AI check within a minute.

### `POST /api/admin/approve` (existing)

Body `{ tenantId: string, reason?: string }`. Opens a pending office (creates its database, starts the trial on first approval) or gives a suspended office its access back; in both cases `suspended_at` and `suspend_reason` are cleared.

Response: `{ ok: true, tenantId: string, dataDbId: string, trialEndsAt: string | null }` (`trialEndsAt` is null when no new trial was started).

Errors: `400 "tenantId required"`, `404 "office not found"`, `400 office_archived` (new: unarchive first).

### `POST /api/admin/reject` (existing) — **reason required**

Body `{ tenantId: string, reason: string }`. Pending offices only. Deletes the registration (office row, membership, the user's account and sessions) — as before. The audit row keeps the office's name and e-mail.

Response: `{ ok: true, tenantId: string, rejected: true }`.

Errors: `400 "tenantId required"`, `400 reason_required`, `404 "office not found"`, `400 "only pending offices can be rejected"`.

### `POST /api/admin/deactivate` (existing) — **reason required**

Body `{ tenantId: string, reason: string }`. Suspends an active office (no data is deleted); stores `suspended_at` and `suspend_reason`. The office is locked out within a minute.

Response: `{ ok: true, tenantId: string, status: 'suspended', suspended_at: string }`.

Errors: `400 "tenantId required"`, `400 reason_required`, `404 "office not found"`, `400 "only active offices can be deactivated"`.

### `POST /api/admin/archive` — **reason required**

Body `{ tenantId: string, reason: string }`. Only an office whose `status` is `suspended` or `pending` (never the operator office). Sets `archived_at`; deletes nothing; changes no access.

Response: `{ ok: true, tenantId: string, archived_at: string }` (already archived: the same, with the existing date).

Errors: `400 tenant_required`, `400 reason_required`, `404 office_not_found`, `400 only_suspended_or_pending`.

### `POST /api/admin/unarchive`

Body `{ tenantId: string, reason?: string }`. Clears `archived_at`.

Response: `{ ok: true, tenantId: string, archived_at: null }`.

Errors: `400 tenant_required`, `404 office_not_found`.

### `POST /api/admin/reset-password` (existing — **behaviour changed**)

Body `{ tenantId: string, reason?: string }`.

It no longer creates or returns a password. It sends the office's owner the same link the "forgot my password" screen sends: valid for one hour, one use, and setting the new password signs every device out.

Response: `{ ok: true, tenantId: string, email: string, sent: true }`. There is no `password` field any more.

Errors: `400 "tenantId required"`, `404 "office has no user"`, `503 mail_unavailable` (mail is not set up, or the message could not be sent — nothing was changed).

### `POST /api/admin/migrate` (existing)

No body. Creates Better Auth's own tables. Response `{ ok: true, migrated: true }`.

---

## 4. Users

### `GET /api/admin/users?q&limit&offset`

`q` searches e-mail, user name and office name. `limit` default 100, max 500.

```ts
{
  users: User[],
  total: number, limit: number, offset: number
}

type User = {
  id: string,
  name: string | null,
  email: string | null,
  role: string,                     // 'owner' | 'staff'
  tenant_id: string,
  office_name: string | null,
  created_at: string | null,        // when the user joined the office
  last_sign_in_at: string | null    // start of the newest session the account still has
}
```

`last_sign_in_at` is `null` when the account has no session left (sessions end after 30 unused days, on sign-out and on a password reset) — it is not a log of every sign-in. No password material is ever returned. Offices have one user each in practice.

---

## 5. Plans

A plan is a description: price, users, monthly AI allowance, what happens past it. An office with no plan assigned is on `standard`. Changing a plan's price changes no office's price.

### `GET /api/admin/plans`

```ts
{
  plans: Array<Plan & { offices_count: number }>,   // offices_count: non-archived, non-operator offices whose effective plan this is
  default_plan_id: 'standard'
}

type Plan = {
  id: string,
  name_he: string, name_ar: string, name_en: string,
  description: string,
  monthly_price: number,            // agorot
  annual_price: number,             // agorot
  currency: string,                 // 'ILS'
  included_users: number,
  max_users: number | null,
  ai_budget_usd: number | null,     // null = no limit
  overage_policy: 'block' | 'allow',
  status: 'active' | 'inactive' | 'archived',
  created_at: string, updated_at: string
}
```

One plan exists from the start: `standard` — "סטנדרטי" / "قياسي" / "Standard", 69900 a month, 838800 a year, ILS, no AI limit, policy `allow`, active.

### `POST /api/admin/plan`

Creates the plan when `id` is absent or new; otherwise changes only the fields sent.

```ts
{
  id?: string,                      // 2–40 of a-z 0-9 _ -, starting with a letter or digit; absent on create = generated ('plan-xxxxxxxx')
  nameHe?: string, nameAr?: string, nameEn?: string,   // up to 80 each; on create at least one is required
  description?: string,             // up to 1000
  monthlyPrice?: number,            // agorot, whole, ≥ 0; required on create
  annualPrice?: number,             // agorot; on create defaults to monthlyPrice × 12
  currency?: string,                // 3 letters; default 'ILS'
  includedUsers?: number,           // whole, ≥ 1; default 1
  maxUsers?: number | null,         // whole, ≥ includedUsers; default null
  aiBudgetUsd?: number | null,      // ≥ 0; default null (no limit)
  overagePolicy?: 'block' | 'allow',// default 'allow'
  status?: 'active' | 'inactive' | 'archived',   // default 'active'
  reason?: string
}
```

Response: `{ ok: true, created: boolean, plan: Plan }`.

Errors: `400 {"error":"bad_field","field":"<request field name>"}`.

There is no delete: a plan is archived (`status: 'archived'`). An archived plan cannot be assigned to another office; offices already on it stay on it.
`included_users` and `max_users` are recorded only — nothing enforces a number of users.

---

## 6. Payments and billing

### Charges (hand-typed requests for payment)

A charge is a record only: it never changes an office's access or `paid_until` (only a payment recorded through `POST /api/admin/billing` does). Rows are never deleted. Table `charge` (created lazily with the other admin tables).

`GET /api/admin/charges?tenantId&status&limit&offset` — `status`: `open` | `overdue` (open and past `due_date`, Israel day) | `paid` | `canceled` | `all` (default). Newest first. Answers `{ charges: Charge[], today, limit, offset, count, totals: { open_count, overdue_count, open_amount_ils, overdue_amount_ils, non_ils_open } }`; totals cover the open charges of the office filter whatever the status filter, amounts in agorot, ILS only. Each charge carries `overdue: boolean` and `office_name` (null when the office is gone).

`POST /api/admin/charge`
- `{ action: 'create', tenantId, amount (agorot, integer > 0), dueDate, description?, periodStart?, periodEnd?, currency?, reason? }` — both period days or neither; not for the operator's own office or an archived office. Audit `charge.created`.
- `{ action: 'paid', id, paymentId?, note? }` — open charges only; `paymentId` must be a payment of the same office. Audit `charge.paid`.
- `{ action: 'cancel', id, reason }` — open charges only; reason required. Audit `charge.canceled`.
- `{ action: 'reopen', id, reason }` — paid or canceled charges; reason required. Audit `charge.reopened`.

Errors: `tenant_required`, `office_not_found`, `office_archived`, `bad_price`, `bad_day`, `bad_period`, `bad_value`, `bad_status`, `bad_filter`, `not_found`, `reason_required`.

### `GET /api/admin/payments?tenantId&from&to&limit&offset`

- With `tenantId` and nothing else: that office's latest 50 payments (as before).
- Without `tenantId`: every office's payments for the period (default: the current Israel month), `limit` default 100.
- `from` / `to` filter by the Israel day the payment was recorded (`created_at`). `limit` max 500.

```ts
{
  payments: Payment[],              // newest first
  from: string | null, to: string | null,
  limit: number, offset: number,
  totals: {                         // over everything the filter matches, not only the page
    count: number,
    amount_ils: number,             // agorot; ILS payments only
    by_currency: Array<{ currency: string, count: number, amount: number }>
  }
}

type Payment = {
  id: string, tenant_id: string,
  office_name: string | null,       // null if the office no longer exists
  amount: number,                   // agorot
  currency: string,
  method: string,                   // always 'manual'
  reference: string | null,
  period_start: string | null, period_end: string | null,
  note: string | null,
  created_at: string
}
```

Errors: `400 bad_period`.

### `POST /api/admin/billing` (existing; now needs a reason for overrides)

One call may carry several actions; each is audited separately.

```ts
{
  tenantId: string,                 // required
  // record a payment received: writes a ledger row and extends paid_until
  months?: number,                  // 1–60
  amount?: number,                  // agorot; default = the office's monthly price × months
  currency?: string,
  reference?: string,
  note?: string,
  // edits
  plan?: string,                    // the legacy label (not plan_id)
  priceAmount?: number,             // agorot, ≥ 0 — the office's own monthly price
  billingNote?: string,
  trialDays?: number,               // 1–365: trial ends that many days from now
  // one of these modes
  manual?: boolean,                 // true: access without payment (complimentary); false: end it
  cancel?: boolean,
  reactivate?: boolean,
  reason?: string
}
```

**Reason required** when the call contains any of: `priceAmount`; `trialDays`; `manual: true`; `months` together with an `amount` that differs from the default.

Response: `{ ok: true, tenantId: string, periodEnd: string | null, billing: Billing | null }`.

Errors: `400 "tenantId required"`, `404 "office not found"`, `400 reason_required`, `400 "priceAmount must be >= 0"`, `400 "trialDays must be 1..365"`, `400 "months must be 1..60"`, `400 "nothing to do"`.

Recording a payment sets the legacy `plan` label to `monthly` (or `annual` for 12 months or more) — as before. It does not touch `plan_id`.

---

## 7. AI usage

### `GET /api/admin/ai?from&to&group&tenantId&model&feature`

`group`: `office` (default) · `model` · `feature` · `day` · `provider`. `tenantId`, `model`, `feature` are optional exact-match filters.

```ts
{
  from: string, to: string,
  group: 'office' | 'model' | 'feature' | 'day' | 'provider',
  rows: Row[],
  categories?: Array<{ category: AiCategory } & UsageTotals>,   // only with group=feature
  budget_month?: string,                                         // only with group=office: the month the budget figures speak of
  totals: UsageTotals,
  unpriced_models: Array<{ model: string, calls: number, first_day: string, last_day: string }>,
  estimated: true                   // applies to every cost_ils
}
```

`Row` by group (each also carries all of `UsageTotals`):

| group | key fields |
|---|---|
| `office` | `tenant_id: string`, `office_name: string \| null`, `is_operator: boolean`, `budget_usd: number \| null`, `overage_policy: 'block' \| 'allow' \| null`, `month_cost_usd: number`, `remaining_usd: number \| null`, `used_pct: number \| null` |
| `model` | `model: string`, `provider: string` |
| `feature` | `feature: string`, `category: AiCategory` |
| `day` | `day: string` |
| `provider` | `provider: 'anthropic' \| 'openai' \| 'google' \| 'other'` |

- Rows are sorted by `cost_usd` descending, except `day` (ascending by day).
- `office` rows: `tenant_id` can be `'unknown'` (usage that belongs to no office) or the id of an office that no longer exists; `office_name` is then `null`. `budget_usd`, `month_cost_usd`, `remaining_usd`, `used_pct` always speak of the **running Israel month** (`budget_month`), whatever period was asked — the budget is monthly.
- Only offices / models / features / days that have usage in the period appear.

`AiCategory` and the feature labels it is made from (the table is `worker/src/admin/ai.ts`):

| `feature` | `category` |
|---|---|
| `/api/draft`, `/api/draft-decision` | `drafting` |
| `/api/suggest-action` | `case_analysis` |
| `/api/split-decision` | `decision_analysis` |
| `/api/translate` | `translation` |
| `/api/briefing`, `/api/briefing-argument` | `briefing` |
| `doc-pipeline:*` | `document_summarization` |
| `mail-inbox`, `/api/mail/*`, `/api/netmishpat/*` | `document_classification` |
| `prospect-bot` | `whatsapp_automation` |
| anything else | `other` |

Errors: `400 bad_period`, `400 bad_group`.

Measured: calls and tokens (what the provider reported). Computed: `cost_usd`. Estimated: `cost_ils`.

### `GET /api/admin/usage?month=YYYY-MM` (existing)

Unchanged shape: `{ month: string, rows: Array<{ tenant_id, model, calls, input_tokens, output_tokens, cache_read_tokens, cache_write_tokens }>, prices: Array<{ model, input_usd, output_usd, updated_at }> }`. `prices` is now the version in force today for each model.

---

## 8. Model prices

Prices are **versions**. A price change adds a version with the day it takes effect; nothing is overwritten. A day's usage costs what the active version with the latest `effective_from` on or before that day says. Usage of a model with no such version is **unpriced**: its cost is `null`, it is listed in `unpriced_models` / `models_without_price`, and an `ai_model_unpriced` alert is raised.

Prices are USD per million tokens. A cache price that is `null` falls back to the input price.

### `GET /api/admin/model-prices`

```ts
{
  versions: Array<{                 // all of them, newest effective_from first
    id: string,
    provider: string,
    model: string,
    input_usd: number, output_usd: number,
    cache_read_usd: number | null, cache_write_usd: number | null,
    effective_from: string,         // YYYY-MM-DD
    source_url: string | null, note: string | null,
    status: 'active' | 'disabled' | 'archived',
    created_at: string, created_by: string,
    current: boolean                // the version in force TODAY for its model
  }>,
  models_without_price: Array<{     // models with usage that some day of it has no price
    model: string, provider: string,
    first_day: string, last_day: string, calls: number,   // of all its usage, ever
    reason: 'no_version' | 'usage_before_first_version',
    first_version_from: string | null
  }>,
  today: string
}
```

The prices entered in the old console appear as versions with id `legacy:<model>`, effective from `2000-01-01`, with `cache_read_usd` = input × 0.1 and `cache_write_usd` = input × 1.25 — the ratios the old console applied — so past costs read as they did.

### `POST /api/admin/model-price`

**New version**

```ts
{
  model: string,                    // required, up to 80
  inputUsd: number,                 // required, ≥ 0
  outputUsd: number,                // required, ≥ 0
  cacheReadUsd?: number | null,
  cacheWriteUsd?: number | null,
  effectiveFrom?: string,           // YYYY-MM-DD; default today (Israel); a future day is allowed
  provider?: string,                // default: from the model id ('claude-' anthropic, 'gpt-'/'o1'/'o3' openai, 'gemini-' google, else other)
  sourceUrl?: string, note?: string,
  allowBackdate?: boolean,
  reason?: string
}
```

Backdating: when the model **already has a version** (not archived) and `effectiveFrom` is earlier than today or earlier than its newest version's date, the call is refused with `400 {"error":"backdate_not_allowed","latest_effective_from":"…"}` unless `allowBackdate: true` **and** a `reason` are sent (`400 reason_required` without the reason). A backdated price changes what past days are reported to have cost; the audit row says `backdated: true`. A model with no version yet may be given any `effectiveFrom`.

Response: `{ ok: true, version: Version /* without `current` */, backdated: boolean }`.

**Switch a version off or on**

Body `{ id: string, status: 'active' | 'disabled' | 'archived', reason?: string }`. A version that is not `active` is not used for costing.

Response: `{ ok: true, version: Version }`.

Errors: `400 model_required`, `400 bad_price`, `400 bad_effective_from`, `400 backdate_not_allowed`, `400 reason_required`, `400 bad_status`, `404 not_found`.

### `POST /api/admin/usage-prices` (existing)

Body `{ model: string, input_usd: number, output_usd: number }` → `{ ok: true }`, error `400 "model, input_usd and output_usd required"`. Still works: besides what it did, it now adds a version effective today (cache prices at the old 0.1 / 1.25 ratios).

---

## 9. Exchange rate

### `GET /api/admin/fx`

```ts
{
  rates: Array<{ day: string, usd_ils: number, source: string | null, created_at: string, created_by: string }>,   // newest day first
  current: { /* same */ } | null,   // the rate used for today; null when none was ever entered
  today: string
}
```

### `POST /api/admin/fx`

Body `{ day?: string /* default today; not in the future */, usdIls: number /* ILS per 1 USD, 1–20 */, source?: string, reason?: string }`.

One rate per day; sending a day again corrects it. A day's conversion uses the latest rate on or before that day — so to price history, enter a rate dated at or before the first day of usage.

Response: `{ ok: true, rate: { day, usd_ils, source, created_at, created_by } }`.

Errors: `400 bad_day`, `400 bad_rate`.

---

## 10. Profitability

### `GET /api/admin/profitability?from&to`

```ts
{
  from: string, to: string, currency: 'ILS',
  rows: Array<{                     // sorted by contribution, lowest first
    tenant_id: string, office_name: string,
    status: string, archived: boolean,
    billing_effective: string,
    is_trial: boolean,              // effective state 'trialing' now
    is_complimentary: boolean,      // effective state 'manual' now
    revenue: number,                // agorot recognised in the period
    ai_calls: number,
    ai_cost_usd: number | null,
    ai_cost_ils: number | null,
    ai_unpriced: boolean, fx_missing: boolean,
    payment_fees: number,
    allocated_costs: number,
    total_direct_costs: number | null,   // ai_cost_ils + payment_fees + allocated_costs
    contribution: number | null,         // revenue − total_direct_costs
    margin_pct: number | null,           // contribution / revenue × 100, one decimal; null when revenue is 0
    band: 'green' | 'amber' | 'orange' | 'red' | 'na'
  }>,
  totals: { /* the same figures summed, without the identity and flag fields */
    revenue, ai_calls, ai_cost_usd, ai_cost_ils, ai_unpriced, fx_missing,
    payment_fees, allocated_costs, total_direct_costs, contribution, margin_pct, band
  },
  outside_offices: { operator: UsageTotals, unattributed: UsageTotals },   // AI use not in the rows or the totals
  notes: {
    revenue:         { basis: 'measured', method: string, vat_removed: boolean, vat_rate: number, non_ils_payments_left_out: number },
    ai_cost_usd:     { basis: 'measured', method: string },
    ai_cost_ils:     { basis: 'estimated', method: string },
    payment_fees:    { basis: 'estimated', percent_of_revenue: number },
    allocated_costs: { basis: 'allocated', per_office_per_month: number, months: number, who: string },
    operator_office: string,
    unpriced_usage:  string
  }
}
```

- **Revenue** (measured): each ILS payment is spread evenly over its own `period_start → period_end`; the part inside the asked period counts. A payment without a period counts whole on the day it was recorded. Divided by `1 + vat_rate` when the setting `prices_include_vat` is true.
- **AI cost**: USD from measured tokens; ILS estimated. `ai_cost_ils: null` (rate missing, or all usage unpriced) makes `total_direct_costs`, `contribution`, `margin_pct` null and `band: 'na'`.
- **Payment fees** (estimated): `payment_fee_percent` × `revenue`.
- **Allocated costs** (allocated): `other_direct_cost_per_office_ils` × months in the period, for an office that is open now, not archived, and existed by the period's end; otherwise 0.
- **Band**, from the setting `margin_thresholds`: `margin_pct ≥ green` → `green`; `≥ amber` → `amber`; `≥ 0` → `orange`; `< 0` → `red`; no margin → `na`.
- Rows: every open office (not the operator's), plus any other office that has revenue or AI calls in the period.
- `totals.ai_cost_ils` is null if any row's is.

Errors: `400 bad_period`.

---

## 11. Alerts

Alerts are worked out from the data each time they are read; only what the admin did with one is stored. There is no prose: the frontend writes the text from `type` and `params`.

### `GET /api/admin/alerts?status`

`status`: `all` (default) · `open` · `acknowledged` · `resolved`.

```ts
{
  alerts: Array<{                   // critical first, then warning, then info
    key: string,                    // stable for one occurrence
    type: string,
    severity: 'info' | 'warning' | 'critical',
    tenant_id: string | null, office_name: string | null,   // set when the alert is about one office
    params: object,                 // see the table
    created_at: string | null,      // when the condition began, where the data says so
    state: 'open' | 'acknowledged' | 'resolved',
    state_by: string | null, state_at: string | null, state_note: string | null
  }>,
  counts: { open: {info, warning, critical}, acknowledged: {…}, resolved: {…} },   // over all alerts, whatever `status`
  generated_at: string
}
```

| `type` | severity | when | `key` | `params` |
|---|---|---|---|---|
| `pending_approval` | warning | office `pending`, not archived | `pending_approval:<tenant>` | `created_at` |
| `trial_expiring` | info | trial ends in ≤ 2 days | `trial_expiring:<tenant>:<day>` | `trial_ends_at`, `days_left` |
| `trial_expired` | info | trial ran out without payment, within the last 30 days | `trial_expired:<tenant>:<day>` | `trial_ends_at`, `days_since` |
| `payment_past_due` | warning | paid period ended, inside the 7 days of grace | `payment_past_due:<tenant>:<day>` | `paid_until`, `days_overdue`, `price_amount`, `price_currency` |
| `subscription_expired` | critical | paid period ended, past grace | `subscription_expired:<tenant>:<day>` | same as above |
| `subscription_expiring` | info | ≤ 5 days to `paid_until` | `subscription_expiring:<tenant>:<day>` | `paid_until`, `days_left` |
| `ai_quota_warning` | warning | month's AI cost passed a threshold of setting `quota_thresholds` below 100 | `ai_quota_warning:<tenant>:<YYYY-MM>:<threshold>` | `month`, `budget_usd`, `used_usd`, `used_pct`, `overage_policy`, `threshold` |
| `ai_quota_exceeded` | critical | month's AI cost ≥ the budget | `ai_quota_exceeded:<tenant>:<YYYY-MM>` | `month`, `budget_usd`, `used_usd`, `used_pct`, `overage_policy` |
| `ai_model_unpriced` | warning | a model has usage without a price since the start of last month | `ai_model_unpriced:<model>` | `model`, `calls`, `first_day`, `last_day` |
| `ai_cost_spike` | warning | this month's AI cost ≥ 3 × last month's and ≥ 5 USD | `ai_cost_spike:<tenant>:<YYYY-MM>` | `month`, `cost_usd`, `previous_month`, `previous_cost_usd`, `factor` (`null` when last month was 0) |
| `negative_contribution` | warning (info for a trial or complimentary office) | last full month's contribution < 0 | `negative_contribution:<tenant>:<YYYY-MM>` | `month`, `revenue`, `ai_cost_ils`, `total_direct_costs`, `contribution`, `is_trial`, `is_complimentary` |
| `fx_missing` | warning | AI usage exists and no exchange rate was ever entered | `fx_missing` | `{}` |

- Billing and AI alerts are raised for open (`active`), non-archived, non-operator offices.
- Only the highest quota threshold passed is shown; passing the next one is a new alert (a new key). With no budget there is no quota alert.
- `<day>` in a key is the Israel day of the date involved, so the next unpaid period is a new alert. An alert that was resolved stays `resolved` for as long as its condition lasts.
- `negative_contribution` is not raised when the contribution is null (rate missing).

### `POST /api/admin/alert`

Body `{ key: string, status: 'acknowledged' | 'resolved' | 'open', note?: string }`.

Response: `{ ok: true, key: string, state: string, state_by: string, state_at: string, state_note: string | null }`.

Errors: `400 key_required`, `400 bad_status`.

---

## 12. Audit

Append-only: no endpoint changes or deletes a row. It never holds a password, token, card detail or legal content.

### `GET /api/admin/audit?tenantId&action&actor&from&to&limit&offset`

- `action`: an exact action, or a prefix ending in a dot (`billing.` = every billing action).
- `actor`: exact (`admin-token`, or the admin's e-mail in lower case).
- `limit` default 100, max 500.

```ts
{
  audit: AuditRow[],                // newest first
  total: number, limit: number, offset: number
}

type AuditRow = {
  id: string,
  at: string,
  actor: string,                    // the admin's e-mail, 'admin-token', or 'system'
  action: string,
  target_type: string,              // 'office' | 'user' | 'plan' | 'model_price' | 'fx_rate' | 'setting' | 'alert' | 'system'
  target_id: string,
  tenant_id: string | null, office_name: string | null,   // office_name null once the office is gone
  prev: object | null,              // the values before, where they apply
  next: object | null,              // the values after
  reason: string | null,
  result: 'ok' | 'error',
  ip: string, user_agent: string
}
```

Actions:

| action | written by |
|---|---|
| `office.approve`, `office.restore` | approve (pending → active / suspended → active) |
| `office.reject` | reject |
| `office.suspend` | deactivate |
| `office.archive`, `office.unarchive` | archive / unarchive |
| `office.update` | office-update: name, phone, language, note |
| `office.ai_budget` | office-update: `aiBudgetUsd` |
| `office.plan_assign` | office-update: `planId` |
| `office.password_reset_link` | reset-password (`result: 'error'` when mail was unavailable) |
| `billing.price_change` | billing `priceAmount`; office-update with `applyPlanPrice` |
| `billing.trial_extend` | billing `trialDays` |
| `billing.payment_recorded` | billing `months` |
| `billing.manual_on`, `billing.manual_off` | billing `manual` |
| `billing.cancel`, `billing.reactivate` | billing `cancel` / `reactivate` |
| `billing.plan_label`, `billing.note` | billing `plan` / `billingNote` |
| `plan.create`, `plan.update` | plan |
| `model_price.create`, `model_price.status` | model-price, usage-prices |
| `fx.set` | fx |
| `settings.update` | settings |
| `alert.acknowledge`, `alert.resolve`, `alert.reopen` | alert |
| `system.migrate` | migrate |

Errors: `400 bad_period`.

---

## 13. Settings

### `GET /api/admin/settings`

```ts
{
  settings: Settings,               // what applies now (saved values over the defaults)
  defaults: Settings,
  saved: { [key: string]: { updated_at: string, updated_by: string } }   // only the keys that were ever saved
}

type Settings = {
  quota_thresholds: number[],                       // default [75, 90, 100]; 1–6 numbers, each 1–100; stored sorted, without repeats
  margin_thresholds: { green: number, amber: number },   // default { green: 70, amber: 40 }; 0 ≤ amber < green ≤ 100
  platform_ai_monthly_budget_usd: number | null,    // default null; ≥ 0. Shown on the overview; limits nothing
  ai_emergency_off: boolean,                        // default false. true = every office's AI calls are refused (not the operator's)
  prices_include_vat: boolean,                      // default false
  vat_rate: number,                                 // default 0.18; 0 ≤ rate < 1
  other_direct_cost_per_office_ils: number,         // default 0; AGOROT per office per month, whole number ≥ 0 — an allocation
  payment_fee_percent: number                       // default 0; 0–100
}
```

### `POST /api/admin/settings`

Body `{ key: string, value: any, reason?: string }` — one key per call; `value` has the type of that key above.

Response: `{ ok: true, key: string, value: any, settings: Settings }`.

Errors: `400 unknown_key`, `400 bad_value`.

---

## 14. AI quota — what the office app sees

Checked on the server before a model call is made for an office (`worker/src/admin/quota.ts`).

- Never limited: the operator office, and calls that belong to no known office.
- `ai_emergency_off: true` → every other office's AI call is refused: **`503 {"error":"ai_unavailable"}`**.
- Monthly budget = the office's `ai_budget_usd`, else its plan's, else no limit. When the month's recorded cost ≥ the budget **and** the plan's `overage_policy` is `block`: **`402 {"error":"ai_quota_exceeded","budget_usd":number,"used_usd":number}`**. With `allow` the call goes ahead and only the alert reports it.
- The model asked for is never changed.
- With no budget set and the switch off — the state after this ships — nothing is refused.

Which app requests answer with the refusal itself: `POST /api/draft`, `/api/draft-decision`, `/api/suggest-action`, `/api/split-decision`, `/api/translate`, `/api/briefing-argument`. Note that `402` is also the status of a lapsed subscription, whose body is `{"error":"subscription_required", …}` — tell them apart by `error`.

Background work fails soft: the AI step is skipped and the item is handled as on any failed model call (a document is stored without a summary or draft, an e-mail attachment is filed by the fixed rules or waits for review, the WhatsApp prospect bot sends its fixed reply). `GET /api/briefing` still answers, without the translation it would have added.

**Limitations**

- The check is against **recorded** usage. Calls running at the same moment are not yet recorded, so together they can pass the budget by their own cost. There is no step that reserves budget before a call.
- Usage of a model with no price counts as zero toward the budget.
- Each Worker instance remembers its answer per office for 60 seconds: a change of budget, plan, price or the emergency switch can take up to a minute to be obeyed everywhere.
- If the check itself cannot be made (the control database is unreachable), the call goes ahead.

---

## 15. Schema added (control database)

All additive, created automatically the first time they are needed — on the first admin request, the first AI call of a non-operator office, or the first activity stamp. **Nothing has to be run by hand.** No existing table, column or row is dropped, renamed or rewritten.

New columns on `tenant` (all nullable):

| column | type | meaning |
|---|---|---|
| `phone` | TEXT | |
| `preferred_lang` | TEXT | `he` / `ar` / `en` |
| `admin_note` | TEXT | the admin's own note |
| `suspended_at`, `suspend_reason` | TEXT | set by deactivate, cleared by approve |
| `archived_at` | TEXT | set by archive |
| `plan_id` | TEXT | → `plan.id`; null = `standard` |
| `ai_budget_usd` | REAL | the office's own monthly AI budget; null = the plan's |
| `last_activity_at` | TEXT | stamped at most once an hour per office |

New tables:

| table | columns |
|---|---|
| `admin_audit` | `id, at, actor, action, target_type, target_id, tenant_id, prev, next, reason, result, ip, user_agent` — append-only |
| `plan` | `id, name_he, name_ar, name_en, description, monthly_price, annual_price, currency, included_users, max_users, ai_budget_usd, overage_policy, status, created_at, updated_at` — seeded with `standard` when empty |
| `ai_price_version` | `id, provider, model, input_usd, output_usd, cache_read_usd, cache_write_usd, effective_from, source_url, note, status, created_at, created_by` — the rows of `ai_price` are copied in once, effective `2000-01-01` |
| `fx_rate` | `day (PK), usd_ils, source, created_at, created_by` |
| `admin_setting` | `key (PK), value (JSON), updated_at, updated_by` |
| `admin_alert_state` | `alert_key (PK), status, by, at, note` |

`ai_price` (the old one-price-per-model table) stays as it is; only the old `usage-prices` endpoint still writes to it.

---

## 16. Not built

- **A payment provider.** Payments are typed in by the admin (`method` is always `manual`). No card data exists anywhere.
- **Automatic billing**: no invoices, no recurring charges, no dunning. Standing is derived from dates the admin moves by recording payments.
- **Refunds** and credit notes. A payment row cannot be edited or deleted through the API.
- **Per-user AI usage.** `ai_usage` has no user id; usage is per office, day, feature and model.
- **Multi-factor authentication** for the admin console.
- **Reservation of AI budget** before a call (see the limitations in section 14).
- **Metering of the two Next.js routes that call the AI directly**: `app/api/bot/route.ts` and `app/api/generate-summary/route.ts`. Their usage is not counted, not costed, and not subject to the quota or the emergency switch. Also not counted: speech-to-text (Workers AI), the operator's make.com scenarios, and Adam.
- **History of office states and prices**: counts, MRR and outstanding are as of now; only payments, usage and the audit log are historical.
- **Enforcement of `included_users` / `max_users`**: recorded on the plan only.
- **An exchange-rate feed**: rates are entered by hand.
- **Deleting a plan, an audit row, or an office** (other than rejecting a pending registration, as before).
