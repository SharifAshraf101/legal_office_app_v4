// Charges: what the operator asked an office to pay, typed by hand.
//
// A charge is a RECORD only. It never changes an office's access: access is
// derived from `paid_until`, which only a recorded payment moves
// (POST /api/admin/billing). A charge is closed by hand ("paid"), optionally
// naming the payment that settled it, or canceled with a reason. Rows are
// never deleted.

import type { Env } from '../db';
import { paging, reasonOf, writeAudit, type Result } from './audit';
import { isDay, israelDay } from './dates';

export const CHARGE_TABLES = [
  `CREATE TABLE IF NOT EXISTS charge (
     id TEXT PRIMARY KEY,
     tenant_id TEXT NOT NULL,
     amount INTEGER NOT NULL,
     currency TEXT NOT NULL DEFAULT 'ILS',
     description TEXT NOT NULL DEFAULT '',
     period_start TEXT,
     period_end TEXT,
     due_date TEXT NOT NULL,
     status TEXT NOT NULL DEFAULT 'open',
     payment_id TEXT,
     closed_at TEXT,
     closed_by TEXT,
     close_note TEXT,
     created_at TEXT NOT NULL,
     created_by TEXT NOT NULL DEFAULT ''
   )`,
  `CREATE INDEX IF NOT EXISTS idx_charge_tenant ON charge (tenant_id, created_at)`,
  `CREATE INDEX IF NOT EXISTS idx_charge_status ON charge (status, due_date)`,
];

const STATUSES = ['open', 'paid', 'canceled'];

type ChargeRow = {
  id: string;
  tenant_id: string;
  amount: number;
  currency: string;
  description: string;
  period_start: string | null;
  period_end: string | null;
  due_date: string;
  status: string;
  payment_id: string | null;
  closed_at: string | null;
  closed_by: string | null;
  close_note: string | null;
  created_at: string;
  created_by: string;
};

/**
 * GET /api/admin/charges?tenantId&status&limit&offset
 *
 * `status`: open | paid | canceled | overdue (open and past its due day) | all
 * (default). Newest first. Totals cover every charge of the office filter,
 * whatever the status filter: open and overdue counts and ILS amounts.
 */
export async function listCharges(env: Env, url: URL): Promise<Result> {
  const tenantId = (url.searchParams.get('tenantId') || '').trim();
  const status = (url.searchParams.get('status') || 'all').trim();
  if (status !== 'all' && status !== 'overdue' && !STATUSES.includes(status)) {
    return { status: 400, body: { error: 'bad_filter' } };
  }
  const today = israelDay();
  const where: string[] = [];
  const binds: unknown[] = [];
  const add = (sql: string, v: unknown) => {
    binds.push(v);
    where.push(sql.replace('?', '?' + binds.length));
  };
  if (tenantId) add('c.tenant_id = ?', tenantId);
  const officeCond = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const officeBinds = [...binds];
  if (status === 'overdue') {
    where.push("c.status = 'open'");
    add('c.due_date < ?', today);
  } else if (status !== 'all') add('c.status = ?', status);
  const cond = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const { limit, offset } = paging(url, 100, 500);

  const [rows, count, open] = await env.CONTROL_DB.batch<Record<string, unknown>>([
    env.CONTROL_DB.prepare(
      `SELECT c.*, t.name AS office_name
         FROM charge c LEFT JOIN tenant t ON t.id = c.tenant_id
         ${cond}
        ORDER BY c.created_at DESC
        LIMIT ${limit} OFFSET ${offset}`,
    ).bind(...binds),
    env.CONTROL_DB.prepare(`SELECT COUNT(*) AS n FROM charge c ${cond}`).bind(...binds),
    env.CONTROL_DB.prepare(
      `SELECT c.currency AS currency,
              COUNT(*) AS n, SUM(c.amount) AS amount,
              SUM(CASE WHEN c.due_date < ?${officeBinds.length + 1} THEN 1 ELSE 0 END) AS overdue_n,
              SUM(CASE WHEN c.due_date < ?${officeBinds.length + 1} THEN c.amount ELSE 0 END) AS overdue_amount
         FROM charge c ${officeCond ? officeCond + ' AND' : 'WHERE'} c.status = 'open'
        GROUP BY c.currency`,
    ).bind(...officeBinds, today),
  ]);
  const by = (open!.results ?? []).map((r) => ({
    currency: String(r.currency || 'ILS'),
    count: Number(r.n) || 0,
    amount: Number(r.amount) || 0,
    overdue_count: Number(r.overdue_n) || 0,
    overdue_amount: Number(r.overdue_amount) || 0,
  }));
  const ils = by.find((r) => r.currency === 'ILS');
  return {
    status: 200,
    body: {
      charges: (rows!.results ?? []).map((r) => ({ ...r, overdue: r.status === 'open' && String(r.due_date) < today })),
      today,
      limit,
      offset,
      count: Number(count!.results?.[0]?.n) || 0,
      totals: {
        // Open charges of every currency are counted; amounts are agorot, ILS only.
        open_count: by.reduce((n, r) => n + r.count, 0),
        overdue_count: by.reduce((n, r) => n + r.overdue_count, 0),
        open_amount_ils: ils?.amount ?? 0,
        overdue_amount_ils: ils?.overdue_amount ?? 0,
        non_ils_open: by.filter((r) => r.currency !== 'ILS').reduce((n, r) => n + r.count, 0),
      },
    },
  };
}

const text = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

