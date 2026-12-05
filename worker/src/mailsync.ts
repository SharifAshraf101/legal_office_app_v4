// Documents that arrive by e-mail.
//
// A make.com scenario watches the office's mailbox and sends every attachment
// here with the message's sender, subject and text. The case is worked out
// HERE, not in make.com, by the office's own rules:
//
//   - from a court (the sender's address): by the court's case number found in
//     the message;
//   - from anyone else (a lawyer): by a case number in the subject, or by a
//     client's name in the subject together with that client's case;
//   - from a client (the sender's address is on a client's card): by the case
//     the client names, or the client's only case.
//
// Every message is also read by Claude (the text and the attached document
// itself): it names the client, the court's case number and the subject
// matter, and points at the office's case. What it says is checked against the
// office's own records before anything is filed, and when it disagrees with
// the rules above nothing is filed.
//
// Nothing is filed on a guess. A file whose case is not certain is kept on the
// "סנכרון נט" screen, where the lawyer picks the case by hand.
//
// The file is stored and filed with the "סנכרון נט" machinery (nm_documents,
// netSyncFileToCase) under source = 'mail', so it shows on the same screen and
// lands in the case exactly like a document saved from the court's site.

import type { Env } from './db';
import { caseNumberKey, netSyncFileToCase, type FilingDeps } from './netsync';
import { callAnthropicWithRetry } from './pdfLimits';

type Result = { status: number; body: Record<string, unknown> };

const MAX_BYTES = 25 * 1024 * 1024;
const ALLOWED = new Set(['pdf', 'doc', 'docx', 'rtf', 'xls', 'xlsx', 'jpg', 'jpeg', 'png', 'tif', 'tiff', 'heic']);
const IMAGES = new Set(['jpg', 'jpeg', 'png', 'tif', 'tiff', 'heic']);
// A picture this small is a logo in the sender's signature, not a document.
const MIN_IMAGE_BYTES = 40 * 1024;
const COURT_DOMAINS = ['court.gov.il', 'justice.gov.il'];
const MIME: Record<string, string> = {
  pdf: 'application/pdf',
  doc: 'application/msword',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  rtf: 'application/rtf',
  xls: 'application/vnd.ms-excel',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  tif: 'image/tiff',
  tiff: 'image/tiff',
  heic: 'image/heic',
};

function sameToken(a: string, b: string): boolean {
  if (!a || a.length !== b.length) return false;
  let r = 0;
  for (let i = 0; i < a.length; i++) r |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return r === 0;
}

/** One spelling for comparing names and case titles: no marks or punctuation,
 *  Arabic letter variants folded, single spaces. */
