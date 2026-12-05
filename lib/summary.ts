// Document-summary fetcher (client side).
//
// Calls the Cloudflare Worker's /api/file-summary endpoint, which reads the D1
// `file_summary` table — the SINGLE source of truth for document summaries
// (they are NOT duplicated onto the documents row). Used by the case-brain
// "פענוח המסמך" card and the case-documents screen.
//
// D1 keys summaries by the SAVED (renamed) file name for app uploads
// (CLT-101_CS-1001_..._DOC-004.pdf) but by the ORIGINAL name for older
// rows, so we pass both. `caseId` is an optional fallback (returns the
// newest summary for the case) — omit it for per-document lookups that
// must resolve to a specific file only.

import type { Lang } from '@/types';
import { dropboxPathForRelative, getDropboxTemporaryLink } from './dropbox';
import { getOfficeToken } from './officeToken';

// Same Worker config the rest of the app uses (see lib/cloudflare.ts).
const WORKER_URL = (process.env.NEXT_PUBLIC_WORKER_URL || '').replace(/\/$/, '');

// Authorization value: the logged-in office's SESSION token, read per-call so
// the current session is always used (no shared app-token in the browser).
function bearer(): string {
  return 'Bearer ' + getOfficeToken();
}

// Persisted "already attempted on-demand generation" set, so a slow/costly
// Claude generation (summary or draft) for a given document is tried at most
// ONCE per browser — not re-fired every time the case-brain modal re-opens.
// Mirrors loadDecisionImportKeys/rememberDecisionImportKey in lib/tasks.ts.
// Keys are `summary:<DOC-id>` / `draft:<DOC-id>`.
const GEN_ATTEMPTS_LS = 'law_gen_attempts_v1';

/** Load the persisted set of documents already attempted for generation. */
export function loadGenAttempts(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = localStorage.getItem(GEN_ATTEMPTS_LS);
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

/** Mark a generation key as attempted (in memory + persisted). */
export function rememberGenAttempt(set: Set<string>, key: string): void {
  set.add(key);
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(GEN_ATTEMPTS_LS, JSON.stringify([...set]));
  } catch {
    /* ignore quota / serialization errors */
  }
}

/** Forget every generation attempt recorded for a document. Called when the
 *  document is deleted: document numbers are reused (nextDocumentNumber takes
 *  the max + 1), so a stale `summary:DOC-226` would otherwise stop the NEXT
 *  DOC-226 from ever getting a summary or draft in this browser. */
export function forgetGenAttempts(docId: string): void {
  if (typeof window === 'undefined' || !docId) return;
  const suffix = ':' + String(docId).toUpperCase();
  const set = loadGenAttempts();
  const next = [...set].filter((k) => !k.toUpperCase().endsWith(suffix));
  if (next.length === set.size) return;
  try {
    localStorage.setItem(GEN_ATTEMPTS_LS, JSON.stringify(next));
  } catch {
    /* ignore quota / serialization errors */
  }
}

export interface SummaryOpts {
  renamed?: string;
  original?: string;
  caseId?: string;
}

/** A document summary in three forms: `orig` is the summary in the document's
 *  OWN language (any language); `he`/`ar` are the Hebrew/Arabic translations
 *  used by the bilingual screens. `language` is the document's language code. */
export interface DocSummaryData {
  he: string;
  ar: string;
  orig: string;
  language: string;
}

/** Raw summary for a document, or null when nothing matches. */
export async function fetchDocumentSummaryBoth(
  opts: SummaryOpts,
): Promise<DocSummaryData | null> {
  const { renamed, original, caseId } = opts;
  if (!renamed && !original && !caseId) return null;
  const params = new URLSearchParams();
  if (renamed) params.set('file', renamed);
  if (original) params.set('orig', original);
  if (caseId) params.set('caseId', caseId);
  try {
    const res = await fetch(
      WORKER_URL + '/api/file-summary?' + params.toString(),
      {
        method: 'GET',
        headers: { Authorization: bearer() },
      },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      he?: string;
      ar?: string;
      orig?: string;
      language?: string;
    };
    const he = (data.he || '').trim();
    const ar = (data.ar || '').trim();
    const orig = (data.orig || '').trim();
    if (!he && !ar && !orig) return null;
    return { he, ar, orig, language: (data.language || '').toLowerCase() };
  } catch {
    return null;
  }
}

/** Generate a summary for a PDF document that has none yet: obtain a temporary
 *  Dropbox link for it, hand that to /api/generate-summary (which fetches the
 *  PDF server-side, asks Claude, and stores the result in file_summary), then
 *  return the summary. Returns null when generation isn't possible — not a PDF,
 *  Dropbox not connected, or an error. Used as a fallback when no pre-existing
 *  summary is found, so summaries appear for every case, not only the ones the
 *  external pipeline processed. */
