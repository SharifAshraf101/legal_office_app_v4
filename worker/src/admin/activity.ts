// When each office was last seen working (`tenant.last_activity_at`), for the
// admin console.
//
// Stamped from the ordinary request path, where the office is resolved — at
// most once an hour per office in each isolate, and after the answer has gone
// out (waitUntil), so an ordinary request pays nothing for it. The figure is
// therefore good to about an hour, which is all the console needs.

import type { Env } from '../db';
import { ensureAdminSchema } from './schema';

const HOUR_MS = 60 * 60 * 1000;
const stamped = new Map<string, number>();

export function touchActivity(env: Env, tenantId: string, execCtx?: ExecutionContext): void {
  if (!tenantId) return;
  const now = Date.now();
  const last = stamped.get(tenantId);
  if (last !== undefined && now - last < HOUR_MS) return;
  if (stamped.size > 2000) stamped.clear();
  stamped.set(tenantId, now);
  const write = (async () => {
    try {
      await ensureAdminSchema(env);
      await env.CONTROL_DB.prepare('UPDATE tenant SET last_activity_at = ?2 WHERE id = ?1')
        .bind(tenantId, new Date(now).toISOString())
        .run();
    } catch (e) {
      // Only a figure on the admin console; never worth failing a request for.
      console.warn('[admin] last activity not recorded', tenantId, e);
    }
  })();
  if (execCtx) execCtx.waitUntil(write);
}