function norm(s: unknown): string {
  return String(s ?? '')
    .toLowerCase()
    .replace(/[֑-ׇً-ْـ]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}

/** `needle` appears in `hay` as whole words (both already normalised). */
const hasWords = (hay: string, needle: string) => !!needle && (' ' + hay + ' ').includes(' ' + needle + ' ');

const CASE_NO =
  /\d{1,6}\s*[-–]\s*\d{2}\s*[-–]\s*\d{2}(?!\d)|\d{1,6}\s*[\/\\]\s*(?:19|20)\d{2}(?!\d)|(?:19|20)\d{2}\s*[\/\\]\s*\d{1,6}(?!\d)/g;

type CaseRow = {
  source_id: string;
  client_source_id: string | null;
  case_number: string | null;
  title: string | null;
  title_ar: string | null;
};
type ClientRow = { source_id: string; full_name: string | null; full_name_ar: string | null; email: string | null };

export type MailMatch = {
  sender: 'court' | 'client' | 'other';
  caseId: string; // CS-NNNN when the case is certain
  /** A court number read from the message (kept on the row, so a document
   *  whose case is opened later is filed then). */
  caseNumber: string;
  clientName: string;
  /** Why nothing is filed, when nothing is. */
  why: '' | 'no_case' | 'ambiguous' | 'no_case_number';
};

/** The office's rules, on plain data — no storage, so it can be reasoned about. */
export function matchMail(
  mail: { from: string; subject: string; text: string; fileName: string },
  cases: CaseRow[],
  clients: ClientRow[],
): MailMatch {
  const from = mail.from.toLowerCase().trim();
  const domain = from.split('@')[1] || '';
  const up = (s: unknown) => String(s ?? '').toUpperCase();
  const nameOf = (c?: ClientRow) => (c ? (c.full_name || c.full_name_ar || '').trim() : '');
  const clientOf = (id: unknown) => clients.find((c) => up(c.source_id) === up(id));

  const senders = from
    ? clients.filter((c) =>
        String(c.email || '')
          .toLowerCase()
          .split(/[\s,;]+/)
          .includes(from),
      )
    : [];
  const sender: MailMatch['sender'] = COURT_DOMAINS.some((d) => domain === d || domain.endsWith('.' + d))
    ? 'court'
    : senders.length
      ? 'client'
      : 'other';

  const out: MailMatch = { sender, caseId: '', caseNumber: '', clientName: '', why: 'no_case_number' };
  const settle = (c: CaseRow): MailMatch => ({
    ...out,
    caseId: up(c.source_id),
    caseNumber: c.case_number || out.caseNumber,
    clientName: nameOf(clientOf(c.client_source_id)),
    why: '',
  });

  // 1. A court case number: the subject and the file's name first, the text after.
  const byKey = new Map<string, CaseRow[]>();
  for (const c of cases) {
    const k = caseNumberKey(c.case_number);
    if (k) byKey.set(k, [...(byKey.get(k) || []), c]);
  }
  for (const part of [mail.subject + '\n' + mail.fileName, mail.text]) {
    const found = part.match(CASE_NO) || [];
    const hits = new Map<string, CaseRow>();
    let twins = false;
    for (const n of found) {
      const same = byKey.get(caseNumberKey(n)) || [];
      if (same.length > 1) twins = true;
      for (const c of same) hits.set(up(c.source_id), c);
    }
    if (hits.size === 1 && !twins) return settle([...hits.values()][0]);
    if (hits.size > 1) return { ...out, why: 'ambiguous' };
    if (found.length && !out.caseNumber) out.caseNumber = (found[0] || '').replace(/\s+/g, '');
  }
  // A number that belongs to no case of the office: the case may not have been
  // opened yet. A court's document is identified by its number alone.
  if (out.caseNumber) out.why = 'no_case';
  if (sender === 'court') return out;

  // 2. Whose case: the client who wrote, or the client named in the subject.
  const subject = norm(mail.subject + ' ' + mail.fileName);
  let who: ClientRow | undefined;
  if (sender === 'client') {
    if (senders.length > 1) return { ...out, why: 'ambiguous' };
    who = senders[0];
  } else {
    const named = clients.filter((c) =>
      [c.full_name, c.full_name_ar].some((n) => norm(n).length >= 5 && hasWords(subject, norm(n))),
    );
    // A name inside a longer name ("מוחמד עלי" in "מוחמד עלי חסן") is not a second client.
    const longest = named.filter(
      (c) => !named.some((o) => o !== c && norm(nameOf(o)).length > norm(nameOf(c)).length && hasWords(norm(nameOf(o)), norm(nameOf(c)))),
    );
    if (longest.length > 1) return { ...out, why: 'ambiguous' };
    who = longest[0];
  }
  if (!who) return out;
  out.clientName = nameOf(who);

  // 3. Which of that client's cases: the one whose subject matter is written
  //    (a client may say it in the text; a lawyer says it in the subject), or
  //    the client's only case.
  const own = cases.filter((c) => up(c.client_source_id) === up(who!.source_id));
  if (!own.length) return out;
  const where = sender === 'client' ? norm(mail.subject + ' ' + mail.fileName + ' ' + mail.text) : subject;
  const titled = own.filter((c) => [c.title, c.title_ar].some((t) => norm(t).length >= 3 && hasWords(where, norm(t))));
  const best = titled.filter(
    (c) => !titled.some((o) => o !== c && norm(o.title).length > norm(c.title).length && hasWords(norm(o.title), norm(c.title))),
  );
  if (best.length === 1) return settle(best[0]);
  if (best.length > 1) return { ...out, why: 'ambiguous' };
  if (own.length === 1) return settle(own[0]);
  return { ...out, why: 'ambiguous' };
}

// ---------------------------------------------------------------------------
// Claude reads the message.
// ---------------------------------------------------------------------------

const READ_MODEL = 'claude-sonnet-4-6';
// The attachment is shown to Claude when it is small enough to send whole.
const MAX_AI_PDF_BYTES = 9 * 1024 * 1024;
const MAX_AI_IMAGE_BYTES = 4 * 1024 * 1024;

export type MailReading = {
  clientName: string;
  caseNumber: string;
  caseSubject: string;
  docTitle: string;
  caseId: string;
  certain: boolean;
};

function toBase64(bytes: ArrayBuffer): string {
  const u = new Uint8Array(bytes);
  let out = '';
  for (let i = 0; i < u.length; i += 0x8000) out += String.fromCharCode(...u.subarray(i, i + 0x8000));
  return btoa(out);
}

const READ_TOOL = {
  name: 'record_mail',
  description: 'Record who and which case an e-mail with an attached document is about.',
  input_schema: {
    type: 'object',
    properties: {
      client_name: {
        type: 'string',
        description: "The office's client the message is about, as written in the message or the document. Empty when not stated.",
      },
      case_number: {
        type: 'string',
        description: "The court's case number exactly as written (e.g. 76695-10-26 or 3392/2026). Empty when none appears.",
      },
      case_subject: { type: 'string', description: 'The subject matter of the case (e.g. מזונות, גירושין, משמורת). Empty when not stated.' },
      document_title: { type: 'string', description: 'A short Hebrew name for the attached document (e.g. החלטה, כתב הגנה, תלושי שכר). At most six words.' },
      case_id: {
        type: 'string',
        description: "The id (CS-…) of the ONE case in the office's list this document belongs to. Empty unless exactly one case fits.",
      },
      certain: { type: 'boolean', description: 'true only when the message or the document itself identifies that case beyond doubt.' },
    },
    required: ['client_name', 'case_number', 'case_subject', 'document_title', 'case_id', 'certain'],
  },
};

/** What Claude makes of the message; null when it could not be asked. */
async function readMail(
  env: Env,
  mail: { from: string; fromName: string; subject: string; text: string; fileName: string },
  file: { bytes: ArrayBuffer; ext: string },
  cases: CaseRow[],
  clients: ClientRow[],
): Promise<MailReading | null> {
  if (!env.ANTHROPIC_API_KEY) return null;
  const up = (v: unknown) => String(v ?? '').toUpperCase();
  const list = cases
    .map((c) => {
      const cl = clients.find((x) => up(x.source_id) === up(c.client_source_id));
      return [up(c.source_id), cl?.full_name || '', cl?.full_name_ar || '', c.case_number || '', c.title || '', c.title_ar || '']
        .map((v) => String(v).replace(/[|\r\n]+/g, ' ').trim())
        .join(' | ');
    })
    .join('\n');
  const prompt =
    'An e-mail with an attached document reached a law office. Work out which client and which case it is about.\n' +
    'Read the sender, the subject, the text and the attached document itself (when shown). ' +
    'Names may be written in Hebrew or in Arabic. Never guess: leave a field empty when the message does not say.\n' +
    'Choose case_id only from the list, and only when exactly one case fits; set certain=true only when the case number ' +
    'matches, or the client and the subject matter are both stated and fit one case alone.\n\n' +
    `Sender: ${mail.fromName} <${mail.from}>\nSubject: ${mail.subject}\nAttachment: ${mail.fileName}\n\nText:\n${mail.text || '(empty)'}\n\n` +
    "The office's cases (id | client | client in Arabic | court case number | subject | subject in Arabic):\n" +
    list;

  const attachment: Record<string, unknown>[] =
    file.ext === 'pdf' && file.bytes.byteLength <= MAX_AI_PDF_BYTES
      ? [{ type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: toBase64(file.bytes) } }]
      : ['jpg', 'jpeg', 'png'].includes(file.ext) && file.bytes.byteLength <= MAX_AI_IMAGE_BYTES
        ? [
            {
              type: 'image',
              source: { type: 'base64', media_type: file.ext === 'png' ? 'image/png' : 'image/jpeg', data: toBase64(file.bytes) },
            },
          ]
        : [];

  const ask = async (content: Record<string, unknown>[]) => {
    const call = await callAnthropicWithRetry(
      env.ANTHROPIC_API_KEY || '',
      JSON.stringify({
        model: READ_MODEL,
        max_tokens: 600,
        tools: [READ_TOOL],
        tool_choice: { type: 'tool', name: READ_TOOL.name },
        messages: [{ role: 'user', content }],
      }),
      { maxAttempts: 2, timeoutMs: 60_000 },
    );
    if (!call.response?.ok) return null;
    const data = (await call.response.json()) as { content?: Array<{ type: string; input?: Record<string, unknown> }> };
    return (data.content || []).find((c) => c.type === 'tool_use')?.input || null;
  };

  try {
    // A document Claude cannot take (too many pages, a damaged file) must not
    // cost the reading of the message itself.
    const input =
      (await ask([...attachment, { type: 'text', text: prompt }])) ||
      (attachment.length ? await ask([{ type: 'text', text: prompt }]) : null);
    if (!input) return null;
    const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
    return {
      clientName: str(input.client_name).slice(0, 120),
      caseNumber: str(input.case_number).slice(0, 40),
      caseSubject: str(input.case_subject).slice(0, 120),
      docTitle: str(input.document_title).slice(0, 80),
      caseId: str(input.case_id).toUpperCase(),
      certain: input.certain === true,
    };
  } catch (e) {
    console.warn('[mail] reading failed', e);
    return null;
  }
}

