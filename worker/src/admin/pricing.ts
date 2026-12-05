// What the counted AI usage costs.
//
// usage.ts counts calls and tokens per office, day, feature and model. Here the
// counts are turned into money:
//
//   • Model prices are VERSIONS (`ai_price_version`): a price change adds a row
//     with the day it takes effect; no row is ever overwritten. A day's usage
//     costs what the version in force on that day says — the one with the
//     latest `effective_from` on or before the day. Usage of a model with no
//     such version has no cost (null) and is reported as unpriced.
//   • Costs are in USD, as the provider bills them. The ILS figure is an
//     ESTIMATE made with the rate the operator entered (`fx_rate`): each day's
//     cost at the latest rate on or before that day. With no such rate the ILS
//     figure is null — USD is never added to ILS any other way.

import type { Env } from '../db';
import { reasonOf, writeAudit, type Result } from './audit';
import { isDay, israelDay } from './dates';
import { clearAiGateCache } from './quota';

// ---------------------------------------------------------------------------
// Price versions
// ---------------------------------------------------------------------------

export type PriceVersion = {
  id: string;
  provider: string;
  model: string;
  input_usd: number;
  output_usd: number;
  cache_read_usd: number | null;
  cache_write_usd: number | null;
  effective_from: string;
  source_url: string | null;
  note: string | null;
  status: string;
  created_at: string;
  created_by: string;
};

export function providerOf(model: string): string {
  const m = model.toLowerCase();
  if (m.startsWith('claude-')) return 'anthropic';
  if (m.startsWith('gpt-') || m.startsWith('o1') || m.startsWith('o3')) return 'openai';
  if (m.startsWith('gemini-')) return 'google';
  return 'other';
}

const VERSION_COLUMNS =
  'id, provider, model, input_usd, output_usd, cache_read_usd, cache_write_usd, effective_from, source_url, note, status, created_at, created_by';

/** The versions in force, per model, newest first. */
export type PriceIndex = Map<string, PriceVersion[]>;

export function indexPrices(rows: PriceVersion[]): PriceIndex {
  const idx: PriceIndex = new Map();
  for (const r of rows) {
    if (r.status !== 'active') continue;
    const list = idx.get(r.model) || [];
    list.push(r);
    idx.set(r.model, list);
  }
  // Two versions that take effect on the same day: the one entered last wins.
  for (const list of idx.values()) {
    list.sort((a, b) => b.effective_from.localeCompare(a.effective_from) || b.created_at.localeCompare(a.created_at));
  }
  return idx;
}

/** The statement that reads every version — for a batch with other reads. */
export function priceVersionsStatement(env: Env): D1PreparedStatement {
  return env.CONTROL_DB.prepare(`SELECT ${VERSION_COLUMNS} FROM ai_price_version`);
}

export async function loadPrices(env: Env): Promise<PriceIndex> {
  const rs = await priceVersionsStatement(env).all<PriceVersion>();
  return indexPrices(rs.results ?? []);
}

/** The version of a model in force on a day, or null. */
export function priceOn(idx: PriceIndex, model: string, day: string): PriceVersion | null {
  for (const v of idx.get(model) || []) {
    if (v.effective_from <= day) return v;
  }
  return null;
}

export type Tokens = {
  calls: number;
  input_tokens: number;
  output_tokens: number;
  cache_read_tokens: number;
  cache_write_tokens: number;
};

/** USD for a count of tokens at one version's prices (per million tokens). A
 *  cache price that was not entered falls back to the input price. */
export function costUsd(t: Tokens, v: PriceVersion): number {
  return (
    (t.input_tokens * v.input_usd +
      t.output_tokens * v.output_usd +
      t.cache_read_tokens * (v.cache_read_usd ?? v.input_usd) +
      t.cache_write_tokens * (v.cache_write_usd ?? v.input_usd)) /
    1_000_000
  );
}

// ---------------------------------------------------------------------------
// Exchange rate
// ---------------------------------------------------------------------------

export type FxRow = { day: string; usd_ils: number; source: string | null; created_at: string; created_by: string };

/** Every rate entered, oldest first. */
export async function loadFx(env: Env): Promise<FxRow[]> {
  const rs = await env.CONTROL_DB.prepare(
    'SELECT day, usd_ils, source, created_at, created_by FROM fx_rate ORDER BY day ASC',
  ).all<FxRow>();
  return rs.results ?? [];
}

/** ILS per USD on a day: the latest rate entered on or before it, or null. */
export function fxOn(fx: FxRow[], day: string): number | null {
  let rate: number | null = null;
  for (const r of fx) {
    if (r.day > day) break;
    rate = r.usd_ils;
  }
  return rate;
}

