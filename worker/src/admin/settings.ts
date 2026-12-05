// The operator's own settings for the admin console's figures and for the AI
// switch. One row per key in `admin_setting`; a key that was never saved reads
// as its default below — and every default leaves the offices exactly as they
// were: no limit, no switch thrown.

import type { Env } from '../db';
import { reasonOf, writeAudit, type Result } from './audit';
import { clearAiGateCache } from './quota';

export type Settings = {
  /** Percentages of an office's monthly AI budget at which an alert is raised. */
  quota_thresholds: number[];
  /** Margin percentages: at or above `green` is green, at or above `amber` is
   *  amber, below that and not negative is orange, negative is red. */
  margin_thresholds: { green: number; amber: number };
  /** What the operator means to spend on AI in a month, all offices together
   *  (USD). Shown against the month's cost; it limits nothing. */
  platform_ai_monthly_budget_usd: number | null;
  /** True: every AI call of every office but the operator's is refused. */
  ai_emergency_off: boolean;
  /** True: the amounts in `payment` and `price_amount` include VAT. */
  prices_include_vat: boolean;
  /** VAT as a fraction (0.18 = 18%). */
  vat_rate: number;
  /** Other direct cost per office per month, in AGOROT — an allocation the
   *  operator chooses, spread evenly; nothing measures it. */
  other_direct_cost_per_office_ils: number;
  /** Payment handling fee as a percentage of revenue. */
  payment_fee_percent: number;
};

export const DEFAULT_SETTINGS: Settings = {
  quota_thresholds: [75, 90, 100],
  margin_thresholds: { green: 70, amber: 40 },
  platform_ai_monthly_budget_usd: null,
  ai_emergency_off: false,
  prices_include_vat: false,
  vat_rate: 0.18,
  other_direct_cost_per_office_ils: 0,
  payment_fee_percent: 0,
};

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** The value as it will be stored, or undefined when it is not valid for the key. */
function valid<K extends keyof Settings>(key: K, v: unknown): Settings[K] | undefined {
  const ok = (x: unknown) => x as Settings[K];
  switch (key) {
    case 'quota_thresholds': {
      if (!Array.isArray(v) || v.length < 1 || v.length > 6) return undefined;
      const list = v.map(num);
      if (list.some((n) => n === null || n < 1 || n > 100)) return undefined;
      return ok([...new Set(list as number[])].sort((a, b) => a - b));
    }
    case 'margin_thresholds': {
      const o = (v ?? {}) as { green?: unknown; amber?: unknown };
      const green = num(o.green);
      const amber = num(o.amber);
      if (green === null || amber === null || amber < 0 || green > 100 || green <= amber) return undefined;
      return ok({ green, amber });
    }
    case 'platform_ai_monthly_budget_usd': {
      if (v === null) return ok(null);
      const n = num(v);
      return n === null || n < 0 ? undefined : ok(n);
    }
    case 'ai_emergency_off':
    case 'prices_include_vat':
      return typeof v === 'boolean' ? ok(v) : undefined;
    case 'vat_rate': {
      const n = num(v);
      return n === null || n < 0 || n >= 1 ? undefined : ok(n);
    }
    case 'other_direct_cost_per_office_ils': {
      const n = num(v);
      return n === null || n < 0 || !Number.isInteger(n) ? undefined : ok(n);
    }
    case 'payment_fee_percent': {
      const n = num(v);
      return n === null || n < 0 || n > 100 ? undefined : ok(n);
    }
    default:
      return undefined;
  }
}

const isKey = (k: string): k is keyof Settings => Object.prototype.hasOwnProperty.call(DEFAULT_SETTINGS, k);

/** The settings in force: what was saved, over the defaults. A stored value
 *  that is no longer valid for its key reads as the default. */
export async function getSettings(env: Env): Promise<Settings> {
  const rs = await env.CONTROL_DB.prepare('SELECT key, value FROM admin_setting').all<{ key: string; value: string }>();
  const out: Settings = { ...DEFAULT_SETTINGS };
  for (const r of rs.results ?? []) {
    if (!isKey(r.key)) continue;
    try {
      const v = valid(r.key, JSON.parse(r.value));
      if (v !== undefined) (out as Record<string, unknown>)[r.key] = v;
    } catch {
      /* unreadable: the default stands */
    }
  }
  return out;
}

/** GET /api/admin/settings */
export async function readSettings(env: Env): Promise<Result> {
  const rs = await env.CONTROL_DB.prepare(
    "SELECT key, updated_at, updated_by FROM admin_setting WHERE key NOT LIKE '\\_%' ESCAPE '\\'",
  ).all<{ key: string; updated_at: string; updated_by: string }>();
  const saved: Record<string, { updated_at: string; updated_by: string }> = {};
  for (const r of rs.results ?? []) {
    if (isKey(r.key)) saved[r.key] = { updated_at: r.updated_at, updated_by: r.updated_by };
  }
  return { status: 200, body: { settings: await getSettings(env), defaults: DEFAULT_SETTINGS, saved } };
}

/** POST /api/admin/settings — `{ key, value, reason? }` */
export async function saveSetting(
  env: Env,
  request: Request,
  actor: string,
  body: { key?: unknown; value?: unknown; reason?: unknown },
): Promise<Result> {
  const key = String(body?.key || '');
  if (!isKey(key)) return { status: 400, body: { error: 'unknown_key' } };
  const value = valid(key, body.value);
  if (value === undefined) return { status: 400, body: { error: 'bad_value' } };
  const before = (await getSettings(env))[key];
  await env.CONTROL_DB.prepare(
    `INSERT INTO admin_setting (key, value, updated_at, updated_by) VALUES (?1, ?2, ?3, ?4)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_at = excluded.updated_at, updated_by = excluded.updated_by`,
  )
    .bind(key, JSON.stringify(value), new Date().toISOString(), actor)
    .run();
  // The AI switch is read by the quota check, which remembers its answer for a
  // minute: forgotten here, so this isolate obeys at once.
  clearAiGateCache();
  await writeAudit(env, request, {
    action: 'settings.update',
    targetType: 'setting',
    targetId: key,
    prev: { value: before },
    next: { value },
    reason: reasonOf(body.reason),
  });
  return { status: 200, body: { ok: true, key, value, settings: await getSettings(env) } };
}