/** The case Claude's reading leads to — only when the office's own records
 *  bear it out: the court number it read belongs to one case, or the case it
 *  chose is a case of the client it named. */
export function caseFromReading(r: MailReading, cases: CaseRow[], clients: ClientRow[]): string {
  const up = (v: unknown) => String(v ?? '').toUpperCase();
  const key = caseNumberKey(r.caseNumber);
  if (key) {
    const same = cases.filter((c) => caseNumberKey(c.case_number) === key);
    if (same.length === 1) return up(same[0]!.source_id);
    if (same.length > 1) return '';
  }
  if (!r.certain || !r.caseId) return '';
  const chosen = cases.find((c) => up(c.source_id) === r.caseId);
  if (!chosen) return '';
  // a number that is another case's number contradicts the choice
  if (key && caseNumberKey(chosen.case_number) && caseNumberKey(chosen.case_number) !== key) return '';
  const cl = clients.find((c) => up(c.source_id) === up(chosen.client_source_id));
  const said = new Set(norm(r.clientName).split(' ').filter((w) => w.length >= 2));
  const shares = (name: unknown) => norm(name).split(' ').filter((w) => said.has(w)).length >= 2;
  return cl && (shares(cl.full_name) || shares(cl.full_name_ar)) ? up(chosen.source_id) : '';
}