// ---------------------------------------------------------------------------
// Costed usage
// ---------------------------------------------------------------------------

export type CostedRow = Tokens & {
  day: string;
  model: string;
  tenant_id: string;
  feature: string;
  /** Null when no price version covers the day. */
  cost_usd: number | null;
  /** ILS per USD for the day, or null when no rate covers it. */
  rate: number | null;
};

export type UsageFilter = { from: string; to: string; tenantId?: string; model?: string; feature?: string };

/**
 * The usage of a period, grouped by day and model (cost depends on both) and,
 * when asked, by office and by feature — with each row's cost worked out.
 */
export async function scanUsage(
  env: Env,
  f: UsageFilter,
  by: { tenant?: boolean; feature?: boolean },
  prices?: PriceIndex,
  fx?: FxRow[],
): Promise<CostedRow[]> {
  const where = ['day >= ?1', 'day <= ?2'];
  const binds: unknown[] = [f.from, f.to];
  const add = (col: string, v: string | undefined) => {
    if (!v) return;
    binds.push(v);
    where.push(`${col} = ?${binds.length}`);
  };
  add('tenant_id', f.tenantId);
  add('model', f.model);
  add('feature', f.feature);
  const dims = ['day', 'model', ...(by.tenant ? ['tenant_id'] : []), ...(by.feature ? ['feature'] : [])];
  const [rs, idx, rates] = await Promise.all([
    env.CONTROL_DB.prepare(
      `SELECT ${dims.join(', ')},
              SUM(calls) AS calls,
              SUM(input_tokens) AS input_tokens,
              SUM(output_tokens) AS output_tokens,
              SUM(cache_read_tokens) AS cache_read_tokens,
              SUM(cache_write_tokens) AS cache_write_tokens
         FROM ai_usage
        WHERE ${where.join(' AND ')}
        GROUP BY ${dims.join(', ')}`,
    )
      .bind(...binds)
      .all<Record<string, unknown>>(),
    prices ? Promise.resolve(prices) : loadPrices(env),
    fx ? Promise.resolve(fx) : loadFx(env),
  ]);
  return (rs.results ?? []).map((r) => {
    const t: Tokens = {
      calls: Number(r.calls) || 0,
      input_tokens: Number(r.input_tokens) || 0,
      output_tokens: Number(r.output_tokens) || 0,
      cache_read_tokens: Number(r.cache_read_tokens) || 0,
      cache_write_tokens: Number(r.cache_write_tokens) || 0,
    };
    const day = String(r.day);
    const model = String(r.model);
    const v = priceOn(idx, model, day);
    return {
      ...t,
      day,
      model,
      tenant_id: by.tenant ? String(r.tenant_id) : '',
      feature: by.feature ? String(r.feature) : '',
      cost_usd: v ? costUsd(t, v) : null,
      rate: fxOn(rates, day),
    };
  });
}

/** The wire shape of a sum of usage. */
export type UsageTotals = Tokens & {
  /** USD. Null when none of the usage has a price. */
  cost_usd: number | null;
  /** Agorot, estimated. Null when `cost_usd` is null or a rate is missing. */
  cost_ils: number | null;
  /** True when some of the usage has no price: `cost_usd` then covers only the priced part. */
  unpriced: boolean;
  /** True when a day with a cost has no exchange rate on or before it. */
  fx_missing: boolean;
};

const round6 = (n: number) => Math.round(n * 1e6) / 1e6;

/** Adds costed rows up. */
export class UsageSum {
  private t: Tokens = { calls: 0, input_tokens: 0, output_tokens: 0, cache_read_tokens: 0, cache_write_tokens: 0 };
  private usd = 0;
  private agorot = 0;
  private priced = false;
  private unpriced = false;
  private fxMissing = false;

  add(r: CostedRow): this {
    this.t.calls += r.calls;
    this.t.input_tokens += r.input_tokens;
    this.t.output_tokens += r.output_tokens;
    this.t.cache_read_tokens += r.cache_read_tokens;
    this.t.cache_write_tokens += r.cache_write_tokens;
    if (r.cost_usd === null) {
      this.unpriced = true;
    } else {
      this.priced = true;
      this.usd += r.cost_usd;
      if (r.rate !== null) this.agorot += r.cost_usd * r.rate * 100;
      else if (r.cost_usd > 0) this.fxMissing = true;
    }
    return this;
  }

  /** USD so far (the priced part). */
  get costUsd(): number {
    return this.usd;
  }

