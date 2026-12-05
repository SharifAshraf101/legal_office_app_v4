// Every office's own address for documents that arrive by e-mail.
//
// The operator office's mailbox is watched by a make.com scenario
// (mailsync.ts, POST /api/mail/file). That cannot be repeated per office, so
// every other office gets an address of its own on the system's mail domain
// (MAIL_DOMAIN, routed to this Worker by Cloudflare Email Routing) and sets its
// mailbox to forward its mail there. A message that arrives is read here: each
// attached document goes through the same filing as the operator's
// (mailsync.ts, fileMail) — in the office's own database and storage.
//
// The address holds a random part and is known to its office alone; a message
// to an address that is not an office's is refused.
//
// Gmail asks the receiving address to confirm a forwarding request: that
// message is recognised and its code and link are kept, for the office to see
// on its screen.

import PostalMime from 'postal-mime';
import { computeBilling, type TenantBillingRow } from './billing';
import type { Env } from './db';
import { fileMail, type MailOffice } from './mailsync';
import { ensureNetTables, netSyncRetryPending, type FilingDeps } from './netsync';
import { usageCallsToday, withUsageScope } from './usage';
import { tenantDb } from './whatsapp';

const FEATURE = 'mail-inbox';
/** The most attachments of one message that are taken in. */
const MAX_FILES_PER_MESSAGE = 15;
/** The most messages a day Claude reads for one office; past it the office's
 *  rules alone decide (and what they cannot decide waits on the screen). */
const DAILY_READING_CEILING = 300;

type InboxRow = {
  tenant_id: string;
  address_key: string;
  enabled: number;
  confirm_code: string | null;
  confirm_link: string | null;
  confirm_for: string | null;
  confirm_at: string | null;
  last_mail_at: string | null;
};

let ready = false;
async function ensure(env: Env): Promise<void> {
  if (ready) return;
  await env.CONTROL_DB.prepare(
    `CREATE TABLE IF NOT EXISTS mail_inbox (
       tenant_id TEXT PRIMARY KEY,
       address_key TEXT NOT NULL UNIQUE,
       enabled INTEGER NOT NULL DEFAULT 1,
       confirm_code TEXT,
       confirm_link TEXT,
       confirm_for TEXT,
       confirm_at TEXT,
       last_mail_at TEXT,
       created_at TEXT NOT NULL
     )`,
  ).run();
  ready = true;
}

const mailDomain = (env: Env) => String(env.MAIL_DOMAIN || '').trim().toLowerCase();

function newKey(): string {
  // no look-alike characters: the address may be typed by hand
  const alphabet = 'abcdefghjkmnpqrstuvwxyz23456789';
  const bytes = crypto.getRandomValues(new Uint8Array(10));
  let out = '';
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return 'office-' + out;
}

/** The office's row, created the first time it is asked for. */
async function inboxOf(env: Env, tenantId: string): Promise<InboxRow | null> {
  await ensure(env);
  const read = () =>
    env.CONTROL_DB.prepare('SELECT * FROM mail_inbox WHERE tenant_id = ?1').bind(tenantId).first<InboxRow>();
  const row = await read();
  if (row) return row;
  await env.CONTROL_DB.prepare(
    'INSERT OR IGNORE INTO mail_inbox (tenant_id, address_key, enabled, created_at) VALUES (?1, ?2, 1, ?3)',
  )
    .bind(tenantId, newKey(), new Date().toISOString())
    .run();
  return read();
}