/** The office a message belongs to: its id (the `user_id` of its rows) and
 *  its own database. */
export type MailOffice = { tenantId: string; db: D1Database; /** false: the rules alone, Claude is not asked */ reading?: boolean };

export type IncomingFile = {
  from: string;
  fromName: string;
  subject: string;
  text: string;
  messageId: string;
  date: string;
  fileName: string;
  bytes: ArrayBuffer;
};

const ensured = new Set<string>();
/** The table the received files are kept in. The operator office has it from
 *  the "סנכרון נט" setup; every other office gets it the first time it is needed. */
export async function ensureMailTable(env: Env, office: MailOffice): Promise<void> {
  if (office.tenantId === env.USER_ID || ensured.has(office.tenantId)) return;
  await office.db
    .prepare(
      `CREATE TABLE IF NOT EXISTS nm_documents (
         id INTEGER PRIMARY KEY AUTOINCREMENT,
         href TEXT UNIQUE NOT NULL,
         title TEXT,
         case_number TEXT,
         source TEXT NOT NULL DEFAULT 'net-hamishpat',
         first_seen_at TEXT NOT NULL,
         reviewed INTEGER DEFAULT 0,
         doc_date TEXT, doc_type TEXT, summary TEXT, case_name TEXT,
         file_key TEXT, file_size INTEGER, file_at TEXT,
         filed_doc_id TEXT, filed_case_id TEXT, filed_at TEXT, filing_status TEXT
       )`,
    )
    .run();
  ensured.add(office.tenantId);
}

