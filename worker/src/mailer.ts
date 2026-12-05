// The system's own outgoing mail: the two messages an account needs — a link
// to set a new password, and a link that confirms the address a new office
// registered with.
//
// Sent through Cloudflare Email Sending (the EMAIL binding, wrangler.v4.toml)
// from an address on the system's mail domain. Nothing else is sent from here:
// no notices, no marketing.
//
// The links lead to the app's /account/ page, which hands the key in them to
// the Worker — the address in the mail is the system's own, not the Worker's.

import type { Env } from './db';
import { portalBase } from './portal';

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

function sender(env: Env): { email: string; name: string } | null {
  const domain = String(env.MAIL_DOMAIN || '').trim().toLowerCase();
  return domain ? { email: `no-reply@${domain}`, name: 'מערכת ניהול המשרד' } : null;
}

/** Whether the system can send mail at all. */
export function canSendMail(env: Env): boolean {
  return !!env.EMAIL && !!sender(env);
}

type Part = { he: string; ar: string };

/** One message in the system's two languages: a line of text and one button. */
async function sendLinkMail(
  env: Env,
  to: string,
  subject: string,
  body: Part,
  button: Part,
  link: string,
  note: Part,
): Promise<boolean> {
  const from = sender(env);
  if (!env.EMAIL || !from) {
    console.warn('[mail] not sent: sending is not set up');
    return false;
  }
  const block = (lang: 'he' | 'ar') => `
    <div dir="rtl" lang="${lang}" style="margin:0 0 28px">
      <p style="margin:0 0 16px;font-size:16px;line-height:1.7;color:#16223b">${esc(body[lang])}</p>
      <p style="margin:0 0 16px">
        <a href="${esc(link)}" style="display:inline-block;background:#12305a;color:#ffffff;text-decoration:none;font-weight:bold;font-size:15px;padding:12px 26px;border-radius:999px">${esc(button[lang])}</a>
      </p>
      <p style="margin:0;font-size:13px;line-height:1.6;color:#5b6475">${esc(note[lang])}</p>
    </div>`;
  const html = `<!doctype html><html><body style="margin:0;padding:24px;background:#f5f1e8;font-family:Arial,Helvetica,sans-serif">
  <div style="max-width:520px;margin:0 auto;background:#ffffff;border-radius:16px;padding:28px">
    ${block('he')}
    <hr style="border:none;border-top:1px solid #e5e7eb;margin:0 0 28px">
    ${block('ar')}
    <p dir="ltr" style="margin:0;font-size:12px;line-height:1.6;color:#8a93a3;word-break:break-all">${esc(link)}</p>
  </div></body></html>`;
  const text = [body.he, link, note.he, '', '----', '', body.ar, link, note.ar].join('\n');
  try {
    await env.EMAIL.send({ to, from, subject, html, text });
    return true;
  } catch (e) {
    const err = e as { code?: string; message?: string };
    console.error('[mail] send failed', err?.code || '', err?.message || e);
    return false;
  }
}

const accountLink = (env: Env, key: 'reset' | 'verify', token: string) =>
  `${portalBase(env)}/account/?${key}=${encodeURIComponent(token)}`;

/** The link to set a new password (valid for an hour). */
export function sendPasswordResetMail(env: Env, to: string, token: string): Promise<boolean> {
  return sendLinkMail(
    env,
    to,
    'איפוס סיסמה · إعادة تعيين كلمة المرور',
    {
      he: 'התקבלה בקשה לקבוע סיסמה חדשה לחשבון המשרד שלך במערכת ניהול המשרד.',
      ar: 'وصل طلب لتعيين كلمة مرور جديدة لحساب مكتبك في نظام إدارة المكتب.',
    },
    { he: 'קביעת סיסמה חדשה', ar: 'تعيين كلمة مرور جديدة' },
    accountLink(env, 'reset', token),
    {
      he: 'הקישור תקף לשעה אחת. אם לא ביקשת זאת, אפשר להתעלם מההודעה — הסיסמה לא תשתנה.',
      ar: 'الرابط صالح لساعة واحدة. إن لم تطلب ذلك يمكنك تجاهل الرسالة — كلمة المرور لن تتغير.',
    },
  );
}

/** The link that confirms the address a new office registered with. */
export function sendVerificationMail(env: Env, to: string, token: string): Promise<boolean> {
  return sendLinkMail(
    env,
    to,
    'אימות כתובת הדוא"ל · تأكيد البريد الإلكتروني',
    {
      he: 'תודה שנרשמת למערכת ניהול המשרד. כדי להפעיל את המשרד יש לאמת את כתובת הדוא"ל.',
      ar: 'شكرًا لتسجيلك في نظام إدارة المكتب. لتفعيل المكتب يجب تأكيد عنوان البريد الإلكتروني.',
    },
    { he: 'אימות הכתובת והפעלת המשרד', ar: 'تأكيد العنوان وتفعيل المكتب' },
    accountLink(env, 'verify', token),
    {
      he: 'אם לא נרשמת למערכת, אפשר להתעלם מההודעה.',
      ar: 'إن لم تسجّل في النظام يمكنك تجاهل الرسالة.',
    },
  );
}
