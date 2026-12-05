// The control-database tables and columns the admin console needs.
//
// Everything here is ADDITIVE and created lazily, the first time an isolate
// needs it (the pattern of ensure() in terms.ts): new tables with CREATE TABLE
// IF NOT EXISTS, new tenant columns with ALTER TABLE ... ADD COLUMN after
// looking at what the table already has. Nothing is dropped, renamed or
// rewritten, and there is nothing to run by hand.
//
// It is reached from three places: every /api/admin/* request, the AI quota
// check (admin/quota.ts) and the "last activity" stamp (admin/activity.ts).

import type { Env } from '../db';
import { CHARGE_TABLES } from './charges';

/** Columns added to `tenant`. All nullable, so existing rows read as before. */
const TENANT_COLUMNS: Array<[string, string]> = [
  ['phone', 'TEXT'],
  ['preferred_lang', 'TEXT'], // 'he' | 'ar' | 'en'
  ['admin_note', 'TEXT'],
  ['suspended_at', 'TEXT'],
  ['suspend_reason', 'TEXT'],
  ['archived_at', 'TEXT'],
  ['plan_id', 'TEXT'], // -> plan.id; NULL = the 'standard' plan
  ['ai_budget_usd', 'REAL'], // monthly AI allowance of this office; NULL = the plan's
  ['last_activity_at', 'TEXT'],
];

const TABLES = [
  // The two usage tables are created by usage.ts on the first counted call.
  // Repeated here (same definition) so that the admin reads work on a control
  // database where no call was counted yet.
  `CREATE TABLE IF NOT EXISTS ai_usage (
     tenant_id TEXT NOT NULL,
     day TEXT NOT NULL,
     feature TEXT NOT NULL,
     model TEXT NOT NULL,
     calls INTEGER NOT NULL DEFAULT 0,
     input_tokens INTEGER NOT NULL DEFAULT 0,
     output_tokens INTEGER NOT NULL DEFAULT 0,
     cache_read_tokens INTEGER NOT NULL DEFAULT 0,
     cache_write_tokens INTEGER NOT NULL DEFAULT 0,
     PRIMARY KEY (tenant_id, day, feature, model)
   )`,
  `CREATE TABLE IF NOT EXISTS ai_price (
     model TEXT PRIMARY KEY,
     input_usd REAL NOT NULL DEFAULT 0,
     output_usd REAL NOT NULL DEFAULT 0,
     updated_at TEXT NOT NULL
   )`,
  // Append-only: no code path updates or deletes a row of it.
  `CREATE TABLE IF NOT EXISTS admin_audit (
     id TEXT PRIMARY KEY,
     at TEXT NOT NULL,
     actor TEXT NOT NULL,
     action TEXT NOT NULL,
     target_type TEXT NOT NULL DEFAULT '',
     target_id TEXT NOT NULL DEFAULT '',
     tenant_id TEXT,
     prev TEXT,
     next TEXT,
     reason TEXT,
     result TEXT NOT NULL DEFAULT 'ok',
     ip TEXT NOT NULL DEFAULT '',
     user_agent TEXT NOT NULL DEFAULT ''
   )`,
  `CREATE INDEX IF NOT EXISTS idx_admin_audit_at ON admin_audit (at)`,
  `CREATE INDEX IF NOT EXISTS idx_admin_audit_tenant ON admin_audit (tenant_id, at)`,
  `CREATE TABLE IF NOT EXISTS plan (
     id TEXT PRIMARY KEY,
     name_he TEXT NOT NULL DEFAULT '',
     name_ar TEXT NOT NULL DEFAULT '',
     name_en TEXT NOT NULL DEFAULT '',
     description TEXT NOT NULL DEFAULT '',
     monthly_price INTEGER NOT NULL DEFAULT 0,
     annual_price INTEGER NOT NULL DEFAULT 0,
     currency TEXT NOT NULL DEFAULT 'ILS',
     included_users INTEGER NOT NULL DEFAULT 1,
     max_users INTEGER,
     ai_budget_usd REAL,
     overage_policy TEXT NOT NULL DEFAULT 'allow',
     status TEXT NOT NULL DEFAULT 'active',
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL
   )`,
  `CREATE TABLE IF NOT EXISTS ai_price_version (
     id TEXT PRIMARY KEY,
     provider TEXT NOT NULL DEFAULT 'other',
     model TEXT NOT NULL,
     input_usd REAL NOT NULL DEFAULT 0,
     output_usd REAL NOT NULL DEFAULT 0,
     cache_read_usd REAL,
     cache_write_usd REAL,
     effective_from TEXT NOT NULL,
     source_url TEXT,
     note TEXT,
     status TEXT NOT NULL DEFAULT 'active',
     created_at TEXT NOT NULL,
     created_by TEXT NOT NULL DEFAULT ''
   )`,
  `CREATE INDEX IF NOT EXISTS idx_ai_price_version_model ON ai_price_version (model, effective_from)`,
  `CREATE TABLE IF NOT EXISTS fx_rate (
     day TEXT PRIMARY KEY,
     usd_ils REAL NOT NULL,
     source TEXT,
     created_at TEXT NOT NULL,
     created_by TEXT NOT NULL DEFAULT ''
   )`,
  `CREATE TABLE IF NOT EXISTS admin_setting (
     key TEXT PRIMARY KEY,
     value TEXT NOT NULL,
     updated_at TEXT NOT NULL,
     updated_by TEXT NOT NULL DEFAULT ''
   )`,
  `CREATE TABLE IF NOT EXISTS admin_alert_state (
     alert_key TEXT PRIMARY KEY,
     status TEXT NOT NULL,
     by TEXT NOT NULL DEFAULT '',
     at TEXT NOT NULL,
     note TEXT
   )`,
];