export async function generateDocumentSummary(opts: {
  /** Stored relative path, used to locate the file in Dropbox. */
  relativePath?: string;
  /** Renamed file name (CLT-…_CS-…_…_DOC-NNN.pdf) — the file_summary key. */
  fileName: string;
  clientId?: string;
  caseId?: string;
}): Promise<DocSummaryData | null> {
  const { relativePath, fileName, clientId, caseId } = opts;
  if (!relativePath || !/\.pdf$/i.test(fileName)) return null;
  let fileUrl: string | null = null;
  try {
    fileUrl = await getDropboxTemporaryLink(dropboxPathForRelative(relativePath));
  } catch {
    fileUrl = null;
  }
  if (!fileUrl) return null;
  try {
    // Trailing slash matches next.config `trailingSlash: true` (avoids a 308).
    const res = await fetch('/api/generate-summary/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: bearer() },
      body: JSON.stringify({ fileUrl, fileName, clientId, caseId }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      he?: string;
      ar?: string;
      orig?: string;
      language?: string;
    };
    const he = (data.he || '').trim();
    const ar = (data.ar || '').trim();
    const orig = (data.orig || '').trim();
    if (!he && !ar && !orig) return null;
    return { he, ar, orig, language: (data.language || '').toLowerCase() };
  } catch {
    return null;
  }
}

/** Summary string in the DOCUMENT's own language (Arabic doc → Arabic
 *  summary, Hebrew doc → Hebrew summary). Falls back to the app `lang` when
 *  the document language is unknown, then to whichever summary exists. */
export async function fetchDocumentSummary(
  opts: SummaryOpts,
  lang: Lang,
): Promise<string | null> {
  const data = await fetchDocumentSummaryBoth(opts);
  if (!data) return null;
  return pickDocumentLanguageSummary(data, lang);
}

/** Normalize a stored / AI-returned language value to 'ar' | 'he' | ''.
 *  Tolerant of the many shapes the value arrives in: the bare codes, full
 *  words in English ("arabic"/"hebrew"), locale tags ("ar-EG"), or the value
 *  itself written in Arabic/Hebrew script ("عربية"/"עברית"). This is why an
 *  Arabic document could wrongly render in Hebrew before — the old code only
 *  matched the exact string 'ar'. */
export function normalizeDocLang(raw?: string | null): 'ar' | 'he' | '' {
  const v = (raw || '').trim().toLowerCase();
  if (!v) return '';
  if (
    v === 'ar' ||
    v.startsWith('ar') ||
    v.includes('arab') ||
    v.includes('عرب') ||
    /[؀-ۿ]/.test(v) // any Arabic-script letter in the value
  ) {
    return 'ar';
  }
  if (
    v === 'he' ||
    v.startsWith('he') ||
    v.includes('hebr') ||
    v.includes('עבר') ||
    /[֐-׿]/.test(v) // any Hebrew-script letter in the value
  ) {
    return 'he';
  }
  return '';
}

/** Detect the dominant script of a piece of text: 'ar' when it has more
 *  Arabic letters than Hebrew, 'he' when the reverse, '' when neither. */
export function detectScriptLang(text?: string | null): 'ar' | 'he' | '' {
  const s = text || '';
  const ar = (s.match(/[؀-ۿ]/g) || []).length;
  const he = (s.match(/[֐-׿]/g) || []).length;
  if (ar === 0 && he === 0) return '';
  return ar >= he ? 'ar' : 'he';
}

/** Resolve the effective language a document's boxes should render in. Order:
 *   1. the stored `language` field, normalized (handles variants); then
 *   2. when only ONE of the summaries is present, that summary's script (an
 *      Arabic-only summary ⇒ Arabic document); then
 *   3. the app language as a last resort.
 *  Never returns '' — the caller always gets a concrete language. */
export function resolveDocLang(
  data: { he: string; ar: string; language?: string },
  appLang: Lang,
): 'ar' | 'he' {
  const norm = normalizeDocLang(data.language);
  if (norm) return norm;
  const he = (data.he || '').trim();
  const ar = (data.ar || '').trim();
  if (ar && !he) return 'ar';
  if (he && !ar) return 'he';
  return appLang === 'ar' ? 'ar' : 'he';
}

/** Choose the summary in the document's own language (he/ar pair). */
export function pickDocumentLanguageSummary(
  data: { he: string; ar: string; language?: string },
  appLang: Lang,
): string | null {
  const docLang = resolveDocLang(data, appLang);
  const primary = docLang === 'ar' ? data.ar : data.he;
  const fallback = docLang === 'ar' ? data.he : data.ar;
  return (primary || fallback || '').trim() || null;
}

/** Text direction of a string: 'rtl' when it contains Hebrew or Arabic-script
 *  letters (covering Arabic-script languages like Farsi/Urdu and the Arabic
 *  presentation forms), otherwise 'ltr'. Detected from the TEXT itself, so it's
 *  correct no matter the app language or any stored language code. */
export function isRtlText(text?: string | null): boolean {
  const s = text || '';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if (
      (c >= 0x0590 && c <= 0x05ff) || // Hebrew
      (c >= 0x0600 && c <= 0x06ff) || // Arabic
      (c >= 0x0750 && c <= 0x077f) || // Arabic Supplement
      (c >= 0x08a0 && c <= 0x08ff) || // Arabic Extended-A
      (c >= 0xfb1d && c <= 0xfdff) || // Hebrew + Arabic presentation forms A
      (c >= 0xfe70 && c <= 0xfeff)    // Arabic presentation forms B
    ) {
      return true;
    }
  }
  return false;
}

/** True when the text contains any HEBREW letters (Hebrew block or Hebrew
 *  presentation forms) — used to decide whether a task string still needs to be
 *  translated into Arabic for the Sharia / Druze / Christian courts. */
export function hasHebrewText(text?: string | null): boolean {
  const s = text || '';
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    if ((c >= 0x0590 && c <= 0x05ff) || (c >= 0xfb1d && c <= 0xfb4f)) return true;
  }
  return false;
}