/**
 * POST /api/admin/charge
 *   { action: 'create', tenantId, amount (agorot > 0), dueDate, description?, periodStart?, periodEnd?, currency? }
 *   { action: 'paid',   id, paymentId?, note? }
 *   { action: 'cancel', id, reason }            reason required
 *   { action: 'reopen', id, reason }            reason required
 */
export async function saveCharge(env: Env, request: Request, actor: string, body: Record<string, unknown>): Promise<Result> {
  const action = String(body.action || '');
  const now = new Date().toISOString();

  if (action === 'create') {
    const tenantId = text(body.tenantId, 100);
    if (!tenantId) return { status: 400, body: { error: 'tenant_required' } };
    const amount = Number(body.amount);
    if (!Number.isInteger(amount) || amount <= 0 || amount > 100_000_000) return { status: 400, body: { error: 'bad_price' } };
    const dueDate = body.dueDate;
    if (!isDay(dueDate)) return { status: 400, body: { error: 'bad_day' } };
    const ps = body.periodStart ? body.periodStart : null;
    const pe = body.periodEnd ? body.periodEnd : null;
    if ((ps && !isDay(ps)) || (pe && !isDay(pe)) || (ps && pe && ps > pe) || (!ps !== !pe)) {
      return { status: 400, body: { error: 'bad_period' } };
    }
    const currency = text(body.currency, 3).toUpperCase() || 'ILS';
    if (!/^[A-Z]{3}$/.test(currency)) return { status: 400, body: { error: 'bad_value' } };
    const office = await env.CONTROL_DB.prepare('SELECT id, archived_at FROM tenant WHERE id = ?1')
      .bind(tenantId)
      .first<{ id: string; archived_at: string | null }>();
    if (!office) return { status: 404, body: { error: 'office_not_found' } };
    if (office.archived_at) return { status: 400, body: { error: 'office_archived' } };
    if (tenantId === env.USER_ID) return { status: 400, body: { error: 'bad_value' } };
    const id = crypto.randomUUID();
    const description = text(body.description, 300);
    await env.CONTROL_DB.prepare(
      `INSERT INTO charge (id, tenant_id, amount, currency, description, period_start, period_end, due_date, status, created_at, created_by)
       VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'open', ?9, ?10)`,
    )
      .bind(id, tenantId, amount, currency, description, ps, pe, dueDate, now, actor)
      .run();
    await writeAudit(env, request, {
      action: 'charge.created',
      targetType: 'charge',
      targetId: id,
      tenantId,
      prev: null,
      next: { amount, currency, due_date: dueDate, description, period_start: ps, period_end: pe },
      reason: reasonOf(body.reason),
    });
    return { status: 200, body: { ok: true, id } };
  }

  if (action !== 'paid' && action !== 'cancel' && action !== 'reopen') return { status: 400, body: { error: 'bad_value' } };
  const id = text(body.id, 100);
  const row = id ? await env.CONTROL_DB.prepare('SELECT * FROM charge WHERE id = ?1').bind(id).first<ChargeRow>() : null;
  if (!row) return { status: 404, body: { error: 'not_found' } };
  const reason = reasonOf(body.reason);

  if (action === 'paid') {
    if (row.status !== 'open') return { status: 400, body: { error: 'bad_status' } };
    const paymentId = text(body.paymentId, 100) || null;
    if (paymentId) {
      const p = await env.CONTROL_DB.prepare('SELECT tenant_id FROM payment WHERE id = ?1').bind(paymentId).first<{ tenant_id: string }>();
      if (!p || p.tenant_id !== row.tenant_id) return { status: 400, body: { error: 'bad_value' } };
    }
    const note = text(body.note, 300) || null;
    await env.CONTROL_DB.prepare(
      `UPDATE charge SET status = 'paid', payment_id = ?2, closed_at = ?3, closed_by = ?4, close_note = ?5 WHERE id = ?1`,
    )
      .bind(id, paymentId, now, actor, note)
      .run();
    await writeAudit(env, request, {
      action: 'charge.paid',
      targetType: 'charge',
      targetId: id,
      tenantId: row.tenant_id,
      prev: { status: row.status },
      next: { status: 'paid', payment_id: paymentId, note },
      reason,
    });
    return { status: 200, body: { ok: true, id } };
  }

  if (!reason) return { status: 400, body: { error: 'reason_required' } };
  if (action === 'cancel') {
    if (row.status !== 'open') return { status: 400, body: { error: 'bad_status' } };
    await env.CONTROL_DB.prepare(
      `UPDATE charge SET status = 'canceled', closed_at = ?2, closed_by = ?3, close_note = ?4 WHERE id = ?1`,
    )
      .bind(id, now, actor, reason)
      .run();
  } else {
    if (row.status === 'open') return { status: 400, body: { error: 'bad_status' } };
    await env.CONTROL_DB.prepare(
      `UPDATE charge SET status = 'open', payment_id = NULL, closed_at = NULL, closed_by = NULL, close_note = NULL WHERE id = ?1`,
    )
      .bind(id)
      .run();
  }
  await writeAudit(env, request, {
    action: action === 'cancel' ? 'charge.canceled' : 'charge.reopened',
    targetType: 'charge',
    targetId: id,
    tenantId: row.tenant_id,
    prev: { status: row.status, payment_id: row.payment_id },
    next: { status: action === 'cancel' ? 'canceled' : 'open' },
    reason,
  });
  return { status: 200, body: { ok: true, id } };
}
