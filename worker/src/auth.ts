// Better Auth on the Worker — the accounts + sessions layer for the
// multi-tenant SaaS (Phase 1). It runs against the CONTROL-plane DB only and
// never touches an office's case data. The existing single-office data path
// (env.DB / env.USER_ID / APP_TOKEN) is untouched and keeps working alongside.
//
// Better Auth >= 1.5 auto-detects a D1 binding, so `database: env.CONTROL_DB`
// is all the adapter needs. On Workers the binding exists only per-request, so
// the instance is built inside the fetch handler via createAuth(env).

import { betterAuth } from 'better-auth';
import { bearer } from 'better-auth/plugins';
import { getMigrations } from 'better-auth/db/migration';
import type { Env } from './db';
import { STANDARD_MONTHLY_PRICE, TRIAL_DAYS, isoPlusDays } from './billing';
import { instantOfficeAllowed } from './guard';
import { canSendMail, sendPasswordResetMail, sendVerificationMail } from './mailer';
import { provisionOfficeDb } from './provision';

/** Build a Better Auth instance bound to THIS request's control-plane DB. */
/** A new office waits for its e-mail address to be confirmed before it is
 *  opened — when that is switched on and the system can send mail. */
const verificationOn = (env: Env) => env.EMAIL_VERIFICATION === 'on' && canSendMail(env);

/** Opens the pending office of a user: a database of its own and the trial.
 *  Called at registration, or — with confirmation on — when the address is
 *  confirmed. An office that is already open, suspended or approved by hand is
 *  left as it is. If opening fails it stays 'pending' and the operator can
 *  approve it from the admin console. */
async function openPendingOffice(env: Env, userId: string): Promise<void> {
  const office = await env.CONTROL_DB.prepare(
    `SELECT t.id, t.name FROM tenant t JOIN membership m ON m.tenant_id = t.id
      WHERE m.user_id = ?1 AND t.status = 'pending' AND t.data_db_name IS NULL
      ORDER BY t.created_at LIMIT 1`,
  )
    .bind(userId)
    .first<{ id: string; name: string }>();
  if (!office) return;
  // Past a daily number of new offices the office waits for approval: a
  // program opening offices in a loop cannot fill the account with databases.
  if (!(await instantOfficeAllowed(env))) {
    console.warn('[signup] daily number of instant offices reached; office left pending', office.id);
    return;
  }
  try {
    const now = new Date().toISOString();
    const dataDbId = await provisionOfficeDb(env, office.name);
    await env.CONTROL_DB.prepare(
      `UPDATE tenant
          SET status = 'active', data_db_name = ?2, approved_at = ?3,
              billing_status = 'trialing', trial_ends_at = ?4,
              price_amount = ?5
        WHERE id = ?1 AND status = 'pending'`,
    )
      .bind(office.id, dataDbId, now, isoPlusDays(TRIAL_DAYS), STANDARD_MONTHLY_PRICE)
      .run();
  } catch (e) {
    console.warn('[signup] opening the office failed; office left pending', e);
  }
}

export function createAuth(env: Env) {
  const trustedOrigins = (env.ALLOWED_ORIGIN || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);

  return betterAuth({
    // D1 binding, auto-detected (Better Auth >= 1.5).
    database: env.CONTROL_DB,
    secret: env.BETTER_AUTH_SECRET,
    // basePath defaults to /api/auth. Set baseURL only when provided so links
    // and cookies use the real Worker URL; otherwise it's inferred per request.
    ...(env.AUTH_BASE_URL ? { baseURL: env.AUTH_BASE_URL } : {}),
    basePath: '/api/auth',
    // Bearer sessions: the SPA and the Worker are on different origins, so
    // cookie sessions would be blocked as third-party. The bearer plugin lets
    // the client send the session token as `Authorization: Bearer <token>`
    // instead — which resolveTenant already reads via getSession().
    plugins: [bearer()],
    // Stay-signed-in by default ("remember me"). The bearer token lives in the
    // browser's localStorage; the matching server session lasts 30 days and is
    // extended on every authenticated request (resolveTenant calls getSession
    // on each data call), so an office that keeps using the app effectively
    // never has to re-enter its password — until it explicitly logs out.
    session: {
      expiresIn: 60 * 60 * 24 * 30, // 30 days
      updateAge: 60 * 60 * 24, // sliding refresh: extend once per day of use
    },
    emailAndPassword: {
      enabled: true,
      minPasswordLength: 8,
      autoSignIn: true,
      // "Forgot my password": a link by mail, good for an hour and for one
      // use; setting the new password signs every device out.
      resetPasswordTokenExpiresIn: 60 * 60,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: async ({ user, token }) => {
        await sendPasswordResetMail(env, user.email, token);
      },
    },
    // The address a new office registered with is confirmed by a link sent to
    // it; the office is opened when the link is used (afterEmailVerification).
    // Signing in is never held back by it — an office that existed before this
    // was added has no confirmed address and must keep working.
    emailVerification: {
      sendOnSignUp: verificationOn(env),
      expiresIn: 60 * 60 * 24,
      sendVerificationEmail: async ({ user, token }) => {
        await sendVerificationMail(env, user.email, token);
      },
      afterEmailVerification: async (user) => {
        await openPendingOffice(env, (user as { id: string }).id);
      },
    },
    trustedOrigins,
    databaseHooks: {
      user: {
        create: {
          // Right after a new account is created, provision a PENDING office
          // for it plus an 'owner' membership. An admin activates the office
          // later (Phase 2 attaches its own data DB). All writes stay on the
          // control DB.
          after: async (user) => {
            const u = user as { id: string; email?: string | null; name?: string | null };
            const now = new Date().toISOString();
            const tenantId = crypto.randomUUID();
            const membershipId = crypto.randomUUID();
            const officeName =
              (u.name && String(u.name).trim()) ||
              String(u.email || '').split('@')[0] ||
              'Office';
            await env.CONTROL_DB.batch([
              env.CONTROL_DB.prepare(
                `INSERT INTO tenant (id, name, status, created_at)
                 VALUES (?1, ?2, 'pending', ?3)`,
              ).bind(tenantId, officeName, now),
              env.CONTROL_DB.prepare(
                `INSERT INTO membership (id, user_id, tenant_id, role, created_at)
                 VALUES (?1, ?2, ?3, 'owner', ?4)`,
              ).bind(membershipId, u.id, tenantId, now),
            ]);
            // With confirmation on, the office is opened when its address is
            // confirmed. Otherwise at once: its own database and the trial.
            if (verificationOn(env)) return;
            await openPendingOffice(env, u.id);
          },
        },
      },
    },
  });
}

/**
 * Create Better Auth's OWN tables (user, session, account, verification) on the
 * control DB. Idempotent. The CLI can't run inside a Worker, so we use the
 * programmatic migrator — the Workers-supported path. Our custom registry
 * tables come from control-schema.sql, applied separately with wrangler.
 */
export async function runAuthMigrations(env: Env): Promise<void> {
  const auth = createAuth(env);
  const { runMigrations } = await getMigrations(auth.options);
  await runMigrations();
}