/** The provider a model id belongs to, in SQL (the same rule as providerOf). */
const PROVIDER_SQL = `CASE WHEN model LIKE 'claude-%' THEN 'anthropic'
       WHEN model LIKE 'gpt-%' OR model LIKE 'o1%' OR model LIKE 'o3%' THEN 'openai'
       WHEN model LIKE 'gemini-%' THEN 'google'
       ELSE 'other' END`;

async function build(env: Env): Promise<void> {
  const db = env.CONTROL_DB;
  await db.batch([...TABLES, ...CHARGE_TABLES].map((sql) => db.prepare(sql)));

  // The tenant columns that are still missing. When the table cannot be
  // described, every column is tried: one that is already there answers
  // "duplicate column name", which is the same as success.
  let have = new Set<string>();
  try {
    const info = await db.prepare('PRAGMA table_info(tenant)').all<{ name: string }>();
    have = new Set((info.results ?? []).map((c) => String(c.name)));
  } catch (e) {
    console.warn('[admin] tenant table could not be described; adding columns one by one', e);
  }
  for (const [name, type] of TENANT_COLUMNS) {
    if (have.has(name)) continue;
    try {
      await db.prepare(`ALTER TABLE tenant ADD COLUMN ${name} ${type}`).run();
    } catch (e) {
      // Two isolates starting together both try; the second finds it there.
      if (!/duplicate column/i.test(e instanceof Error ? e.message : String(e))) throw e;
    }
  }

  const now = new Date().toISOString();
  await db.batch([
    // The one plan that exists in practice today: 699 ILS a month, a year is
    // twelve months, no AI limit. Seeded only into an EMPTY table, so a plan
    // the operator later changes or archives is never put back.
    db
      .prepare(
        `INSERT INTO plan (id, name_he, name_ar, name_en, description, monthly_price, annual_price, currency,
                           included_users, max_users, ai_budget_usd, overage_policy, status, created_at, updated_at)
         SELECT 'standard', 'סטנדרטי', 'قياسي', 'Standard', '', 69900, 838800, 'ILS', 1, NULL, NULL, 'allow', 'active', ?1, ?1
          WHERE NOT EXISTS (SELECT 1 FROM plan)`,
      )
      .bind(now),
    // The prices entered so far (ai_price, one row per model, overwritten in
    // place) become the first version of each model, in force since 2000 — so
    // every past day costs what it cost before. The old console priced a cache
    // read at a tenth of the input price and a cache write at 1.25 times it;
    // those are written out here so the figures stay the same. Done once: the
    // marker row below stops a later run from copying again.
    db
      .prepare(
        `INSERT OR IGNORE INTO ai_price_version
           (id, provider, model, input_usd, output_usd, cache_read_usd, cache_write_usd,
            effective_from, source_url, note, status, created_at, created_by)
         SELECT 'legacy:' || model, ${PROVIDER_SQL}, model, input_usd, output_usd, input_usd * 0.1, input_usd * 1.25,
                '2000-01-01', NULL, 'copied from the earlier price list', 'active', updated_at, 'system'
           FROM ai_price
          WHERE NOT EXISTS (SELECT 1 FROM admin_setting WHERE key = '_ai_price_copied')`,
      ),
    db
      .prepare(
        `INSERT OR IGNORE INTO admin_setting (key, value, updated_at, updated_by)
         VALUES ('_ai_price_copied', 'true', ?1, 'system')`,
      )
      .bind(now),
  ]);
}

let ready = false;
let running: Promise<void> | null = null;

/** Make sure the admin tables and columns exist. One round of statements per
 *  isolate; after that it is a flag. */
export async function ensureAdminSchema(env: Env): Promise<void> {
  if (ready) return;
  if (!running) {
    running = build(env)
      .then(() => {
        ready = true;
      })
      .finally(() => {
        running = null;
      });
  }
  await running;
}