// Module-level cache so a given source string is translated at most once per
// session (the case-brain re-renders often; translation is a paid AI call).
const translateCache = new Map<string, string>();

/** Synchronously return an already-cached Arabic translation of `text`, or null
 *  if it hasn't been translated yet. Lets a component render the Arabic text on
 *  the FIRST paint (no Hebrew flash) when it's already in the cache. */
export function peekArabicTranslation(text: string): string | null {
  return translateCache.get((text || '').trim()) ?? null;
}

/** Translate a short string into Arabic via the Worker's /api/translate. Falls
 *  back to the original text on any failure. Cached per source string. */
export async function translateToArabic(text: string): Promise<string> {
  const key = (text || '').trim();
  if (!key) return '';
  const cached = translateCache.get(key);
  if (cached != null) return cached;
  try {
    const res = await fetch(WORKER_URL + '/api/translate', {
      method: 'POST',
      headers: {
        Authorization: bearer(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ text: key, target: 'ar' }),
    });
    if (!res.ok) return key;
    const data = (await res.json()) as { ok?: boolean; text?: string };
    const out = (data.text || key).trim();
    translateCache.set(key, out);
    return out;
  } catch {
    return key;
  }
}

/** True when a case's court is a religious court whose proceedings are conducted
 *  in Arabic — the Sharia (Muslim), Druze, or Christian ecclesiastical courts.
 *  Documents filed there are summarized in Arabic regardless of the language of
 *  any individual page (e.g. an automatic Hebrew filing-receipt cover page). */
export function isArabicOnlyCourt(court?: string | null): boolean {
  const c = (court || '').toLowerCase();
  if (!c) return false;
  return (
    /שרע|شرع/.test(c) || // Sharia / بيت الدين الشرعي
    /דרוז|درز/.test(c) || // Druze / درزي
    /כנסיי|כנסייה|כנסיה|נוצר|كنسي|كنيسة|مسيح/.test(c) // Christian ecclesiastical
  );
}

/** Short label of the court track a case's suggested action is drawn from —
 *  mirrors the worker's mapCourtTypes — for the "הצעה לפעולה" badge (e.g.
 *  "שרעי" / "משפחה" / "אזרחי"). Returns '' when the case has no court text.
 *  Druze / Christian ecclesiastical courts fall back to the civil track (the
 *  table has no dedicated legal_actions for them), matching the worker. */