  out(): UsageTotals {
    const cost_usd = this.unpriced && !this.priced ? null : round6(this.usd);
    return {
      ...this.t,
      cost_usd,
      cost_ils: cost_usd === null || this.fxMissing ? null : Math.round(this.agorot),
      unpriced: this.unpriced,
      fx_missing: this.fxMissing,
    };
  }
}

/** Sums of rows by a key. */
export function sumBy(rows: CostedRow[], key: (r: CostedRow) => string): Map<string, UsageSum> {
  const out = new Map<string, UsageSum>();
  for (const r of rows) {
    const k = key(r);
    let s = out.get(k);
    if (!s) out.set(k, (s = new UsageSum()));
    s.add(r);
  }
  return out;
}

/** The models, among rows, that have usage without a price. */
export function unpricedModels(rows: CostedRow[]): Array<{ model: string; calls: number; first_day: string; last_day: string }> {
  const m = new Map<string, { model: string; calls: number; first_day: string; last_day: string }>();
  for (const r of rows) {
    if (r.cost_usd !== null) continue;
    const e = m.get(r.model);
    if (!e) m.set(r.model, { model: r.model, calls: r.calls, first_day: r.day, last_day: r.day });
    else {
      e.calls += r.calls;
      if (r.day < e.first_day) e.first_day = r.day;
      if (r.day > e.last_day) e.last_day = r.day;
    }
  }
  return [...m.values()].sort((a, b) => a.model.localeCompare(b.model));
}

// ---------------------------------------------------------------------------
// Endpoints: model prices
// ---------------------------------------------------------------------------

/** GET /api/admin/model-prices */
export async function listModelPrices(env: Env): Promise<Result> {
  const [versions, usage] = await env.CONTROL_DB.batch<Record<string, unknown>>([
    env.CONTROL_DB.prepare(
      `SELECT ${VERSION_COLUMNS} FROM ai_price_version ORDER BY effective_from DESC, created_at DESC`,
    ),
    env.CONTROL_DB.prepare(
      'SELECT model, MIN(day) AS first_day, MAX(day) AS last_day, SUM(calls) AS calls FROM ai_usage GROUP BY model',
    ),
  ]);
  const rows = (versions!.results ?? []) as unknown as PriceVersion[];
  const idx = indexPrices(rows);
  const today = israelDay();
  const current = new Set<string>();
  for (const model of idx.keys()) {
    const v = priceOn(idx, model, today);
    if (v) current.add(v.id);
  }
  // A model is without a price when some day of its usage is covered by no
  // version: it has none at all, or its first one starts after the usage did.
  const models_without_price: Array<Record<string, unknown>> = [];
  for (const u of usage!.results ?? []) {
    const model = String(u.model);
    const list = idx.get(model) || [];
    const earliest = list.length ? list[list.length - 1]!.effective_from : null;
    const first = String(u.first_day);
    if (earliest !== null && earliest <= first) continue;
    models_without_price.push({
      model,
      provider: providerOf(model),
      first_day: first,
      last_day: String(u.last_day),
      calls: Number(u.calls) || 0,
      reason: earliest === null ? 'no_version' : 'usage_before_first_version',
      first_version_from: earliest,
    });
  }
  return {
    status: 200,
    body: {
      versions: rows.map((v) => ({ ...v, current: current.has(v.id) })),
      models_without_price,
      today,
    },
  };
}

type PriceBody = {
  id?: unknown;
  status?: unknown;
  provider?: unknown;
  model?: unknown;
  inputUsd?: unknown;
  outputUsd?: unknown;
  cacheReadUsd?: unknown;
  cacheWriteUsd?: unknown;
  effectiveFrom?: unknown;
  sourceUrl?: unknown;
  note?: unknown;
  allowBackdate?: unknown;
  reason?: unknown;
};

const price = (v: unknown): number | null =>
  typeof v === 'number' && Number.isFinite(v) && v >= 0 && v < 100_000 ? v : null;

