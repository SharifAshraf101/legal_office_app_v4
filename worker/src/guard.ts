// Limits on the two doors anyone on the internet can knock on: signing in and
// opening a new office.
//
// Signing in: a program that tries passwords one after another is stopped
// after a few attempts — counted by the caller's network address, and by the
// account it is trying to enter (so a guesser that changes addresses is
// stopped as well).
//
// Opening an office: each new office gets a database of its own, so a program
// that opens offices in a loop would fill the account. A network address may
// open only a few a day; and past a daily number for the whole system a new
// office waits for the operator's approval instead of being opened at once
// (auth.ts asks instantOfficeAllowed).
//
// Counts are kept in the control database, in fixed windows of time. A failure
// of the counting itself never locks anyone out: the request goes through.

import type { Env } from './db';

type Limit = { max: number; minutes: number };

const SIGN_IN_PER_ADDRESS: Limit = { max: 10, minutes: 10 };
const SIGN_IN_PER_ACCOUNT: Limit = { max: 20, minutes: 60 };
const SIGN_UP_PER_ADDRESS: Limit = { max: 3, minutes: 24 * 60 };
// Requests that make the system send a mail (a password-reset link, the
// address-confirmation link again): nobody's mailbox is to be filled by it.
const MAIL_PER_ADDRESS: Limit = { max: 6, minutes: 60 };
const MAIL_PER_ACCOUNT: Limit = { max: 3, minutes: 60 };
// Setting a new password with a link's key: guessing keys is stopped.
const RESET_PER_ADDRESS: Limit = { max: 10, minutes: 60 };
/** New offices opened at once, system-wide, in 24 hours; the rest wait for approval. */
const INSTANT_OFFICES_PER_DAY = 10;

let ready = false;
async function ensure(env: Env): Promise<void> {
  if (ready) return;
  await env.CONTROL_DB.prepare(
    `CREATE TABLE IF NOT EXISTS auth_throttle (
       key TEXT NOT NULL,
       bucket INTEGER NOT NULL,
       n INTEGER NOT NULL,
       until TEXT NOT NULL,
       PRIMARY KEY (key, bucket)
     )`,
  ).run();
  ready = true;
}

/** Counts one more attempt under `key`; minutes to wait when it is over the limit, else 0. */
async function over(env: Env, key: string, limit: Limit): Promise<number> {
  const windowMs = limit.minutes * 60_000;
  const now = Date.now();
  const bucket = Math.floor(now / windowMs);
  const end = (bucket + 1) * windowMs;
  const row = await env.CONTROL_DB.prepare(
    `INSERT INTO auth_throttle (key, bucket, n, until) VALUES (?1, ?2, 1, ?3)
     ON CONFLICT(key, bucket) DO UPDATE SET n = n + 1
     RETURNING n`,
  )
    .bind(key, bucket, new Date(end).toISOString())
    .first<{ n: number }>();
  if (!row || row.n <= limit.max) return 0;
  return Math.max(1, Math.ceil((end - now) / 60_000));
}

/** The network a caller comes from, not its single address: a program can
 *  change the last part of its address on every request (a VPN does, and an
 *  IPv6 line owns a whole range), and would otherwise never be counted twice.
 *  IPv4: the first three parts. IPv6: the first four groups. */
function network(ip: string): string {
  const a = ip.trim().toLowerCase();
  if (!a) return 'unknown';
  if (a.includes(':')) {
    const groups = a.split('::')[0].split(':').filter(Boolean);
    // "::" stands for groups of zeros left out: written in, up to the fourth
    while (groups.length < 4) groups.push('0');
    return groups.slice(0, 4).join(':') + '::/64';
  }
  const parts = a.split('.');
  return parts.length === 4 ? parts.slice(0, 3).join('.') + '.0/24' : a.slice(0, 64);
}

/** The "not a robot" check on opening an office (Cloudflare Turnstile; the
 *  page side is components/RobotCheck.tsx). Off until the secret is set. A
 *  missing or refused token is a robot; if the checking service itself cannot
 *  be reached the request goes on — the daily numbers above still hold. */