/** GET /api/mail-inbox — the office's address, and the files that arrived. */
export async function mailInboxOverview(
  env: Env,
  office: MailOffice,
  deps: FilingDeps,
): Promise<Record<string, unknown>> {
  const domain = mailDomain(env);
  const row = await inboxOf(env, office.tenantId);
  let documents: unknown[] = [];
  try {
    await ensureNetTables(env, office);
    // a document whose case was opened after it arrived is filed now
    await netSyncRetryPending(env, office.db, deps, office.tenantId);
    const rows = await office.db
      .prepare(
        `SELECT id, title, case_number, first_seen_at, reviewed, doc_date, doc_type, summary, case_name,
                (file_key IS NOT NULL) AS has_file, filed_doc_id, filed_case_id, filing_status
           FROM nm_documents
          WHERE source = 'mail' AND COALESCE(filing_status, '') <> 'deleted'
          ORDER BY (filed_doc_id IS NOT NULL) ASC, id DESC
          LIMIT 200`,
      )
      .all();
    documents = rows.results || [];
  } catch (e) {
    console.warn('[mail-inbox] list failed', e);
  }
  return {
    available: !!domain,
    address: domain && row ? `${row.address_key}@${domain}` : '',
    enabled: !!row && row.enabled === 1,
    confirm: row?.confirm_link
      ? { code: row.confirm_code || '', link: row.confirm_link, mailbox: row.confirm_for || '', at: row.confirm_at || '' }
      : null,
    last_mail_at: row?.last_mail_at || null,
    documents,
  };
}

/** POST /api/mail-inbox  { enabled?, confirmed? } */
export async function saveMailInbox(
  env: Env,
  tenantId: string,
  body: Record<string, unknown>,
): Promise<{ status: number; body: Record<string, unknown> }> {
  const row = await inboxOf(env, tenantId);
  if (!row) return { status: 500, body: { error: 'not_available' } };
  if (typeof body.enabled === 'boolean') {
    await env.CONTROL_DB.prepare('UPDATE mail_inbox SET enabled = ?1 WHERE tenant_id = ?2')
      .bind(body.enabled ? 1 : 0, tenantId)
      .run();
  }
  // the office confirmed the forwarding at its mailbox: the request is put away
  if (body.confirmed === true) {
    await env.CONTROL_DB.prepare(
      'UPDATE mail_inbox SET confirm_code = NULL, confirm_link = NULL, confirm_for = NULL, confirm_at = NULL WHERE tenant_id = ?1',
    )
      .bind(tenantId)
      .run();
  }
  return { status: 200, body: { ok: true } };
}

async function blocked(env: Env, tenantId: string): Promise<boolean> {
  if (tenantId === env.USER_ID) return false;
  const row = await env.CONTROL_DB.prepare(
    'SELECT plan, billing_status, trial_ends_at, paid_until, price_amount, price_currency FROM tenant WHERE id = ?1',
  )
    .bind(tenantId)
    .first<TenantBillingRow>();
  return !row || computeBilling(row).blocked;
}

const EXT_OF_TYPE: Record<string, string> = {
  'application/pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
  'application/rtf': 'rtf',
  'application/vnd.ms-excel': 'xls',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx',
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/tiff': 'tif',
  'image/heic': 'heic',
};

function toBuffer(content: unknown): ArrayBuffer | null {
  if (content instanceof ArrayBuffer) return content;
  if (ArrayBuffer.isView(content)) {
    const v = content as ArrayBufferView;
    return (v.buffer as ArrayBuffer).slice(v.byteOffset, v.byteOffset + v.byteLength);
  }
  if (typeof content === 'string') return new TextEncoder().encode(content).buffer as ArrayBuffer;
  return null;
}

const plainText = (html: string) =>
  html
    .replace(/<(style|script)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<br\s*\/?>|<\/(p|div|tr|li|h\d)>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/[ \t]+/g, ' ')
    .trim();