export function caseCourtTrackLabel(court: string | null | undefined, lang: Lang): string {
  const c = (court || '').toLowerCase();
  if (!c) return '';
  if (/שרע|شرع/.test(c)) return lang === 'ar' ? 'شرعي' : lang === 'en' ? 'Sharia' : 'שרעי';
  if (/משפח|عائل|أسر|family/.test(c)) return lang === 'ar' ? 'أحوال شخصية' : lang === 'en' ? 'Family' : 'משפחה';
  if (/עבוד|ביטוח לאומי|عمل|تأمين وطني|labor/.test(c))
    return lang === 'ar' ? 'عمل' : lang === 'en' ? 'Labour' : 'עבודה';
  if (/עליון|בג["”'׳״]?ץ|בגץ|عليا|عدل عليا|high court|hcj/.test(c))
    return lang === 'ar' ? 'العليا' : lang === 'en' ? 'High Court' : 'בג״ץ';
  if (/פליל|جزائ|جناي|criminal/.test(c)) return lang === 'ar' ? 'جزائي' : lang === 'en' ? 'Criminal' : 'פלילי';
  return lang === 'ar' ? 'مدني' : lang === 'en' ? 'Civil' : 'אזרחי'; // שלום / מחוזי + default
}

/** Summary text in the document's OWN language, for ANY language. Prefers the
 *  native `orig` column (Arabic doc → Arabic, English doc → English, French →
 *  French, …). Falls back to the he/ar translation (document-language aware)
 *  for rows written before the native column existed. */
export function pickNativeSummary(
  data: { he: string; ar: string; orig?: string; language?: string },
  appLang: Lang,
): string | null {
  const orig = (data.orig || '').trim();
  if (orig) return orig;
  return pickDocumentLanguageSummary(data, appLang);
}

/** Reply-draft text for a case's document, from the D1 `drafts` table (written
 *  by the Make pipeline). Fetches the case's drafts and prefers the one whose
 *  `document_source_id` matches the given document (the one shown in the
 *  "פענוח המסמך" box), falling back to the newest.
 *
 *  `preferLang` is the language the "פענוח המסמך" box renders in (the
 *  document's language). When given, the draft is copied VERBATIM from the
 *  matching column — `draft_ar` for an Arabic document, `draft_he` for a Hebrew
 *  one (falling back to the other column only if the requested one is empty).
 *  No transformation/translation — pure copy. Used by the "טיוטת תגובה" card. */
export async function fetchDocumentDraft(
  opts: { caseId?: string; documentId?: string; preferLang?: 'ar' | 'he' | null },
  lang: Lang,
): Promise<string | null> {
  const { caseId, documentId, preferLang } = opts;
  if (!caseId && !documentId) return null;
  const params = new URLSearchParams();
  // Filter to THIS specific document when we know it, so the card shows the
  // draft for the SAME document the "פענוח" box decodes — never another
  // document's draft. Only fall back to the case scope when no document id.
  if (documentId) params.set('documentId', documentId);
  else if (caseId) params.set('caseId', caseId);
  try {
    const res = await fetch(WORKER_URL + '/api/drafts?' + params.toString(), {
      method: 'GET',
      headers: { Authorization: bearer() },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      drafts?: Array<{
        document_source_id?: string;
        draft_he?: string;
        draft_ar?: string;
        draft_orig?: string;
        language?: string;
      }>;
    };
    const rows = data.drafts || [];
    if (rows.length === 0) return null;
    // The endpoint already filtered to this document (or the case when no
    // document id), so the first row is the right one — no cross-document
    // guessing.
    const row = rows[0];
    // Native-language draft (any language) wins — it's already written in the
    // document's own language, matching the "פענוח" box.
    const orig = (row.draft_orig || '').trim();
    if (orig) return orig;
    const he = (row.draft_he || '').trim();
    const ar = (row.draft_ar || '').trim();
    // Legacy he/ar-only rows: copy the matching column as-is.
    if (preferLang === 'ar') return ar || he || null;
    if (preferLang === 'he') return he || ar || null;
    // Document language unknown — fall back to the draft row's own language.
    return pickDocumentLanguageSummary(
      { he, ar, language: (row.language || '').toLowerCase() },
      lang,
    );
  } catch {
    return null;
  }
}

/** Fetch the newest non-empty `suggested_action` for ONE exact case_id. */
async function fetchSuggestedActionFor(id: string): Promise<string | null> {
  try {
    const res = await fetch(
      WORKER_URL + '/api/suggested-actions/' + encodeURIComponent(id),
      { method: 'GET', headers: { Authorization: bearer() } },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      suggestions?: Array<{ suggested_action?: string }>;
    };
    // Endpoint returns rows ordered created_at DESC → the first non-empty
    // suggested_action is the newest one.
    for (const row of data.suggestions || []) {
      const txt = (row.suggested_action || '').trim();
      if (txt) return txt;
    }
    return null;
  } catch {
    return null;
  }
}

/** Latest AI "suggested action" for a case, from the D1 `case_suggested_actions`
 *  table (written by the Make pipeline). Calls the Worker's
 *  GET /api/suggested-actions/:case_id and returns the newest row's
 *  `suggested_action` text, or null when there is none yet.
 *  Used by the case-brain "הצעה לפעולה" card.
 *
 *  The Worker matches case_id with a case-SENSITIVE `=`, but the pipeline may
 *  write the id in a different case than the app uses (e.g. it stores
 *  `cs-1010` while the app's case id is `CS-1010`). So we try the id as-is,
 *  then lower-case, then upper-case, and return the first match. */
export async function fetchSuggestedAction(caseId: string): Promise<string | null> {
  const id = (caseId || '').trim();
  if (!id) return null;
  const candidates = [...new Set([id, id.toLowerCase(), id.toUpperCase()])];
  for (const candidate of candidates) {
    const txt = await fetchSuggestedActionFor(candidate);
    if (txt) return txt;
  }
  return null;
}

/** A court-matched suggested action in STRUCTURED form — the fields kept
 *  separate (not merged into one string) so the case-brain can render a live
 *  deadline countdown from `deadlineDays` + the triggering document's date. */
export interface SuggestedActionDetail {
  /** The suggested action text (clean — no appended deadline/source). */
  text: string;
  /** Free-text deadline from the rule/model (e.g. "60 ימים ממועד ההמצאה"). */
  deadline: string;
  /** Whole number of days the action runs for, or null when not day-based. */
  deadlineDays: number | null;
  /** The legal source/regulation (e.g. "תק' 9(ב)"). */
  legalSource: string;
  /** The party the office represents (e.g. "תובע"/"נתבע") — inferred by the
   *  party analysis or set by the lawyer's override. '' when unknown. */
  representedParty: string;
}

/** Coerce a deadline_days value (number, numeric string, or nullish) to a
 *  positive integer or null. */
function normalizeDeadlineDays(
  v: number | string | null | undefined,
): number | null {
  if (typeof v === 'number' && Number.isFinite(v) && v > 0) return Math.round(v);
  if (typeof v === 'string' && /^\s*\d{1,3}\s*$/.test(v)) {
    const n = parseInt(v.trim(), 10);
    return n > 0 ? n : null;
  }
  return null;
}

/** Newest non-empty suggested-action ROW (structured) for ONE exact case_id.
 *  When `preferParty` is given, the newest row for THAT represented party wins
 *  (so toggling the "צד מיוצג" selector back to a side shows its own saved
 *  suggestion, not a later one for the other side); falls back to the newest
 *  non-empty row when none match. */
async function fetchSuggestedActionRowFor(
  id: string,
  preferParty?: string,
): Promise<SuggestedActionDetail | null> {
  try {
    const res = await fetch(
      WORKER_URL + '/api/suggested-actions/' + encodeURIComponent(id),
      { method: 'GET', headers: { Authorization: bearer() } },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as {
      suggestions?: Array<{
        suggested_action?: string;
        deadline?: string;
        deadline_days?: number | string | null;
        legal_source?: string;
        represented_party?: string;
      }>;
    };
    type Row = NonNullable<typeof data.suggestions>[number];
    const toDetail = (row: Row): SuggestedActionDetail => ({
      text: (row.suggested_action || '').trim(),
      deadline: (row.deadline || '').trim(),
      deadlineDays: normalizeDeadlineDays(row.deadline_days),
      legalSource: (row.legal_source || '').trim(),
      representedParty: (row.represented_party || '').trim(),
    });
    const rows = data.suggestions || [];
    const want = (preferParty || '').trim();
    // Rows arrive newest-first. Prefer the newest matching the requested party.
    if (want) {
      for (const row of rows) {
        if (
          (row.suggested_action || '').trim() &&
          (row.represented_party || '').trim() === want
        ) {
          return toDetail(row);
        }
      }
    }
    for (const row of rows) {
      if ((row.suggested_action || '').trim()) return toDetail(row);
    }
    return null;
  } catch {
    return null;
  }
}

/** Structured form of {@link fetchSuggestedAction}: the newest saved suggestion
 *  for a case with its deadline/days/source kept separate. Tries the id as-is,
 *  lower-, then upper-case (the pipeline may store a different case).
 *  `preferParty` selects the newest suggestion for a given represented party. */
export async function fetchSuggestedActionDetailed(
  caseId: string,
  preferParty?: string,
): Promise<SuggestedActionDetail | null> {
  const id = (caseId || '').trim();
  if (!id) return null;
  const candidates = [...new Set([id, id.toLowerCase(), id.toUpperCase()])];
  for (const candidate of candidates) {
    const row = await fetchSuggestedActionRowFor(candidate, preferParty);
    if (row) return row;
  }
  return null;
}

/** A party's own filing, judged by how its TITLE OPENS: a motion, response,
 *  claim, defence, affidavit, appeal, notice… Such a title often NAMES a
 *  decision without being one — "בקשה למתן החלטה", "תגובה לפי החלטת קאדי",
 *  "כתב תביעה - פסק דין הצהרתי" — so the decision words in it prove nothing. */
const PARTY_FILING_TITLE_RE =
  /^(?:בקשה|בקשת|תגובה|תגובת|תשובה|תשובת|כתב|תצהיר|סיכומים|סיכומי|ערעור|הודעה|הודעת|עיקרי|התנגדות|המצאת|אישור|ייפוי|טופס|מכתב|طلب|رد|ردّ|لائحة|تصريح|استئناف|مذكرة|إشعار|اعتراض|وكالة|motion|response|reply|claim|statement|affidavit|appeal|notice)(?![֐-׿؀-ۿa-z])/i;
const DECISION_WORD_RE =
  /החלטה|פרוטוקול|פסק[\s-]?דין|قرار|محضر|حكم|protocol|decision|ruling/;

/** The human title inside a filing name: drops the "CLT-1_CS-2_" prefix, a
 *  leading court serial ("149802"), the "_DOC-003.pdf" tail and list numbering. */
function bareDocTitle(raw?: string): string {
  return String(raw || '')
    .replace(/\.[a-z0-9]{2,5}$/i, '')
    .replace(/_?DOC-\d+$/i, '')
    .replace(/^(?:CLT-\d+_)?(?:CS-\d+_)?/i, '')
    .replace(/^[\s\d._-]+/, '')
    .trim()
    .toLowerCase();
}

/** True when a document IS a court DECISION / PROTOCOL — judged by its type /
 *  title / file name and, failing that, by how its summary OPENS.
 *
 *  A filing by a party (a response, a motion, a claim…) is never a decision,
 *  even though it — and its summary — routinely CITES earlier decisions. Only
 *  the OPENING of the summary counts, because the summary states the nature of
 *  the document first ("החלטה המורה…", "قرار صادر عن…"); a decision mentioned
 *  further down is one the document merely refers to. (The old test matched a
 *  decision word ANYWHERE in the summary, so almost every party filing got the
 *  "ההחלטה" split and a made-up operative decision.) */
export function isDecisionOrProtocol(
  doc: { type?: string; title?: string; titleAr?: string; fileName?: string },
  summary?: string | null,
): boolean {
  const titles = [doc.title, doc.titleAr, doc.fileName].map(bareDocTitle).filter(Boolean);
  const partyFiling = titles.some((t) => PARTY_FILING_TITLE_RE.test(t));
  if (!partyFiling) {
    const meta = [String(doc.type || '').toLowerCase(), ...titles].join(' ');
    if (DECISION_WORD_RE.test(meta)) return true;
  }
  // How the summary opens — skipping markdown marks.
  const head = (summary || '')
    .replace(/[*#_>]+/g, ' ')
    .trim()
    .slice(0, 160)
    .toLowerCase();
  if (!head) return false;
  // A party filing counts only when the summary's very FIRST words say the
  // document is a decision (one written on the filing itself); a decision named
  // later in the sentence is the one the filing asks for or answers.
  if (partyFiling) {
    return /^(?:קיימת\s+|ניתנה\s+|יש\s+)?ה?(?:החלטה|פסק[\s-]?דין|פרוטוקול)|^(?:ال)?(?:قرار|حكم|محضر)/.test(
      head,
    );
  }
  return /החלטה|פסק[\s-]?דין|פרוטוקול|בית\s*(הדין|המשפט)\s*(מורה|קובע|מחייב|דוחה|הורה|פסק)|قرار|حكم|محضر|تقرر|قررت|أمرت/.test(
    head,
  );
}

/** True when a court DECISION/PROTOCOL summary sets a deadline to FILE or SUBMIT
 *  a response / document (a TASK deadline) rather than scheduling an actual court
 *  HEARING/session the parties must attend. Such a deadline must NOT be filed as
 *  a calendar "מועד דיון" / hearing — it belongs to the task. Deterministic
 *  keyword test (Hebrew + Arabic) so it can gate hearing creation AND heal
 *  already-misfiled hearings without re-querying the model. Returns false when
 *  the summary clearly SCHEDULES a hearing, so a decision that BOTH sets a
 *  deadline and schedules a hearing still keeps its hearing. */
export function decisionDateIsFilingDeadline(summary?: string | null): boolean {
  const s = (summary || '').trim();
  if (!s) return false;
  // An actual scheduled court hearing/session wins — never treat it as a mere
  // filing deadline.
  const schedulesHearing =
    /נקבע[֐-׿\s"']{0,25}(דיון|ישיבה|הוכחות)/.test(s) ||
    /מועד\s*(ה)?(דיון|ישיבה)/.test(s) ||
    /(הדיון|הישיבה)\s*(הבא|הבאה|תתקיים|יתקיים)/.test(s) ||
    /נדח[הת][֐-׿\s"']{0,25}(דיון|ישיבה|מועד)/.test(s) ||
    /الجلسة\s*(القادمة|المقبلة)/.test(s) ||
    /موعد\s*(ال)?جلسة/.test(s) ||
    /(حدد|حُدد|حُدّد|تحديد|تقرر|أجل|أُجل|أجّل|أجّلت|تأجلت|أجلت)[؀-ۿ\s]{0,15}(ال)?جلسة/.test(s) ||
    /الجلسة\s*(يوم|بتاريخ)/.test(s);
  if (schedulesHearing) return false;
  // A deadline to file / submit a response or document → a task deadline.
  return (
    /מועד\s*אחרון\s*להג(י)?ש/.test(s) ||
    /(תוך|בתוך|במשך|בפרק זמן של)\s*\d+\s*(ימים|יום)/.test(s) ||
    /להג(י)?ש[֐-׿\s"']{0,20}(תגובה|תשובה|כתב|הבהרה|התייחסות|בקשה)/.test(s) ||
    /(שהות|ארכה|מהלה|מועד)[֐-׿\s"']{0,20}(להגיב|להשיב|להגיש)/.test(s) ||
    /مهلة[؀-ۿ\s\d]{0,25}لتقديم/.test(s) ||
    /خلال\s*\d+[؀-ۿ\s]{0,25}لتقديم/.test(s) ||
    /لتقديم[؀-ۿ\s]{0,20}(رد|جواب|تعقيب|لائحة|بيان|مذكرة)/.test(s) ||
    /(آخر|أقصى)\s*موعد\s*لتقديم/.test(s) ||
    /تقديم\s*(تعقيب|رد|جواب|لائحة|مذكرة|بيان)/.test(s) ||
    /مهلة\s*\d+\s*(يوم|أيام)/.test(s)
  );
}

/** Split a court decision/protocol SUMMARY (the one stored in Cloudflare) into
 *  the operative DECISION part, the REST, and any TASK the decision imposes on
 *  the office (action + due date). Returns null on failure (caller shows the
 *  plain summary). */
export async function splitDecisionSummary(
  summary: string,
  lang: Lang,
  /** Our office/lawyer name — a task is only created when the decision
   *  obligates OUR client (this lawyer's client) to a procedural response. */
  lawyerName?: string,
  /** The case's client — the party WE represent. Lets the model tell which
   *  side (plaintiff/defendant) is ours, so the task is the one imposed on our
   *  client, not the opposing party. */
  clientName?: string,
): Promise<{
  decision: string;
  rest: string;
  taskTitle: string;
  taskDueDate: string;
  /** Next hearing/session date the decision sets (YYYY-MM-DD), or ''. */
  hearingDate: string;
  /** Hearing time (HH:MM), or '' when the decision gives only a date. */
  hearingTime: string;
} | null> {
  const text = (summary || '').trim();
  if (!text) return null;
  try {
    const res = await fetch(WORKER_URL + '/api/split-decision', {
      method: 'POST',
      headers: {
        Authorization: bearer(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        summary: text,
        lang,
        lawyer_name: lawyerName,
        client_name: clientName,
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      ok?: boolean;
      decision?: string;
      rest?: string;
      task_title?: string;
      task_due_date?: string;
      hearing_date?: string;
      hearing_time?: string;
    };
    if (!data.ok) return null;
    return {
      decision: (data.decision || '').trim(),
      rest: (data.rest || '').trim(),
      taskTitle: (data.task_title || '').trim(),
      taskDueDate: (data.task_due_date || '').trim(),
      hearingDate: (data.hearing_date || '').trim(),
      hearingTime: (data.hearing_time || '').trim(),
    };
  } catch {
    return null;
  }
}

/** Generate a COURT-MATCHED suggested next action for a case: the Worker maps
 *  the case's court ("שלום/מחוזי"→civil, "משפחה"→family+civil, "עבודה/ביטוח
 *  לאומי"→labor, "שרעי"→sharia, "עליון/בג״ץ"→hcj) to the relevant
 *  `legal_actions`, then picks the next step from THAT list given the latest
 *  document context. Saves it to `case_suggested_actions` and returns the
 *  formatted text. Returns null on failure (caller falls back to the existing
 *  suggestion). Used by the case-brain "הצעה לפעולה" card. */
export async function generateSuggestedAction(opts: {
  caseId: string;
  clientId?: string;
  court?: string;
  docSummary?: string;
  documentName?: string;
  /** Language the suggestion text should be written in. 'ar' forces Arabic
   *  (used for Sharia / Druze / Christian ecclesiastical courts). */
  lang?: 'he' | 'ar';
}): Promise<string | null> {
  const { caseId, clientId, court, docSummary, documentName, lang } = opts;
  if (!caseId) return null;
  try {
    const res = await fetch(WORKER_URL + '/api/suggest-action', {
      method: 'POST',
      headers: {
        Authorization: bearer(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        case_id: caseId,
        client_id: clientId || '',
        court: court || '',
        doc_summary: docSummary || '',
        document_name: documentName || '',
        lang: lang || 'he',
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      ok?: boolean;
      suggested_action?: string;
      deadline?: string;
      legal_source?: string;
    };
    if (!data.ok || !data.suggested_action) return null;
    let txt = data.suggested_action.trim();
    const extras: string[] = [];
    if (data.deadline)
      extras.push((lang === 'ar' ? 'الموعد: ' : 'מועד: ') + data.deadline);
    if (data.legal_source)
      extras.push((lang === 'ar' ? 'المصدر: ' : 'מקור: ') + data.legal_source);
    if (extras.length) txt += ' — ' + extras.join(' · ');
    return txt;
  } catch {
    return null;
  }
}

/** Structured form of {@link generateSuggestedAction}: generates + saves a
 *  court-matched next action and returns its fields SEPARATELY (text, deadline,
 *  deadlineDays, legalSource) so the case-brain can render a live countdown
 *  instead of a single merged string. Returns null on failure. */
export async function generateSuggestedActionDetailed(opts: {
  caseId: string;
  clientId?: string;
  court?: string;
  docSummary?: string;
  documentName?: string;
  lang?: 'he' | 'ar';
  /** Registered office/lawyer name — so the suggestion is for OUR side. */
  lawyerName?: string;
  /** The client we represent (both spellings) — lets the model tell which side
   *  is ours and never suggest the opposing party's move. */
  clientName?: string;
  /** Authoritative override of the represented party (the lawyer's selector
   *  pick, e.g. "תובע"/"נתבע"). Empty → the model infers it. */
  representedParty?: string;
}): Promise<SuggestedActionDetail | null> {
  const {
    caseId,
    clientId,
    court,
    docSummary,
    documentName,
    lang,
    lawyerName,
    clientName,
    representedParty,
  } = opts;
  if (!caseId) return null;
  try {
    const res = await fetch(WORKER_URL + '/api/suggest-action', {
      method: 'POST',
      headers: {
        Authorization: bearer(),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        case_id: caseId,
        client_id: clientId || '',
        court: court || '',
        doc_summary: docSummary || '',
        document_name: documentName || '',
        lang: lang || 'he',
        lawyer_name: lawyerName || '',
        client_name: clientName || '',
        represented_party: representedParty || '',
      }),
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      ok?: boolean;
      suggested_action?: string;
      deadline?: string;
      deadline_days?: number | string | null;
      legal_source?: string;
      represented_party?: string;
    };
    if (!data.ok || !data.suggested_action) return null;
    return {
      text: data.suggested_action.trim(),
      deadline: (data.deadline || '').trim(),
      deadlineDays: normalizeDeadlineDays(data.deadline_days),
      legalSource: (data.legal_source || '').trim(),
      representedParty: (data.represented_party || '').trim(),
    };
  } catch {
    return null;
  }
}

/** Generate a reply draft for a PDF document that has none yet: obtain a
 *  temporary Dropbox link and hand it to /api/generate-draft (which fetches the
 *  PDF server-side and forwards it to the Worker's /api/draft → Claude → saves
 *  it in `drafts`). Returns true when a draft was produced. Used by the
 *  case-brain to fill the "טיוטת תגובה" card for the last document on demand. */
export async function generateDocumentDraft(opts: {
  relativePath?: string;
  fileName: string;
  clientId?: string;
  caseId?: string;
  documentId?: string;
  lawyerName?: string;
  /** The client we represent — a document filed on their behalf is "ours", so
   *  no reply is drafted against our own side. */
  clientName?: string;
  /** All case notes (client + document-upload + brain quick-action) fed to the
   *  draft AI as guiding context. */
  notesContext?: string;
}): Promise<{ draftNeeded: boolean; hasDraft: boolean }> {
  const {
    relativePath,
    fileName,
    clientId,
    caseId,
    documentId,
    lawyerName,
    clientName,
    notesContext,
  } = opts;
  // Non-PDF can't be read/classified — default to "needed" so we never hide a
  // possibly-required reply.
  if (!relativePath || !/\.pdf$/i.test(fileName)) {
    return { draftNeeded: true, hasDraft: false };
  }
  let fileUrl: string | null = null;
  try {
    fileUrl = await getDropboxTemporaryLink(dropboxPathForRelative(relativePath));
  } catch {
    fileUrl = null;
  }
  if (!fileUrl) return { draftNeeded: true, hasDraft: false };
  try {
    const res = await fetch('/api/generate-draft/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: bearer() },
      body: JSON.stringify({
        fileUrl,
        fileName,
        clientId,
        caseId,
        documentId,
        lawyerName,
        clientName,
        notesContext,
      }),
    });
    if (!res.ok) return { draftNeeded: true, hasDraft: false };
    const data = (await res.json()) as { has_draft?: boolean; draft_needed?: boolean };
    // draft_needed defaults to true unless the worker explicitly says false.
    return { draftNeeded: data.draft_needed !== false, hasDraft: !!data.has_draft };
  } catch {
    return { draftNeeded: true, hasDraft: false };
  }
}

/** Like {@link fetchDocumentDraft} but also returns the draft row's `status`,
 *  so the case-brain can gate the "טיוטת תגובה" card:
 *   - 'approved'   → a draft IS needed; show the text.
 *   - 'not_needed' → no draft needed; hide the card (show the suggested action).
 *   - 'draft'      → unclassified (written by the Make pipeline for every
 *                    document) → re-check once via {@link classifyDraftDecision}.
 *   - null         → no draft row yet.
 */
export async function fetchDraftState(
  opts: {
    caseId?: string;
    documentId?: string;
    preferLang?: 'ar' | 'he' | null;
    /** Sharia / Druze / Christian court → return the Arabic draft only. */
    forceArabic?: boolean;
  },
  lang: Lang,
): Promise<{ text: string | null; status: string | null }> {
  const { caseId, documentId, preferLang, forceArabic } = opts;
  if (!caseId && !documentId) return { text: null, status: null };
  const params = new URLSearchParams();
  if (documentId) params.set('documentId', documentId);
  else if (caseId) params.set('caseId', caseId);
  try {
    const res = await fetch(WORKER_URL + '/api/drafts?' + params.toString(), {
      method: 'GET',
      headers: { Authorization: bearer() },
    });
    if (!res.ok) return { text: null, status: null };
    const data = (await res.json()) as {
      drafts?: Array<{
        draft_he?: string;
        draft_ar?: string;
        draft_orig?: string;
        language?: string;
        status?: string;
      }>;
    };
    const rows = data.drafts || [];
    if (rows.length === 0) return { text: null, status: null };
    const row = rows[0];
    const status = (row.status || '').toLowerCase() || null;
    const orig = (row.draft_orig || '').trim();
    const he = (row.draft_he || '').trim();
    const ar = (row.draft_ar || '').trim();
    let text: string | null;
    if (forceArabic) text = ar || orig || he || null;
    else if (orig) text = orig;
    else if (preferLang === 'ar') text = ar || he || null;
    else if (preferLang === 'he') text = he || ar || null;
    else
      text = pickDocumentLanguageSummary(
        { he, ar, language: (row.language || '').toLowerCase() },
        lang,
      );
    return { text, status };
  } catch {
    return { text: null, status: null };
  }
}

/** Ask the Worker whether a reply draft is actually needed for a document.
 *  Authorship is decided by the SIGNATURE at the END of the document: signed by
 *  our registered lawyer (or filed for the client we represent) → false; signed
 *  by the opposing party's counsel → true. A judge's decision → always true,
 *  whether or not it explicitly orders a reply. Updates the draft row's status
 *  as a side effect (caches the decision). Non-PDF or any failure → defaults to
 *  `true` so a possibly-required reply is never hidden. */
export async function classifyDraftDecision(opts: {
  relativePath?: string;
  fileName: string;
  clientId?: string;
  caseId?: string;
  documentId?: string;
  lawyerName?: string;
  /** The client we represent — a document filed on their behalf counts as
   *  "ours", so no reply is drafted against our own side. */
  clientName?: string;
}): Promise<{ draftNeeded: boolean }> {
  const { relativePath, fileName, clientId, caseId, documentId, lawyerName, clientName } =
    opts;
  if (!relativePath || !/\.pdf$/i.test(fileName)) return { draftNeeded: true };
  let fileUrl: string | null = null;
  try {
    fileUrl = await getDropboxTemporaryLink(dropboxPathForRelative(relativePath));
  } catch {
    fileUrl = null;
  }
  if (!fileUrl) return { draftNeeded: true };
  try {
    const res = await fetch('/api/classify-draft/', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: bearer() },
      body: JSON.stringify({
        fileUrl,
        fileName,
        clientId,
        caseId,
        documentId,
        lawyerName,
        clientName,
      }),
    });
    if (!res.ok) return { draftNeeded: true };
    const data = (await res.json()) as { draft_needed?: boolean };
    return { draftNeeded: data.draft_needed !== false };
  } catch {
    return { draftNeeded: true };
  }
}

export interface DecisionInfo {
  taskDescription: string;
  taskDueDate: string;
  hearingDate: string;
}

/** Task + hearing derived from a ruling document. Matched by the document's
 *  renamed name, then by the CASE. Always pass `caseId` when the answer is going
 *  to be filed onto a case: without it the lookup falls back to the client's
 *  latest decision, and a client with several open cases would get one case's
 *  hearing date filed onto another. */
export async function fetchDecisionInfo(opts: {
  renamed?: string;
  clientId?: string;
  caseId?: string;
}): Promise<DecisionInfo | null> {
  const { renamed, clientId, caseId } = opts;
  if (!renamed && !clientId && !caseId) return null;
  const params = new URLSearchParams();
  if (renamed) params.set('file', renamed);
  if (clientId) params.set('clientId', clientId);
  if (caseId) params.set('caseId', caseId);
  try {
    const res = await fetch('/api/decision/?' + params.toString(), {
      method: 'GET',
      headers: { Authorization: bearer() },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as Partial<DecisionInfo>;
    const info: DecisionInfo = {
      taskDescription: (data.taskDescription || '').trim(),
      taskDueDate: (data.taskDueDate || '').trim(),
      hearingDate: (data.hearingDate || '').trim(),
    };
    return info.taskDescription || info.taskDueDate || info.hearingDate
      ? info
      : null;
  } catch {
    return null;
  }
}
