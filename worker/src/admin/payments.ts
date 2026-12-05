// The payment ledger, as the admin console reads it. Payments are recorded by
// hand (POST /api/admin/billing); there is no payment provider, so every row
// is something the operator typed.

import type { Env } from '../db';
import { paging, type Result } from './audit';
import { addDays, dayStartMs, isDay, israelDay, monthFirstDay, monthLastDay } from './dates';

export type PaymentRow = {
  id: string;
  tenant_id: string;
  amount: number;
  currency: string;
  method: string;
  reference: string | null;
  period_start: string | null;
  period_end: string | null;
  note: string | null;
  created_at: string;
};

/** Payments recorded from an instant on (all of them when `sinceIso` is empty). */
export async function loadPayments(env: Env, sinceIso = ''): Promise<PaymentRow[]> {
  const rs = sinceIso
    ? await env.CONTROL_DB.prepare('SELECT * FROM payment WHERE created_at >= ?1').bind(sinceIso).all<PaymentRow>()
    : await env.CONTROL_DB.prepare('SELECT * FROM payment').all<PaymentRow>();
  return rs.results ?? [];
}

/**
 * GET /api/admin/payments?tenantId&from&to&limit&offset
 *
 * With `tenantId` alone it answers as it always has: that office's latest 50
 * payments. Without `tenantId` it is the ledger of every office for a period
 * (the current Israel month unless `from`/`to` say otherwise). Totals cover
 * everything the filter matches, not only the page.
 */
export async function listPayments(env: Env, url: URL): Promise<Result> {
  const tenantId = (url.searchParams.get('tenantId') || '').trim();
  let from = (url.searchParams.get('from') || '').trim();
  let to = (url.searchParams.get('to') || '').trim();
  if ((from && !isDay(from)) || (to && !isDay(to)) || (from && to && from > to)) {
    return { status: 400, body: { error: 'bad_period' } };
  }
  if (!tenantId && !from && !to) {
    const today = israelDay();
    from = monthFirstDay(today);
    to = monthLastDay(today);
  }
  const where: string[] = [];
  const binds: unknown[] = [];
  const add = (sql: string, v: unknown) => {
    binds.push(v);
    where.push(sql.replace('?', '?' + binds.length));
  };
  if (tenantId) add('p.tenant_id = ?', tenantId);
  // A payment belongs to the Israel day it was recorded on.
  if (from) add('p.created_at >= ?', new Date(dayStartMs(from)).toISOString());
  if (to) add('p.created_at < ?', new Date(dayStartMs(addDays(to, 1))).toISOString());
  const cond = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const { limit, offset } = paging(url, tenantId ? 50 : 100, 500);

  const [rows, totals] = await env.CONTROL_DB.batch<Record<string, unknown>>([
    env.CONTROL_DB.prepare(
      `SELECT p.*, t.name AS office_name
         FROM payment p LEFT JOIN tenant t ON t.id = p.tenant_id
         ${cond}
        ORDER BY p.created_at DESC
        LIMIT ${limit} OFFSET ${offset}`,
    ).bind(...binds),
    env.CONTROL_DB.prepare(
      `SELECT p.currency AS currency, COUNT(*) AS n, SUM(p.amount) AS amount FROM payment p ${cond} GROUP BY p.currency`,
    ).bind(...binds),
  ]);
  const by = (totals!.results ?? []).map((r) => ({
    currency: String(r.currency || 'ILS'),
    count: Number(r.n) || 0,
    amount: Number(r.amount) || 0,
  }));
  return {
    status: 200,
    body: {
      payments: rows!.results ?? [],
      from: from || null,
      to: to || null,
      limit,
      offset,
      totals: {
        count: by.reduce((n, r) => n + r.count, 0),
        // Agorot, ILS payments only: amounts in different currencies are never added together.
        amount_ils: by.filter((r) => r.currency === 'ILS').reduce((n, r) => n + r.amount, 0),
        by_currency: by,
      },
    },
  };
}