/** Add one version. Shared by the new endpoint and the old usage-prices one. */
async function addVersion(
  env: Env,
  request: Request,
  actor: string,
  v: Omit<PriceVersion, 'id' | 'status' | 'created_at' | 'created_by'>,
  extra: { backdated: boolean; reason: string; via?: string },
): Promise<PriceVersion> {
  const before = priceOn(await loadPrices(env), v.model, v.effective_from);
  const row: PriceVersion = {
    ...v,
    id: crypto.randomUUID(),
    status: 'active',
    created_at: new Date().toISOString(),
    created_by: actor,
  };
  await env.CONTROL_DB.prepare(
    `INSERT INTO ai_price_version (${VERSION_COLUMNS}) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)`,
  )
    .bind(
      row.id,
      row.provider,
      row.model,
      row.input_usd,
      row.output_usd,
      row.cache_read_usd,
      row.cache_write_usd,
      row.effective_from,
      row.source_url,
      row.note,
      row.status,
      row.created_at,
      row.created_by,
    )
    .run();
  clearAiGateCache();
  await writeAudit(env, request, {
    action: 'model_price.create',
    targetType: 'model_price',
    targetId: row.id,
    prev: before
      ? {
          id: before.id,
          effective_from: before.effective_from,
          input_usd: before.input_usd,
          output_usd: before.output_usd,
          cache_read_usd: before.cache_read_usd,
          cache_write_usd: before.cache_write_usd,
        }
      : null,
    next: {
      model: row.model,
      provider: row.provider,
      effective_from: row.effective_from,
      input_usd: row.input_usd,
      output_usd: row.output_usd,
      cache_read_usd: row.cache_read_usd,
      cache_write_usd: row.cache_write_usd,
      source_url: row.source_url,
      // Said outright: a backdated price changes what past days are reported to have cost.
      backdated: extra.backdated,
      ...(extra.via ? { via: extra.via } : {}),
    },
    reason: extra.reason,
  });
  return row;
}

/** POST /api/admin/model-price — a new version, or `{ id, status }` to switch one off / on. */
export async function saveModelPrice(env: Env, request: Request, actor: string, body: PriceBody): Promise<Result> {
  const reason = reasonOf(body?.reason);

  // --- change the status of an existing version --------------------------
  if (body?.id !== undefined && body?.id !== null && body?.id !== '') {
    const id = String(body.id);
    const status = String(body.status || '');
    if (!['active', 'disabled', 'archived'].includes(status)) return { status: 400, body: { error: 'bad_status' } };
    const row = await env.CONTROL_DB.prepare(`SELECT ${VERSION_COLUMNS} FROM ai_price_version WHERE id = ?1`)
      .bind(id)
      .first<PriceVersion>();
    if (!row) return { status: 404, body: { error: 'not_found' } };
    if (row.status !== status) {
      await env.CONTROL_DB.prepare('UPDATE ai_price_version SET status = ?2 WHERE id = ?1').bind(id, status).run();
      clearAiGateCache();
      await writeAudit(env, request, {
        action: 'model_price.status',
        targetType: 'model_price',
        targetId: id,
        prev: { status: row.status, model: row.model, effective_from: row.effective_from },
        next: { status },
        reason,
      });
    }
    return { status: 200, body: { ok: true, version: { ...row, status } } };
  }

  // --- a new version -----------------------------------------------------
  const model = String(body?.model || '').trim().slice(0, 80);
  const input = price(body?.inputUsd);
  const output = price(body?.outputUsd);
  const optional = (v: unknown): number | null | undefined => (v === undefined || v === null ? null : (price(v) ?? undefined));
  const cacheRead = optional(body?.cacheReadUsd);
  const cacheWrite = optional(body?.cacheWriteUsd);
  if (!model) return { status: 400, body: { error: 'model_required' } };
  if (input === null || output === null || cacheRead === undefined || cacheWrite === undefined) {
    return { status: 400, body: { error: 'bad_price' } };
  }
  const today = israelDay();
  const effectiveFrom = body?.effectiveFrom === undefined || body?.effectiveFrom === null || body?.effectiveFrom === ''
    ? today
    : body.effectiveFrom;
  if (!isDay(effectiveFrom)) return { status: 400, body: { error: 'bad_effective_from' } };

  // A price that reaches back changes what days already reported are said to
  // have cost. That is allowed for a model that has no price yet (its usage
  // had no cost at all). Once a model has a version, a day before today — or
  // before its newest version — has to be asked for outright, with a reason.
  const existing = await env.CONTROL_DB.prepare(
    "SELECT MAX(effective_from) AS latest FROM ai_price_version WHERE model = ?1 AND status != 'archived'",
  )
    .bind(model)
    .first<{ latest: string | null }>();
  const latest = existing?.latest || null;
  const backdated = latest !== null && (effectiveFrom < latest || effectiveFrom < today);
  if (backdated) {
    if (body?.allowBackdate !== true) return { status: 400, body: { error: 'backdate_not_allowed', latest_effective_from: latest } };
    if (!reason) return { status: 400, body: { error: 'reason_required' } };
  }

  const version = await addVersion(
    env,
    request,
    actor,
    {
      provider: String(body?.provider || '').trim().toLowerCase().slice(0, 40) || providerOf(model),
      model,
      input_usd: input,
      output_usd: output,
      cache_read_usd: cacheRead,
      cache_write_usd: cacheWrite,
      effective_from: effectiveFrom,
      source_url: String(body?.sourceUrl || '').trim().slice(0, 500) || null,
      note: String(body?.note || '').trim().slice(0, 500) || null,
    },
    { backdated, reason },
  );
  return { status: 200, body: { ok: true, version, backdated } };
}