async function isRobot(request: Request, env: Env): Promise<boolean> {
  const secret = String(env.TURNSTILE_SECRET_KEY || '').trim();
  if (!secret) return false;
  const token = (request.headers.get('X-Turnstile-Token') || '').trim();
  if (!token || token.length > 2048) return true;
  try {
    const form = new FormData();
    form.append('secret', secret);
    form.append('response', token);
    const ip = request.headers.get('CF-Connecting-IP');
    if (ip) form.append('remoteip', ip);
    const res = await fetch('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body: form });
    if (!res.ok) return false;
    const answer = (await res.json()) as { success?: boolean };
    return answer.success !== true;
  } catch (e) {
    console.warn('[guard] robot check unreachable; request let through', e);
    return false;
  }
}

function refusal(minutes: number): { status: number; body: Record<string, unknown>; retryAfter: number } {
  const wait = minutes >= 120 ? `${Math.ceil(minutes / 60)} שעות` : `${minutes} דקות`;
  return {
    status: 429,
    retryAfter: minutes * 60,
    body: { code: 'TOO_MANY_ATTEMPTS', message: `יותר מדי ניסיונות. אפשר לנסות שוב בעוד ${wait}.` },
  };
}

/** The e-mail address in a request's body ('' when there is none). */
async function emailIn(request: Request): Promise<string> {
  try {
    const body = (await request.clone().json()) as { email?: unknown };
    return String(body?.email || '').trim().toLowerCase().slice(0, 200);
  } catch {
    return ''; // no readable body: Better Auth will refuse it itself
  }
}

/** Called before Better Auth handles a request. A refusal to answer with, or
 *  null when the request may go on. */
export async function authGuard(
  request: Request,
  env: Env,
  path: string,
): Promise<{ status: number; body: Record<string, unknown>; retryAfter: number } | null> {
  if (request.method !== 'POST') return null;
  const signIn = path.startsWith('/api/auth/sign-in');
  const signUp = path.startsWith('/api/auth/sign-up');
  const asksMail =
    path.startsWith('/api/auth/request-password-reset') ||
    path.startsWith('/api/auth/forget-password') ||
    path.startsWith('/api/auth/send-verification-email');
  const setsPassword = path.startsWith('/api/auth/reset-password');
  if (!signIn && !signUp && !asksMail && !setsPassword) return null;
  try {
    await ensure(env);
    const address = network(request.headers.get('CF-Connecting-IP') || '');
    if (setsPassword) {
      const wait = await over(env, 'reset|' + address, RESET_PER_ADDRESS);
      return wait ? refusal(wait) : null;
    }
    if (asksMail) {
      const byAddress = await over(env, 'mail|' + address, MAIL_PER_ADDRESS);
      if (byAddress) return refusal(byAddress);
      const to = await emailIn(request);
      const byAccount = to ? await over(env, 'mailto|' + to, MAIL_PER_ACCOUNT) : 0;
      return byAccount ? refusal(byAccount) : null;
    }
    if (signUp) {
      // old windows are put away here: this door is opened rarely
      await env.CONTROL_DB.prepare('DELETE FROM auth_throttle WHERE until < ?1')
        .bind(new Date(Date.now() - 24 * 3600_000).toISOString())
        .run();
      const wait = await over(env, 'up|' + address, SIGN_UP_PER_ADDRESS);
      if (wait) return refusal(wait);
      return (await isRobot(request, env))
        ? {
            status: 403,
            retryAfter: 0,
            body: { code: 'ROBOT_CHECK_FAILED', message: 'בדיקת האבטחה לא עברה. רעננו את הדף ונסו שוב.' },
          }
        : null;
    }
    const byAddress = await over(env, 'in|' + address, SIGN_IN_PER_ADDRESS);
    if (byAddress) return refusal(byAddress);
    const email = await emailIn(request);
    if (email) {
      const byAccount = await over(env, 'acct|' + email, SIGN_IN_PER_ACCOUNT);
      if (byAccount) return refusal(byAccount);
    }
    return null;
  } catch (e) {
    console.warn('[guard] counting failed; request let through', e);
    return null;
  }
}

/** Whether an office that has just registered may be opened at once. Past the
 *  daily number it stays 'pending' and the operator approves it by hand. */
export async function instantOfficeAllowed(env: Env): Promise<boolean> {
  try {
    const row = await env.CONTROL_DB.prepare('SELECT COUNT(*) AS n FROM tenant WHERE created_at > ?1')
      .bind(new Date(Date.now() - 24 * 3600_000).toISOString())
      .first<{ n: number }>();
    // the office being opened is already counted
    return (row?.n ?? 0) <= INSTANT_OFFICES_PER_DAY;
  } catch {
    return true;
  }
}
