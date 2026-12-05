// The record of what the operator did in the admin console: one row per
// action, in the control database. Rows are only ever added — nothing here, or
// anywhere else, changes or removes one.
//
// What a row never holds: a password, a token, card details, or anything out
// of an office's files. The values before and after an action are the few
// columns the action touched; keys that look like a secret are dropped on the
// way in, whatever the caller passed.

import type { Env } from '../db';
import { dayStartMs, addDays, isDay } from './dates';
import { ensureAdminSchema } from './schema';

export type Result = { status: number; body: unknown };

export type AuditEntry = {
  action: string;
  targetType?: string;
  targetId?: string;
  tenantId?: string | null;
  prev?: unknown;
  next?: unknown;
  reason?: unknown;
  result?: 'ok' | 'error';
};

// Who is behind a request, as the admin gate worked it out (index.ts): the
// admin's e-mail, or 'admin-token' for the operator token.
const actors = new WeakMap<Request, string>();

export function setAuditActor(request: Request, actor: string): void {
  actors.set(request, actor);
}

export function auditActor(request: Request | null): string {
  return (request && actors.get(request)) || 'system';
}

/** The reason an action was given, trimmed; empty when none. */
export function reasonOf(v: unknown): string {
  return typeof v === 'string' ? v.trim().slice(0, 1000) : '';
}

const SECRET_KEY = /pass|token|secret|card|cvv|hash|authorization/i;

function clean(v: unknown, depth = 0): unknown {
  if (v === null || v === undefined) return null;
  if (typeof v === 'string') return v.length > 600 ? v.slice(0, 600) + '…' : v;
  if (typeof v !== 'object') return v;
  if (depth > 3) return null;
  if (Array.isArray(v)) return v.slice(0, 50).map((x) => clean(x, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    if (SECRET_KEY.test(k)) continue;
    out[k] = clean(val, depth + 1);
  }
  return out;
}

function asJson(v: unknown): string | null {
  if (v === undefined || v === null) return null;
  return JSON.stringify(clean(v)).slice(0, 6000);
}

function statement(env: Env, request: Request | null, e: AuditEntry, at: string): D1PreparedStatement {
  return env.CONTROL_DB.prepare(
    `INSERT INTO admin_audit (id, at, actor, action, target_type, target_id, tenant_id, prev, next, reason, result, ip, user_agent)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)`,
  ).bind(
    crypto.randomUUID(),
    at,
    auditActor(request),
    e.action.slice(0, 80),
    (e.targetType || '').slice(0, 40),
    (e.targetId || '').slice(0, 120),
    e.tenantId || null,
    asJson(e.prev),
    asJson(e.next),
    reasonOf(e.reason) || null,
    e.result === 'error' ? 'error' : 'ok',
    (request?.headers.get('CF-Connecting-IP') || '').slice(0, 64),
    (request?.headers.get('User-Agent') || '').slice(0, 300),
  );
}

/**
 * Record admin actions — one row each. Called AFTER the action itself, so it
 * never throws: the change is already made, and an error here would tell the
 * operator that it was not. A row that could not be written is logged.
 */
export async function writeAudit(env: Env, request: Request | null, entries: AuditEntry | AuditEntry[]): Promise<void> {
  const list = Array.isArray(entries) ? entries : [entries];
  if (!list.length) return;
  try {
    await ensureAdminSchema(env);
    const at = new Date().toISOString();
    await env.CONTROL_DB.batch(list.map((e) => statement(env, request, e, at)));
  } catch (err) {
    console.error('[admin-audit] could not record', list.map((e) => e.action).join(', '), err);
  }
}

function parse(v: unknown): unknown {
  if (typeof v !== 'string' || !v) return null;
  try {
    return JSON.parse(v);
  } catch {
    return v;
  }
}

export type AuditRow = {
  id: string;
  at: string;
  actor: string;
  action: string;
  target_type: string;
  target_id: string;
  tenant_id: string | null;
  office_name: string | null;
  prev: unknown;
  next: unknown;
  reason: string | null;
  result: string;
  ip: string;
  user_agent: string;
};

/** Audit rows, newest first. `where` is a list of conditions on alias `a`. */
export async function readAudit(
  env: Env,
  where: string[],
  binds: unknown[],
  limit: number,
  offset: number,
): Promise<{ rows: AuditRow[]; total: number }> {
  const cond = where.length ? 'WHERE ' + where.join(' AND ') : '';
  const [rows, count] = await env.CONTROL_DB.batch<Record<string, unknown>>([
    env.CONTROL_DB.prepare(
      `SELECT a.*, t.name AS office_name
         FROM admin_audit a LEFT JOIN tenant t ON t.id = a.tenant_id
         ${cond}
        ORDER BY a.at DESC, a.id DESC
        LIMIT ${limit} OFFSET ${offset}`,
    ).bind(...binds),
    env.CONTROL_DB.prepare(`SELECT COUNT(*) AS n FROM admin_audit a ${cond}`).bind(...binds),
  ]);
  return {
    rows: (rows!.results ?? []).map((r) => ({
      id: String(r.id),
      at: String(r.at),
      actor: String(r.actor),
      action: String(r.action),
      target_type: String(r.target_type ?? ''),
      target_id: String(r.target_id ?? ''),
      tenant_id: (r.tenant_id as string | null) ?? null,
      office_name: (r.office_name as string | null) ?? null,
      prev: parse(r.prev),
      next: parse(r.next),
      reason: (r.reason as string | null) ?? null,
      result: String(r.result),
      ip: String(r.ip ?? ''),
      user_agent: String(r.user_agent ?? ''),
    })),
    total: Number(count!.results?.[0]?.n) || 0,
  };
}

/** A page size and a start from the query string, within bounds. */
export function paging(url: URL, defaultLimit: number, maxLimit: number): { limit: number; offset: number } {
  const l = Math.floor(Number(url.searchParams.get('limit')));
  const o = Math.floor(Number(url.searchParams.get('offset')));
  return {
    limit: Number.isFinite(l) && l > 0 ? Math.min(l, maxLimit) : defaultLimit,
    offset: Number.isFinite(o) && o > 0 ? o : 0,
  };
}

/** GET /api/admin/audit?tenantId&action&actor&from&to&limit&offset */
export async function listAudit(env: Env, url: URL): Promise<Result> {
  const where: string[] = [];
  const binds: unknown[] = [];
  const add = (sql: string, v: unknown) => {
    binds.push(v);
    where.push(sql.replace('?', '?' + binds.length));
  };
  const tenantId = (url.searchParams.get('tenantId') || '').trim();
  const action = (url.searchParams.get('action') || '').trim();
  const actor = (url.searchParams.get('actor') || '').trim();
  const from = (url.searchParams.get('from') || '').trim();
  const to = (url.searchParams.get('to') || '').trim();
  if ((from && !isDay(from)) || (to && !isDay(to))) return { status: 400, body: { error: 'bad_period' } };
  if (tenantId) add('a.tenant_id = ?', tenantId);
  // "billing." finds every billing action; a full name finds that action alone.
  if (action) add(action.endsWith('.') ? "a.action LIKE ? || '%'" : 'a.action = ?', action);
  if (actor) add('a.actor = ?', actor.toLowerCase());
  if (from) add('a.at >= ?', new Date(dayStartMs(from)).toISOString());
  if (to) add('a.at < ?', new Date(dayStartMs(addDays(to, 1))).toISOString());
  const { limit, offset } = paging(url, 100, 500);
  const { rows, total } = await readAudit(env, where, binds, limit, offset);
  return { status: 200, body: { audit: rows, total, limit, offset } };
}