/**
 * The old POST /api/admin/usage-prices, after it saved the price the old way:
 * the same price becomes a version in force from today (Israel). The old
 * console prices a cache read at a tenth of the input price and a cache write
 * at 1.25 times it, so the version says the same and both screens agree.
 */
export async function versionFromLegacyPrice(
  env: Env,
  request: Request,
  actor: string,
  body: { model?: unknown; input_usd?: unknown; output_usd?: unknown },
): Promise<void> {
  const model = String(body?.model || '').trim().slice(0, 80);
  const input = Number(body?.input_usd);
  const output = Number(body?.output_usd);
  if (!model || !Number.isFinite(input) || !Number.isFinite(output)) return;
  await addVersion(
    env,
    request,
    actor,
    {
      provider: providerOf(model),
      model,
      input_usd: input,
      output_usd: output,
      cache_read_usd: input * 0.1,
      cache_write_usd: input * 1.25,
      effective_from: israelDay(),
      source_url: null,
      note: null,
    },
    { backdated: false, reason: '', via: 'usage-prices' },
  );
}

/** The price in force today for each model, in the shape of the old `ai_price`
 *  rows — what GET /api/admin/usage returns as `prices`. */
export async function currentPricesLegacyShape(
  env: Env,
): Promise<Array<{ model: string; input_usd: number; output_usd: number; updated_at: string }>> {
  const idx = await loadPrices(env);
  const today = israelDay();
  const out: Array<{ model: string; input_usd: number; output_usd: number; updated_at: string }> = [];
  for (const model of idx.keys()) {
    const v = priceOn(idx, model, today);
    if (v) out.push({ model, input_usd: v.input_usd, output_usd: v.output_usd, updated_at: v.created_at });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Endpoints: exchange rate
// ---------------------------------------------------------------------------

/** GET /api/admin/fx */
export async function listFx(env: Env): Promise<Result> {
  const rates = (await loadFx(env)).reverse();
  const today = israelDay();
  return {
    status: 200,
    body: { rates, current: rates.find((r) => r.day <= today) || null, today },
  };
}

/** POST /api/admin/fx — `{ day, usdIls, source? }` */
export async function saveFx(
  env: Env,
  request: Request,
  actor: string,
  body: { day?: unknown; usdIls?: unknown; source?: unknown; reason?: unknown },
): Promise<Result> {
  const day = body?.day === undefined || body?.day === null || body?.day === '' ? israelDay() : body.day;
  if (!isDay(day) || day > israelDay()) return { status: 400, body: { error: 'bad_day' } };
  const rate = body?.usdIls;
  // Outside this range it is a typing mistake, not an exchange rate.
  if (typeof rate !== 'number' || !Number.isFinite(rate) || rate < 1 || rate > 20) {
    return { status: 400, body: { error: 'bad_rate' } };
  }
  const before = await env.CONTROL_DB.prepare('SELECT day, usd_ils, source FROM fx_rate WHERE day = ?1')
    .bind(day)
    .first<{ day: string; usd_ils: number; source: string | null }>();
  const source = String(body?.source || '').trim().slice(0, 200) || null;
  const now = new Date().toISOString();
  // One rate per day: entering a day again corrects it (the audit row keeps
  // what it was).
  await env.CONTROL_DB.prepare(
    `INSERT INTO fx_rate (day, usd_ils, source, created_at, created_by) VALUES (?1, ?2, ?3, ?4, ?5)
     ON CONFLICT(day) DO UPDATE SET usd_ils = excluded.usd_ils, source = excluded.source,
                                    created_at = excluded.created_at, created_by = excluded.created_by`,
  )
    .bind(day, rate, source, now, actor)
    .run();
  await writeAudit(env, request, {
    action: 'fx.set',
    targetType: 'fx_rate',
    targetId: day,
    prev: before ? { usd_ils: before.usd_ils, source: before.source } : null,
    next: { usd_ils: rate, source },
    reason: reasonOf(body?.reason),
  });
  return { status: 200, body: { ok: true, rate: { day, usd_ils: rate, source, created_at: now, created_by: actor } } };
}