/** Gmail's request to confirm forwarding to this address: its link and code. */
function forwardingRequest(from: string, subject: string, text: string): { code: string; link: string; mailbox: string } | null {
  if (!/@google\.com$/i.test(from)) return null;
  const link = /https:\/\/(?:mail-settings|mail)\.google\.com\/mail\/[^\s"'<>)\]]+/i.exec(text)?.[0] || '';
  if (!link) return null;
  const code = /\b(\d{6,12})\b/.exec(subject)?.[1] || /\b(\d{9})\b/.exec(text)?.[1] || '';
  const mailbox = /[^\s<>"'()]+@[^\s<>"'()]+\.[a-z]{2,}/i.exec(subject)?.[0] || /[^\s<>"'()]+@[^\s<>"'()]+\.[a-z]{2,}/i.exec(text)?.[0] || '';
  return { code, link, mailbox: mailbox.replace(/[.,;:]+$/, '') };
}

/** A message that reached the system's mail domain (the Worker's `email`
 *  entry). Never throws: a failure here would send the message back to its
 *  sender — a court, or the office's own client. */
export async function handleInboundEmail(
  message: ForwardableEmailMessage,
  env: Env,
  depsFor: (tenantId: string) => FilingDeps,
): Promise<void> {
  try {
    const to = String(message.to || '').toLowerCase().trim();
    const [local = '', domain = ''] = to.split('@');
    if (!mailDomain(env) || domain !== mailDomain(env)) {
      message.setReject('Address not found');
      return;
    }
    await ensure(env);
    const row = await env.CONTROL_DB.prepare('SELECT * FROM mail_inbox WHERE address_key = ?1')
      .bind(local.split('+')[0])
      .first<InboxRow>();
    if (!row) {
      message.setReject('Address not found');
      return;
    }
    const tenantId = row.tenant_id;
    const db = await tenantDb(env, tenantId);
    // an office that is closed, switched this off, or whose subscription
    // lapsed: the message is taken and nothing is done with it
    if (!db || row.enabled !== 1 || (await blocked(env, tenantId))) return;

    const mail = await PostalMime.parse(message.raw);
    const from = String(mail.from?.address || message.from || '').toLowerCase();
    const fromName = String(mail.from?.name || '');
    const subject = String(mail.subject || '');
    const text = String(mail.text || '').trim() || plainText(String(mail.html || ''));
    const now = new Date().toISOString();

    const ask = forwardingRequest(from, subject, text);
    if (ask) {
      await env.CONTROL_DB.prepare(
        'UPDATE mail_inbox SET confirm_code = ?1, confirm_link = ?2, confirm_for = ?3, confirm_at = ?4 WHERE tenant_id = ?5',
      )
        .bind(ask.code || null, ask.link, ask.mailbox || null, now, tenantId)
        .run();
      return;
    }

    await env.CONTROL_DB.prepare('UPDATE mail_inbox SET last_mail_at = ?1 WHERE tenant_id = ?2').bind(now, tenantId).run();

    const files = (mail.attachments || []).slice(0, MAX_FILES_PER_MESSAGE);
    if (!files.length) return;
    const messageId = String(mail.messageId || message.headers.get('message-id') || '').replace(/[<>]/g, '');
    const date = String(mail.date || message.headers.get('date') || '');
    const deps = depsFor(tenantId);

    await withUsageScope(
      env,
      FEATURE,
      async () => {
        const reading = (await usageCallsToday(env, tenantId, FEATURE)) < DAILY_READING_CEILING;
        let n = 0;
        for (const a of files) {
          n++;
          const bytes = toBuffer(a.content);
          if (!bytes) continue;
          const ext = EXT_OF_TYPE[String(a.mimeType || '').toLowerCase()] || '';
          const given = String(a.filename || '').trim();
          const fileName = given || (ext ? `attachment-${n}.${ext}` : '');
          if (!fileName) continue;
          try {
            await fileMail(env, { tenantId, db, reading }, deps, {
              from,
              fromName,
              subject,
              text,
              messageId,
              date,
              fileName: /\.[A-Za-z0-9]{2,5}$/.test(fileName) || !ext ? fileName : `${fileName}.${ext}`,
              bytes,
            });
          } catch (e) {
            console.warn('[mail-inbox] one attachment failed', tenantId, e);
          }
        }
      },
      tenantId,
    );
  } catch (e) {
    console.error('[mail-inbox] message failed', e);
  }
}