/** POST /api/mail/file   (bridge token; multipart: file, from, fromName,
 *  subject, text, messageId, date, fileName) — the operator office's make.com
 *  scenario. Every other office's mail arrives at its own address
 *  (worker/src/mailinbox.ts) and goes through fileMail below as well. */
export async function mailStoreFile(request: Request, env: Env, deps: FilingDeps): Promise<Result> {
  const expected = env.MAIL_BRIDGE_TOKEN || env.NM_BRIDGE_TOKEN || '';
  const token = (request.headers.get('Authorization') || '').replace(/^Bearer\s+/i, '');
  if (!expected || !sameToken(token, expected)) return { status: 401, body: { error: 'unauthorized' } };

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return { status: 400, body: { error: 'multipart body required' } };
  }
  const field = (k: string) => {
    const v = form.get(k);
    return typeof v === 'string' ? v.trim() : '';
  };
  const file = form.get('file');
  if (!file || typeof file === 'string') return { status: 400, body: { error: 'file required' } };
  const blob = file as unknown as { name?: string; size: number; arrayBuffer: () => Promise<ArrayBuffer> };

  if (blob.size > MAX_BYTES) return { status: 413, body: { error: 'file too large' } };
  return fileMail(env, { tenantId: env.USER_ID, db: env.DB }, deps, {
    from: field('from'),
    fromName: field('fromName'),
    subject: field('subject'),
    text: field('text'),
    messageId: field('messageId'),
    date: field('date'),
    fileName: field('fileName') || blob.name || 'attachment',
    bytes: await blob.arrayBuffer(),
  });
}

/** One attachment of one message: stored, its case worked out, and filed when
 *  the case is certain. */
