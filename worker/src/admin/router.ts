// The admin console's own routes (worker/src/admin/*). index.ts has already
// checked that the caller is the operator and that the admin tables exist; the
// routes that were there before this module (approve, reject, billing, …) stay
// in index.ts and are not answered here.
//
// Every answer is JSON; an error is `{ error: <code> }`. The full description
// of each route — fields, shapes, which figures are measured and which are
// estimates — is docs/super-admin-api.md, and it has to match this code.

import type { Env } from '../db';
import { aiReport } from './ai';
import { listAlerts, setAlertState } from './alerts';
import { auditActor, listAudit, type Result } from './audit';
import { listCharges, saveCharge } from './charges';
import { archiveOffice, listOffices, listUsers, officeDetail, updateOffice } from './offices';
import { overview } from './overview';
import { listPayments } from './payments';
import { listPlans, savePlan } from './plans';
import { listFx, listModelPrices, saveFx, saveModelPrice } from './pricing';
import { profitability } from './profit';
import { readSettings, saveSetting } from './settings';

type Body = Record<string, unknown>;

const GET: Record<string, (env: Env, url: URL) => Promise<Result>> = {
  '/api/admin/overview': overview,
  '/api/admin/offices': listOffices,
  '/api/admin/office': officeDetail,
  '/api/admin/users': listUsers,
  '/api/admin/plans': (env) => listPlans(env),
  '/api/admin/payments': listPayments,
  '/api/admin/charges': listCharges,
  '/api/admin/ai': aiReport,
  '/api/admin/model-prices': (env) => listModelPrices(env),
  '/api/admin/fx': (env) => listFx(env),
  '/api/admin/profitability': profitability,
  '/api/admin/alerts': listAlerts,
  '/api/admin/audit': listAudit,
  '/api/admin/settings': (env) => readSettings(env),
};

const POST: Record<string, (env: Env, request: Request, actor: string, body: Body) => Promise<Result>> = {
  '/api/admin/office-update': (env, request, _actor, body) => updateOffice(env, request, body),
  '/api/admin/archive': (env, request, _actor, body) => archiveOffice(env, request, body, true),
  '/api/admin/unarchive': (env, request, _actor, body) => archiveOffice(env, request, body, false),
  '/api/admin/plan': (env, request, _actor, body) => savePlan(env, request, body),
  '/api/admin/charge': saveCharge,
  '/api/admin/model-price': saveModelPrice,
  '/api/admin/fx': saveFx,
  '/api/admin/alert': setAlertState,
  '/api/admin/settings': saveSetting,
};

/** Answer one of this module's routes, or null when the path is not one. */
export async function adminRoute(request: Request, env: Env, url: URL): Promise<Result | null> {
  const path = url.pathname;
  if (request.method === 'GET') {
    const handler = GET[path];
    return handler ? handler(env, url) : null;
  }
  if (request.method === 'POST') {
    const handler = POST[path];
    if (!handler) return null;
    const body = (await request.json().catch(() => ({}))) as Body;
    return handler(env, request, auditActor(request), body && typeof body === 'object' ? body : {});
  }
  return null;
}