export async function fileMail(env: Env, office: MailOffice, deps: FilingDeps, mail: IncomingFile): Promise<Result> {
  const field = (k: 'from' | 'fromName' | 'subject' | 'text' | 'messageId' | 'date') => String(mail[k] || '').trim();
  const fileName = String(mail.fileName || 'attachment').split(/[\\/]/).pop() || 'attachment';
  const bytes = mail.bytes;
  const ext = (/\.([A-Za-z0-9]{2,5})$/.exec(fileName)?.[1] || '').toLowerCase();
  // Not a document (a calendar invitation, a signature's logo…): nothing to
  // file, and not a failure for the scenario either.
  if (!ALLOWED.has(ext)) return { status: 200, body: { ok: true, status: 'skipped', reason: 'type' } };
  if (bytes.byteLength > MAX_BYTES) return { status: 413, body: { error: 'file too large' } };
  if (IMAGES.has(ext) && bytes.byteLength < MIN_IMAGE_BYTES) {
    return { status: 200, body: { ok: true, status: 'skipped', reason: 'small_image' } };
  }
  if (!bytes.byteLength) return { status: 200, body: { ok: true, status: 'skipped', reason: 'empty' } };

  const db = office.db;
  await ensureMailTable(env, office);
  const from = (/[^\s<>"']+@[^\s<>"']+/.exec(field('from')) || [''])[0].toLowerCase();
  const fromName = field('fromName').slice(0, 120);
  const subject = field('subject').slice(0, 300);
  const text = field('text').slice(0, 6000);
  const sent = new Date(field('date') || Date.now());
  const at = Number.isNaN(sent.getTime()) ? new Date() : sent;
  const day = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(at);
  const msgId = (field('messageId') || `${from}-${at.toISOString()}`).replace(/[^A-Za-z0-9._@-]/g, '_').slice(0, 120);
  const href = `mail:${msgId}:${fileName}`.slice(0, 400);

  // The same attachment sent again (the scenario re-run): answer what was done.
  const seen = await db
    .prepare('SELECT id, file_key, filed_doc_id, filed_case_id, filing_status FROM nm_documents WHERE href = ?1')
    .bind(href)
    .first<{ id: number; file_key: string | null; filed_doc_id: string | null; filed_case_id: string | null; filing_status: string | null }>();
  if (seen && seen.file_key) {
    return {
      status: 200,
      body: {
        ok: true,
        repeated: true,
        id: seen.id,
        status: seen.filed_doc_id ? 'filed' : seen.filing_status || 'pending',
        docId: seen.filed_doc_id,
        caseId: seen.filed_case_id,
      },
    };
  }

  const user = office.tenantId;
  const [cs, cl] = await db.batch([
    db.prepare('SELECT source_id, client_source_id, case_number, title, title_ar FROM cases WHERE user_id = ?1').bind(user),
    db.prepare('SELECT source_id, full_name, full_name_ar, email FROM clients WHERE user_id = ?1').bind(user),
  ]);
  const cases = (cs.results || []) as CaseRow[];
  const clients = (cl.results || []) as ClientRow[];
  const match = matchMail({ from, subject, text, fileName }, cases, clients);

  // Claude's reading of the same message (and of the document itself).
  const reading =
    office.reading === false
      ? null
      : await readMail(env, { from, fromName, subject, text, fileName }, { bytes, ext }, cases, clients);
  const read = reading ? caseFromReading(reading, cases, clients) : '';
  if (read && match.caseId && read !== match.caseId) {
    // The rules and the reading point at different cases: the lawyer decides.
    match.caseId = '';
    match.why = 'ambiguous';
  } else if (read && !match.caseId) {
    const c = cases.find((x) => String(x.source_id).toUpperCase() === read);
    const owner = clients.find((x) => String(x.source_id).toUpperCase() === String(c?.client_source_id || '').toUpperCase());
    match.caseId = read;
    match.why = '';
    match.caseNumber = c?.case_number || match.caseNumber;
    match.clientName = (owner?.full_name || owner?.full_name_ar || '').trim() || match.clientName;
  }
  if (reading) {
    // What was read is kept on the row either way: it is what the lawyer sees
    // when the case has to be picked by hand.
    if (!match.caseNumber && reading.caseNumber) {
      match.caseNumber = reading.caseNumber;
      if (!match.caseId && match.why === 'no_case_number') match.why = 'no_case';
    }
    if (!match.clientName) match.clientName = reading.clientName;
  }

  const safeName = fileName.replace(/[^A-Za-z0-9._-]/g, '_').slice(-80);
  const key = `${user}/netmishpat/mail/${msgId}_${/\.[A-Za-z0-9]+$/.test(safeName) ? safeName : safeName + '.' + ext}`;
  await env.DOCS.put(key, bytes, { httpMetadata: { contentType: MIME[ext] || 'application/octet-stream' } });

  const now = new Date().toISOString();
  const title = fileName.replace(/\.[A-Za-z0-9]+$/, '').replace(/[_]+/g, ' ').trim().slice(0, 100) || 'מסמך';
  const summary = [`מאת: ${fromName && fromName !== from ? `${fromName} (${from})` : from || fromName}`, subject ? `נושא: ${subject}` : '']
    .filter(Boolean)
    .join(' · ');
  await db
    .prepare(
      `INSERT OR IGNORE INTO nm_documents (href, title, case_number, source, first_seen_at)
       VALUES (?1, ?2, ?3, 'mail', ?4)`,
    )
    .bind(href, title, match.caseNumber || null, now)
    .run();
  await db
    .prepare(
      `UPDATE nm_documents
          SET file_key = ?1, file_size = ?2, file_at = ?3, doc_date = ?4, summary = ?5,
              case_name = ?6, case_number = COALESCE(?7, case_number), filing_status = ?8, doc_type = ?10
        WHERE href = ?9`,
    )
    .bind(
      key,
      bytes.byteLength,
      now,
      day,
      summary,
      match.clientName || null,
      match.caseNumber || null,
      match.why || null,
      href,
      reading?.docTitle || null,
    )
    .run();
  const row = await db.prepare('SELECT id FROM nm_documents WHERE href = ?1').bind(href).first<{ id: number }>();
  if (!row) return { status: 500, body: { error: 'not stored' } };

  if (!match.caseId) {
    return { status: 200, body: { ok: true, id: row.id, status: match.why, sender: match.sender } };
  }
  const filing = await netSyncFileToCase(env, db, row.id, deps, false, match.caseId, user);
  return { status: 200, body: { ok: true, id: row.id, sender: match.sender, ...filing } };
}
