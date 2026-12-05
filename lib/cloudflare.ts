// Cloudflare backend client. Drop-in replacement for lib/supabase.ts: it keeps
// the SAME exported function names and signatures, so the only change at the
// call sites (hooks/useAppState.tsx, components/ClientAvatar.tsx) is the import
// path. Instead of hitting Supabase PostgREST/Storage directly, it talks to the
// Cloudflare Worker in worker/ (one GET /api/load, one POST /api/save, one
// POST /api/upload-photo). The Worker returns rows in the exact snake_case
// shape PostgREST used, so the normalize*/`*ToRow` helpers are ported verbatim.

import {
  applyLegalOfficeData,
  clearOfficeDataFromLocalStorage,
  clearPreviousOfficeFromLocalStorage,
  persistCurrentDataToLocalStorage,
} from './storage';
import { firstNonEmpty, isNonEmpty } from './utils';
import { FILING_ROOT, filingFolderSegments, filingFileName } from './filing';
import { loadDismissedEventIds, syncDismissedEventsToServer } from './dismissedEvents';
import { getOfficeToken, setAdminUser, setLoginEmail, setOperatorOffice, setWhatsAppEnabled } from './officeToken';
import {
  clearOfficeBilling,
  markBillingBlocked,
  setOfficeBilling,
  type OfficeBilling,
} from './officeBilling';
import type {
  AppState,
  Case,
  CalendarEvent,
  Client,
  DocumentRecord,
  Finance,
  Lang,
  Task,
  TimelineItem,
} from '@/types';

// Configured via .env.local (see .env.example). NEXT_PUBLIC_* values are inlined
// into the client bundle at build time, the same way the Supabase URL/key were
// hardcoded before — only now they live outside the committed source.
const WORKER_URL = (process.env.NEXT_PUBLIC_WORKER_URL || '').replace(/\/$/, '');

// Only Authorization + Content-Type — any extra custom request header would have
// to be added to the Worker's Access-Control-Allow-Headers or the preflight fails.
// Freshness is enforced with `cache: 'no-store'` on the fetch instead.
// Authorization for Worker calls: the logged-in office's SESSION token, attached
// per-call (not at module load) so the current session is always used. The
// office app no longer ships a shared app-token to the browser — data access
// requires a real login (see lib/officeToken and the AppShell auth gate).
// ---- Client bot portal mode ---------------------------------------------------
// The /portal page runs on a CLIENT's phone with no office login. It carries a
// signed link token instead; with it the loader reads ONLY that client's
// records (GET /api/portal-context) and nothing is ever saved back.
let portalToken = '';
export interface PortalOfficeContact {
  name: string;
  phone: string;
  email: string;
  address: string;
}
let portalOffice: PortalOfficeContact | null = null;

export function setPortalToken(token: string): void {
  portalToken = token;
}
export function isPortalMode(): boolean {
  return !!portalToken;
}
export function getPortalToken(): string {
  return portalToken;
}
/** The client's office (name, phone, email, address) — for the bot's answers. */
export function getPortalOffice(): PortalOfficeContact | null {
  return portalOffice;
}

function authHeader(): Record<string, string> {
  return { Authorization: 'Bearer ' + getOfficeToken() };
}
function jsonHeaders(): Record<string, string> {
  return { ...authHeader(), 'Content-Type': 'application/json' };
}

type Row = Record<string, unknown>;
const first = firstNonEmpty as <T = string>(o: Row | null | undefined, names: string[], def: T) => T;

function dateFromRow(r: Row): string {
  const val = first<string>(
    r,
    [
      'dateTime',
      'date_time',
      'event_time',
      'event_start',
      'start_time',
      'starts_at',
      'start_at',
      'dueDateTime',
      'due_date_time',
      'due_date',
      'date',
      'created_at',
    ],
    '',
  );
  if (!val) return '';
  try {
    if (String(val).includes('T')) return new Date(val).toISOString();
    const time = first<string>(r, ['time', 'hour', 'event_time_only'], '09:00');
    return new Date(String(val).slice(0, 10) + 'T' + String(time || '09:00')).toISOString();
  } catch {
    return String(val);
  }
}

// ---- normalize functions (ported from lib/supabase.ts) --------------------

function normalizeClient(r: Row): Client {
  const id = String(first(r, ['source_id', 'client_source_id', 'local_id', 'external_id', 'id'], '')).trim();
  const appId = id && !id.includes('-0000-') ? id : 'CLT-' + String(first(r, ['id'], '')).slice(0, 8);
  const name = String(first(r, ['full_name', 'name', 'client_name', 'title'], '')).trim();
  return {
    id: appId,
    name,
    nameAr: String(first(r, ['full_name_ar', 'name_ar', 'nameAr'], name)),
    phone: String(first(r, ['phone', 'phone_number', 'mobile'], '')),
    email: String(first(r, ['email'], '')),
    idNumber: String(first(r, ['id_number', 'idNumber', 'identity_number'], '')),
    address: String(first(r, ['address'], '')),
    addressAr: String(first(r, ['address_ar', 'addressAr', 'address'], '')),
    notes: String(first(r, ['notes', 'description'], '')),
    notesAr: String(first(r, ['notes_ar', 'notesAr', 'notes', 'description'], '')),
    photoUrl: String(first(r, ['photo_url', 'photoUrl'], '')),
    photoIcon: '\u{1F464}',
    supabaseId: String(first(r, ['id'], '')),
  };
}

function normalizeCase(r: Row, clientByUuid: Record<string, string>): Case {
  const id = String(first(r, ['source_id', 'case_source_id', 'local_id', 'external_id', 'id'], '')).trim();
  const appId = id && !id.includes('-0000-') ? id : 'CS-' + String(first(r, ['id'], '')).slice(0, 8);
  const clientId =
    String(first(r, ['client_source_id', 'clientId'], '')) ||
    clientByUuid[String(first(r, ['client_id'], ''))] ||
    '';
  const title = String(first(r, ['case_type', 'title', 'name', 'matter', 'claim_type'], ''));
  return {
    id: appId,
    clientId,
    caseNumber: String(first(r, ['case_number', 'caseNumber', 'court_case_number', 'number'], '')),
    title,
    titleAr: String(first(r, ['title_ar', 'titleAr', 'case_type_ar', 'case_type'], title)),
    status: String(first(r, ['status'], 'active')) || 'active',
    description: String(first(r, ['description', 'notes'], '')),
    descriptionAr: String(first(r, ['description_ar', 'descriptionAr', 'description', 'notes'], '')),
    court: String(first(r, ['court', 'court_name'], '')),
    courtAr: String(first(r, ['court_ar', 'courtAr', 'court', 'court_name'], '')),
    agreedFee: Number(first(r, ['agreed_fee', 'agreedFee', 'fee'], 0) || 0),
    lastHearing: String(first(r, ['last_hearing', 'lastHearing'], '')),
    supabaseId: String(first(r, ['id'], '')),
  };
}

function normalizeTask(
  r: Row,
  clientByUuid: Record<string, string>,
  caseByUuid: Record<string, string>,
  caseBySource: Record<string, Case>,
): Task {
  // Canonicalise to UPPER-CASE: case ids are "CS-NNNN" and client ids
  // "CLT-NNN" everywhere in the app, but the external pipeline has written
  // some rows with lower-case ids. A case-sensitive match would then hide the
  // row from its case (documents showed 0 in every case).
  const caseId = (
    String(first(r, ['case_source_id', 'caseId'], '')) ||
    caseByUuid[String(first(r, ['case_id'], ''))] ||
    ''
  ).toUpperCase();
  const c = caseBySource[caseId] || ({} as Case);
  const clientId = (
    String(first(r, ['client_source_id', 'clientId'], '')) ||
    clientByUuid[String(first(r, ['client_id'], ''))] ||
    c.clientId ||
    ''
  ).toUpperCase();
  const id = String(first(r, ['source_id', 'task_source_id', 'local_id', 'external_id', 'id'], '')).trim();
  const appId = id && !id.includes('-0000-') ? id : 'TASK-' + String(first(r, ['id'], '')).slice(0, 8);
  const dueRaw = String(first(r, ['due_date', 'dueDate', 'date'], ''));
  return {
    id: appId,
    title: String(first(r, ['title', 'name', 'subject'], '')),
    caseId,
    clientId,
    dueDate: dueRaw ? dueRaw.slice(0, 10) : '',
    status: String(first(r, ['status'], 'open')) || 'open',
    priority: String(first(r, ['priority'], 'normal')) || 'normal',
    notes: String(first(r, ['notes', 'description'], '')),
    createdAt: String(first(r, ['created_at', 'createdAt'], new Date().toISOString())),
    doneAt: String(first(r, ['done_at', 'doneAt'], '')),
    supabaseId: String(first(r, ['id'], '')),
  };
}

const POSTPONED_SUFFIX = ':postponed';

function normalizeEvent(
  r: Row,
  clientByUuid: Record<string, string>,
  caseByUuid: Record<string, string>,
  caseBySource: Record<string, Case>,
): CalendarEvent | null {
  // "Postponed" travels as a suffix of the stored type (no column of its own).
  const storedType = String(first(r, ['type', 'event_type', 'category'], 'hearingMeeting'));
  const postponed = storedType.endsWith(POSTPONED_SUFFIX);
  const rawType = postponed ? storedType.slice(0, -POSTPONED_SUFFIX.length) || 'hearingMeeting' : storedType;
  const title = String(first(r, ['title', 'name', 'subject'], ''));
  // Filter out rows that are actually tasks/documents/notes/calls — by their
  // TYPE only. We must NOT match the free-text TITLE: a legitimate hearing
  // titled e.g. "דיון בכתב תביעה", or a procedural reminder whose title
  // mentions "כתב תביעה"/"מסמך", would otherwise be dropped and vanish from the
  // calendar on every cloud reload.
  const typeLower = rawType.toLowerCase();
  if (
    ['task', 'document', 'note', 'call'].includes(rawType) ||
    /task|document|note|call/.test(typeLower)
  ) {
    return null;
  }
  // Canonicalise to UPPER-CASE: case ids are "CS-NNNN" and client ids
  // "CLT-NNN" everywhere in the app, but the external pipeline has written
  // some rows with lower-case ids. A case-sensitive match would then hide the
  // row from its case (documents showed 0 in every case).
  const caseId = (
    String(first(r, ['case_source_id', 'caseId'], '')) ||
    caseByUuid[String(first(r, ['case_id'], ''))] ||
    ''
  ).toUpperCase();
  const c = caseBySource[caseId] || ({} as Case);
  const clientId = (
    String(first(r, ['client_source_id', 'clientId'], '')) ||
    clientByUuid[String(first(r, ['client_id'], ''))] ||
    c.clientId ||
    ''
  ).toUpperCase();
  const dt = dateFromRow(r);
  if (!dt) return null;
  const id = String(first(r, ['source_id', 'event_source_id', 'local_id', 'external_id', 'id'], '')).trim();
  const appId = id && !id.includes('-0000-') ? id : 'EV-' + String(first(r, ['id'], '')).slice(0, 8);
  return {
    id: appId,
    caseId,
    clientId,
    client_source_id: clientId,
    case_source_id: caseId,
    title,
    titleAr: String(first(r, ['title_ar', 'titleAr', 'title'], title)),
    dateTime: dt,
    description: String(first(r, ['description', 'notes'], title)),
    descriptionAr: String(first(r, ['description_ar', 'descriptionAr', 'description', 'notes'], title)),
    // Preserve 'meeting' and 'reminder' (both are set from the appointment
    // modal); anything else is a hearing. Collapsing reminder→hearingMeeting
    // here would drop the type on the first cloud reload.
    type: rawType === 'meeting' ? 'meeting' : rawType === 'reminder' ? 'reminder' : 'hearingMeeting',
    ...(postponed ? { postponed: true } : {}),
    supabaseId: String(first(r, ['id'], '')),
  };
}

function normalizeDocument(
  r: Row,
  clientByUuid: Record<string, string>,
  caseByUuid: Record<string, string>,
  caseBySource: Record<string, Case>,
): DocumentRecord {
  // Canonicalise to UPPER-CASE: case ids are "CS-NNNN" and client ids
  // "CLT-NNN" everywhere in the app, but the external pipeline has written
  // some rows with lower-case ids. A case-sensitive match would then hide the
  // row from its case (documents showed 0 in every case).
  const caseId = (
    String(first(r, ['case_source_id', 'caseId'], '')) ||
    caseByUuid[String(first(r, ['case_id'], ''))] ||
    ''
  ).toUpperCase();
  const c = caseBySource[caseId] || ({} as Case);
  const clientId = (
    String(first(r, ['client_source_id', 'clientId'], '')) ||
    clientByUuid[String(first(r, ['client_id'], ''))] ||
    c.clientId ||
    ''
  ).toUpperCase();
  const id = String(first(r, ['source_id', 'doc_source_id', 'document_source_id', 'id'], '')).trim();
  const appId = id && !id.includes('-0000-') ? id : 'DOC-' + String(first(r, ['id'], '')).slice(0, 8);
  return {
    id: appId,
    caseId,
    clientId,
    title: String(first(r, ['title', 'file_name', 'filename', 'name'], '')),
    titleAr: String(first(r, ['title_ar', 'titleAr'], '')),
    description: String(first(r, ['description', 'notes'], '')),
    descriptionAr: String(first(r, ['description_ar', 'descriptionAr', 'notes_ar'], '')),
    fileName: String(first(r, ['file_name', 'filename', 'title', 'name'], '')),
    relativePath: String(first(r, ['relative_path', 'path', 'document_path'], '')),
    date: String(first(r, ['date', 'created_at', 'uploaded_at'], new Date().toISOString())).slice(0, 10),
    // Keep the FULL timestamp so same-day documents sort by time, newest first.
    uploadedAt: String(first(r, ['uploaded_at', 'created_at'], '')) || undefined,
    // Summaries live on the documents row. They originate in file_summary (the
    // external pipeline / on-demand generation) and are fetched + cached here
    // so the document always carries its own summary.
    summaryHe: String(first(r, ['summary_he', 'summaryHe'], '')) || undefined,
    summaryAr: String(first(r, ['summary_ar', 'summaryAr'], '')) || undefined,
    type: 'document',
  };
}

function normalizeFinance(
  r: Row,
  _clientByUuid: Record<string, string>,
  caseByUuid: Record<string, string>,
  _caseBySource: Record<string, Case>,
): Finance | null {
  // Canonicalise to UPPER-CASE like normalizeTask/Event/Document: the external
  // pipeline has written some rows with lower-case case ids, and a
  // case-sensitive match would hide the payment from its case (balance/list
  // would show 0), the same bug the sibling normalizers were fixed for.
  const caseId = (
    String(first(r, ['case_source_id', 'caseId'], '')) ||
    caseByUuid[String(first(r, ['case_id'], ''))] ||
    ''
  ).toUpperCase();
  if (!caseId) return null;
  const id = String(first(r, ['source_id', 'payment_source_id', 'id'], '')).trim();
  const appId = id && !id.includes('-0000-') ? id : 'PAY-' + String(first(r, ['id'], '')).slice(0, 8);
  return {
    id: appId,
    caseId,
    date: String(first(r, ['date', 'payment_date', 'created_at'], new Date().toISOString())).slice(0, 10),
    amount: Number(first(r, ['amount', 'sum'], 0) || 0),
    type: String(first(r, ['type', 'payment_type'], 'payment')),
    description: String(first(r, ['description', 'notes'], '')),
    descriptionAr: String(first(r, ['description_ar', 'descriptionAr', 'description', 'notes'], '')),
    // Every row in the backend `payments` table is an actual recorded
    // payment (there is no draft/status column). Restore `paid` so the
    // round-trip doesn't wipe the flag and make the payment vanish from
    // the case balance on the next load/poll.
    paid: true,
  };
}

// ---- /api/load boot loader (name kept for call-site compatibility) --------

/** Which office the cached localStorage dataset belongs to (see the load path). */
const OFFICE_DATA_OWNER_KEY = 'office_data_owner';

/** True from a fresh sign-in until the server has said WHICH office signed in
 *  and the browser's data was checked against it. Nothing is saved meanwhile:
 *  what the page still holds may be the previous office's. */
let officeIdentityUnverified = false;

/** Call when a new session starts in this page (sign-in). */
export function markOfficeIdentityChanged(): void {
  officeIdentityUnverified = true;
}

export interface SupabaseLoadResult {
  loaded: boolean;
  state?: ReturnType<typeof applyLegalOfficeData>['state'];
}

interface LoadOptions {
  force?: boolean;
  currentState?: AppState;
  /** Background poll: ask the server whether anything changed since the last
   *  full load, and skip the download when nothing did. */
  ifChanged?: boolean;
}

interface LoadResponse {
  clients?: Row[];
  cases?: Row[];
  tasks?: Row[];
  calendar_events?: Row[];
  documents?: Row[];
  payments?: Row[];
  timeline_items?: Row[];
  app_state?: Record<string, unknown> | null;
  /** Fingerprint of the office's data; sent back as ?v= by the next poll. */
  version?: string;
  /** The answer to ?v=<current fingerprint>: nothing changed, no rows sent. */
  unchanged?: boolean;
  /** Who this office is — drives the operator-only feature gate + billing UI. */
  office?: {
    is_operator?: boolean;
    is_admin?: boolean;
    whatsapp_enabled?: boolean;
    tenant_id?: string;
    /** The e-mail the signed-in account registered with. */
    login_email?: string;
    billing?: OfficeBilling;
  };
}

let loading = false;
let loadedOnce = false;

// The data fingerprint from the last full load. The 30-second poll sends it, and
// the server answers "unchanged" with a few bytes instead of reading and
// sending the whole office (which cost it more CPU time than its plan allows,
// 120 times an hour). A full load still happens at least every 10 minutes.
let loadVersion = '';
let lastFullLoadAt = 0;
const FULL_RELOAD_MS = 10 * 60 * 1000;

/** Make the next poll a full load (its result was not applied to the screen). */
export function legalOfficeForgetLoadVersion(): void {
  loadVersion = '';
}

// What the server holds, as the exact rows a save would send: table ->
// source_id -> row JSON. A save sends only rows that differ from this. It used
// to send EVERY row of the office on every edit — hundreds of upserts for one
// changed task, and stale copies written over rows another device or the
// document pipeline had just updated. null = not known yet -> send everything.
let syncedRows: Record<string, Map<string, string>> | null = null;

export async function legalOfficeLoadFromSupabaseV88(
  options: LoadOptions = {},
): Promise<SupabaseLoadResult> {
  if (loading) return { loaded: true };
  // In-memory guard: skip if we've already loaded within this page session
  // (avoids re-fetching on every React re-render). Cloudflare is the source of
  // truth, so every fresh page load pulls the latest rows from there.
  if (!options.force && loadedOnce) return { loaded: true };
  loading = true;
  try {
    const res = portalToken
      ? await fetch(
          WORKER_URL + '/api/portal-context?t=' + encodeURIComponent(portalToken),
          { cache: 'no-store' },
        )
      : await fetch(
          WORKER_URL +
            '/api/load' +
            (options.ifChanged && loadVersion && Date.now() - lastFullLoadAt < FULL_RELOAD_MS
              ? '?v=' + encodeURIComponent(loadVersion)
              : ''),
          { headers: jsonHeaders(), cache: 'no-store' },
        );
    if (!res.ok) {
      console.warn('[LegalOffice Cloudflare load] failed', res.status, await res.text());
      return { loaded: false };
    }
    const data = (await res.json()) as LoadResponse;
    if (data.unchanged) return { loaded: true };
    if (!portalToken) {
      loadVersion = String(data.version || '');
      lastFullLoadAt = Date.now();
    }
    if (portalToken) {
      portalOffice =
        ((data.office as { contact?: PortalOfficeContact } | undefined)?.contact) || null;
    }

    // Record whether this is the operator office, so the UI can hide the
    // features that run on the operator's single shared infrastructure.
    // Only when the Worker actually answered: a Worker deployed before this
    // field existed omits it, and treating that silence as "not the operator"
    // would strip the operator's own portal tab.
    if (data.office) {
      // WHOSE data is cached in this browser? The localStorage dataset is not
      // namespaced per office, so anything left behind — a previous office
      // signed in here, or an older version of this app — renders for whoever
      // logs in next. Stamp the cache with its owner and wipe it the moment the
      // owner changes, BEFORE any of it can be shown or saved up as this
      // office's data.
      const tenantId = String(data.office.tenant_id || '');
      // The portal never touches the office cache (it doesn't use it).
      if (tenantId && !portalToken) {
        let cachedOwner = '';
        try {
          cachedOwner = window.localStorage.getItem(OFFICE_DATA_OWNER_KEY) || '';
        } catch {
          cachedOwner = '';
        }
        if (cachedOwner !== tenantId) {
          // A DIFFERENT office was here before (not merely an unmarked browser):
          // remove everything of it, not only the case data.
          const otherOffice = !!cachedOwner;
          if (otherOffice) clearPreviousOfficeFromLocalStorage();
          else clearOfficeDataFromLocalStorage();
          let marked = false;
          try {
            window.localStorage.setItem(OFFICE_DATA_OWNER_KEY, tenantId);
            marked = window.localStorage.getItem(OFFICE_DATA_OWNER_KEY) === tenantId;
          } catch {
            /* ignore */
          }
          // Parts of the previous office are also held in the running page (the
          // deletions waiting to be sent, its name, its bot conversations).
          // Start the page again so none of it survives. Only when the new
          // owner was recorded — otherwise this would repeat on every load.
          if (otherOffice && marked) {
            window.location.reload();
            return { loaded: false };
          }
        }
        // Calendar entries deleted on this device: make sure the server knows
        // (at most once a day). Only here, after the owner check — sent earlier,
        // a previous office's list would reach this office's server.
        void syncDismissedEventsToServer();
      }
      // The server answered for this session and the browser's data was checked
      // against it — saving is safe again.
      officeIdentityUnverified = false;
      // The office's own flags (operator, admin, WhatsApp, billing) are not the
      // portal's to set — opening a client link on an office device must not
      // overwrite them.
      if (!portalToken) {
        setOperatorOffice(!!data.office.is_operator);
        setAdminUser(!!data.office.is_admin);
        setLoginEmail(data.office.login_email || '');
        setWhatsAppEnabled(!!data.office.whatsapp_enabled || !!data.office.is_operator);
        // Subscription standing, for the trial watermark. Cache only — the Worker
        // enforces; this just explains.
        if (data.office.is_operator || !data.office.billing) {
          // The operator is never billed, so it must never hold a billing state
          // at all — and a response that carries no billing must CLEAR what is
          // cached rather than leave it. Otherwise a value picked up once (from
          // an older deploy, or from a different office signed in on this same
          // browser) would outlive its truth and mark the app forever.
          clearOfficeBilling();
        } else {
          setOfficeBilling(data.office.billing);
        }
      }
    }

    const clientRows = data.clients ?? [];
    const caseRows = data.cases ?? [];
    const taskRows = data.tasks ?? [];
    const eventRows = data.calendar_events ?? [];
    const docRows = data.documents ?? [];
    const paymentRows = data.payments ?? [];
    const timelineRows = data.timeline_items ?? [];

    const loadedClients = clientRows
      .map(normalizeClient)
      .filter((x) => x.id && (x.name || x.phone || x.idNumber));
    const clientByUuid: Record<string, string> = {};
    loadedClients.forEach((c) => {
      if (c.supabaseId) clientByUuid[c.supabaseId] = c.id;
    });

    const loadedCases = caseRows
      .map((r) => normalizeCase(r, clientByUuid))
      .filter((x) => x.id && (x.clientId || x.caseNumber || x.title));
    const caseByUuid: Record<string, string> = {};
    const caseBySource: Record<string, Case> = {};
    loadedCases.forEach((c) => {
      if (c.supabaseId) caseByUuid[c.supabaseId] = c.id;
      caseBySource[c.id] = c;
    });

    const loadedTasks = taskRows
      .map((r) => normalizeTask(r, clientByUuid, caseByUuid, caseBySource))
      .filter((x) => x.id && x.title);
    // Filter out events the user manually deleted. AI-imported events (make.com
    // hearings, app auto-import reminders) can otherwise resurrect — a D1 row
    // that outlived a delete/poll race, or a make.com re-import — so a deleted
    // hearing reappears. The persisted tombstone keeps them gone. See
    // lib/dismissedEvents.ts.
    const dismissedEventIds = loadDismissedEventIds();
    const loadedEvents = eventRows
      .map((r) => normalizeEvent(r, clientByUuid, caseByUuid, caseBySource))
      .filter((x): x is CalendarEvent => x !== null)
      .filter((e) => !dismissedEventIds.has(String(e.id)));
    const loadedDocs = docRows
      .map((r) => normalizeDocument(r, clientByUuid, caseByUuid, caseBySource))
      .filter((x) => x.id && (x.title || x.fileName));
    const loadedFinances = paymentRows
      .map((r) => normalizeFinance(r, clientByUuid, caseByUuid, caseBySource))
      .filter((x): x is Finance => x !== null);

    const loadedTimeline: TimelineItem[] = timelineRows
      .map((r) => {
        const caseId =
          String(first(r, ['case_source_id', 'caseId'], '')) ||
          caseByUuid[String(first(r, ['case_id'], ''))] ||
          '';
        const id = String(first(r, ['source_id', 'id'], ''));
        return {
          id: id || 'TL-' + Date.now(),
          caseId,
          type: String(first(r, ['type', 'item_type'], 'note')),
          title: String(first(r, ['title', 'name', 'subject'], '')),
          titleAr: String(first(r, ['title_ar', 'titleAr', 'title'], '')),
          date: String(first(r, ['date', 'created_at'], new Date().toISOString())).slice(0, 10),
          description: String(first(r, ['description', 'notes'], '')),
          descriptionAr: String(first(r, ['description_ar', 'descriptionAr', 'description', 'notes'], '')),
        };
      })
      .filter((x) => isNonEmpty(x.caseId) && isNonEmpty(x.title));

    const total =
      loadedClients.length +
      loadedCases.length +
      loadedTasks.length +
      loadedEvents.length +
      loadedDocs.length +
      loadedFinances.length +
      loadedTimeline.length;

    if (total === 0) {
      const candidate = data.app_state;
      if (
        candidate &&
        typeof candidate === 'object' &&
        (Array.isArray((candidate as { clients?: unknown[] }).clients) ||
          Array.isArray((candidate as { cases?: unknown[] }).cases))
      ) {
        const applied = applyLegalOfficeData(candidate as never);
        if (options.currentState) {
          persistCurrentDataToLocalStorage({ ...options.currentState, ...applied.state });
        }
        loadedOnce = true;
        return { loaded: true, state: applied.state };
      }
      // A BRAND-NEW office genuinely has zero rows, and that is an answer, not a
      // failure — every failure path above already returned before this point,
      // so reaching here means the server responded OK and said "nothing".
      //
      // This used to `return { loaded: false }`, leaving whatever was cached in
      // the browser on screen. For a single-office app that was a safety net
      // against wiping real data on a bad response; for a multi-tenant one it
      // meant a clean office displayed someone else's clients and cases. The
      // server is the source of truth, so an empty office renders empty.
      clearOfficeDataFromLocalStorage();
      const empty = applyLegalOfficeData({
        clients: [],
        cases: [],
        tasks: [],
        events: [],
        documents: [],
        payments: [],
        timeline: [],
      });
      if (options.currentState) {
        persistCurrentDataToLocalStorage({ ...options.currentState, ...empty.state });
      }
      loadedOnce = true;
      return { loaded: true, state: empty.state };
    }

    const applied = applyLegalOfficeData({
      clients: loadedClients,
      cases: loadedCases,
      tasks: loadedTasks,
      events: loadedEvents,
      documents: loadedDocs,
      finances: loadedFinances,
      payments: loadedFinances,
      timeline: loadedTimeline,
    });
    if (options.currentState) {
      persistCurrentDataToLocalStorage({ ...options.currentState, ...applied.state });
    }
    loadedOnce = true;
    console.log('[LegalOffice Cloudflare load] loaded rows', {
      clients: loadedClients.length,
      cases: loadedCases.length,
      tasks: loadedTasks.length,
      events: loadedEvents.length,
      documents: loadedDocs.length,
      finances: loadedFinances.length,
      timeline: loadedTimeline.length,
    });
    if (!portalToken) {
      const st = applied.state as Partial<SupabaseSaveInput>;
      syncedRows = {};
      for (const [table, rows] of Object.entries(
        saveRows({
          clients: st.clients || [],
          casesArr: st.casesArr || [],
          tasksArr: st.tasksArr || [],
          eventsList: st.eventsList || [],
          documentsArr: st.documentsArr || [],
          finances: st.finances || [],
          timelineItems: st.timelineItems || [],
        }),
      )) {
        syncedRows[table] = new Map(rows.map((r) => [String(r.source_id), JSON.stringify(r)]));
      }
    }
    return { loaded: true, state: applied.state };
  } catch (e) {
    // A transient network failure (laptop sleep/wake, worker cold start, brief
    // connectivity drop) surfaces as `TypeError: Failed to fetch`. The poll loop
    // recovers on its next tick and no data is lost, so log it at warn level —
    // matching the !res.ok case above — instead of error. Next.js's dev overlay
    // escalates any console.error into a full-screen modal, which is misleading
    // for a self-recovering background poll. Genuine errors still log as error.
    const isTransientNetwork =
      e instanceof TypeError && /failed to fetch|networkerror|load failed/i.test(e.message);
    if (isTransientNetwork) {
      console.warn('[LegalOffice Cloudflare load] transient network error, will retry on next poll', e);
    } else {
      console.error('[LegalOffice Cloudflare load] failed', e);
    }
    return { loaded: false };
  } finally {
    loading = false;
  }
}

// ---- Live save (one POST /api/save) ---------------------------------------
// Mirrors how the loader reads: writes back into the same columns the
// normalize* functions read from, keyed on (user_id, source_id) so the
// Worker's ON CONFLICT upsert resolves.

function emptyToNull(v: string | undefined | null): string | null {
  const s = (v ?? '').toString();
  return s.length ? s : null;
}

function clientToRow(c: Client): Record<string, unknown> {
  return {
    source_id: c.id,
    full_name: emptyToNull(c.name),
    full_name_ar: emptyToNull(c.nameAr),
    phone: emptyToNull(c.phone),
    email: emptyToNull(c.email),
    id_number: emptyToNull(c.idNumber),
    address: emptyToNull(c.address),
    address_ar: emptyToNull(c.addressAr),
    notes: emptyToNull(c.notes),
    notes_ar: emptyToNull(c.notesAr),
    photo_url: emptyToNull(c.photoUrl),
  };
}

function caseToRow(c: Case): Record<string, unknown> {
  return {
    source_id: c.id,
    client_source_id: emptyToNull(c.clientId),
    case_number: emptyToNull(c.caseNumber),
    title: emptyToNull(c.title),
    title_ar: emptyToNull(c.titleAr),
    status: c.status || 'active',
    description: emptyToNull(c.description),
    description_ar: emptyToNull(c.descriptionAr),
    court: emptyToNull(c.court),
    court_ar: emptyToNull(c.courtAr),
    agreed_fee: typeof c.agreedFee === 'number' ? c.agreedFee : 0,
    last_hearing: emptyToNull(c.lastHearing),
  };
}

function taskToRow(t: Task): Record<string, unknown> {
  return {
    source_id: t.id,
    case_source_id: emptyToNull(t.caseId),
    client_source_id: emptyToNull(t.clientId),
    title: t.title || '',
    due_date: emptyToNull(t.dueDate),
    status: t.status || 'open',
    priority: t.priority || 'normal',
    notes: emptyToNull(t.notes),
    done_at: emptyToNull(t.doneAt),
  };
}

function eventToRow(e: CalendarEvent): Record<string, unknown> {
  return {
    source_id: e.id,
    case_source_id: emptyToNull(e.caseId ?? e.case_source_id),
    client_source_id: emptyToNull(e.clientId ?? e.client_source_id),
    title: emptyToNull(e.title),
    title_ar: emptyToNull(e.titleAr),
    date_time: emptyToNull(e.dateTime),
    description: emptyToNull(e.description),
    description_ar: emptyToNull(e.descriptionAr),
    type: (e.type || 'hearingMeeting') + (e.postponed ? POSTPONED_SUFFIX : ''),
  };
}

function docToRow(d: DocumentRecord): Record<string, unknown> {
  return {
    source_id: d.id,
    case_source_id: emptyToNull(d.caseId),
    client_source_id: emptyToNull(d.clientId),
    title: emptyToNull(d.title),
    title_ar: emptyToNull(d.titleAr),
    description: emptyToNull(d.description),
    description_ar: emptyToNull(d.descriptionAr),
    file_name: emptyToNull(d.fileName),
    relative_path: emptyToNull(d.relativePath),
    date: emptyToNull(d.date),
    // Only WRITE a summary when this client actually has one. Sending `null`
    // (emptyToNull) would make the Worker upsert null-out an existing cached
    // summary just because this browser loaded the doc before the summary was
    // fetched. `undefined` is dropped from the JSON, so the column is left
    // untouched — the summary is only ever set, never wiped, by a save.
    summary_he: d.summaryHe || undefined,
    summary_ar: d.summaryAr || undefined,
  };
}

function financeToRow(f: Finance): Record<string, unknown> {
  return {
    source_id: f.id,
    case_source_id: emptyToNull(f.caseId),
    date: emptyToNull(f.date),
    amount: typeof f.amount === 'number' ? f.amount : 0,
    type: f.type || 'payment',
    description: emptyToNull(f.description),
    description_ar: emptyToNull(f.descriptionAr),
  };
}

function timelineToRow(t: TimelineItem): Record<string, unknown> {
  return {
    source_id: t.id,
    case_source_id: emptyToNull(t.caseId),
    type: t.type || 'note',
    title: emptyToNull(t.title),
    title_ar: emptyToNull(t.titleAr),
    date: emptyToNull(t.date),
    description: emptyToNull(t.description),
    description_ar: emptyToNull(t.descriptionAr),
  };
}

export interface SupabaseSaveInput {
  clients: Client[];
  casesArr: Case[];
  tasksArr: Task[];
  eventsList: CalendarEvent[];
  documentsArr: DocumentRecord[];
  finances: Finance[];
  timelineItems: TimelineItem[];
  /** source_ids the user deleted locally, keyed by backend table
   *  (clients / cases / tasks / calendar_events / documents / payments /
   *  timeline_items). The Worker deletes exactly these rows — an upsert alone
   *  can only add/update, so without this a deleted record lingers in D1 and
   *  reappears on the next load. Precise (never a full diff/replace), so a row
   *  make.com just added is never touched. */
  deletions?: Record<string, string[]>;
}

/** The rows a save writes, per backend table. */
function saveRows(s: Omit<SupabaseSaveInput, 'deletions'>): Record<string, Record<string, unknown>[]> {
  return {
    clients: s.clients.filter((x) => x.id).map(clientToRow),
    cases: s.casesArr.filter((x) => x.id).map(caseToRow),
    tasks: s.tasksArr.filter((x) => x.id).map(taskToRow),
    calendar_events: s.eventsList.filter((x) => x.id).map(eventToRow),
    documents: s.documentsArr.filter((x) => x.id).map(docToRow),
    payments: s.finances.filter((x) => x.id).map(financeToRow),
    timeline_items: s.timelineItems.filter((x) => x.id).map(timelineToRow),
  };
}

// Returns true only when the backend confirmed the save (HTTP 2xx). Callers use
// this to decide whether it's safe to clear the un-synced/dirty markers — a
// failed save must keep them set so the edit is retried, not silently dropped.
export async function legalOfficeSaveToSupabase(s: SupabaseSaveInput): Promise<boolean> {
  // A client's portal is read-only: never write anything back.
  if (portalToken) return true;
  // Just signed in, and the server has not yet said which office this is: do
  // not send what the page holds (see officeIdentityUnverified). Reported as
  // "not saved", so the caller keeps its marks and tries again.
  if (officeIdentityUnverified) return false;
  const hasDeletions =
    !!s.deletions && Object.values(s.deletions).some((a) => Array.isArray(a) && a.length > 0);
  // Only the rows that differ from what the server already holds (syncedRows).
  const body: Record<string, unknown> = {};
  const sent: Array<[string, string, string]> = [];
  for (const [table, rows] of Object.entries(saveRows(s))) {
    const known = syncedRows ? syncedRows[table] : undefined;
    const changed: Record<string, unknown>[] = [];
    for (const r of rows) {
      const id = String(r.source_id);
      const text = JSON.stringify(r);
      if (known && known.get(id) === text) continue;
      changed.push(r);
      sent.push([table, id, text]);
    }
    body[table] = changed;
  }
  // Nothing differs and nothing was deleted: the server is already up to date.
  if (!sent.length && !hasDeletions) return true;
  // Only present when there is something to delete — `undefined` is dropped
  // from the JSON so an ordinary save never carries an empty deletions block.
  body.deletions = hasDeletions ? s.deletions : undefined;
  try {
    const res = await fetch(WORKER_URL + '/api/save', {
      method: 'POST',
      headers: jsonHeaders(),
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      // 402 = the subscription lapsed. Returning false keeps the edit marked
      // un-synced (so nothing is lost and it retries), and flipping the cached
      // billing state makes the read-only banner appear immediately instead of
      // leaving the office typing into a screen the server is refusing.
      if (res.status === 402) markBillingBlocked();
      console.warn('[LegalOffice Cloudflare save] failed', res.status, await res.text());
      return false;
    }
    if (syncedRows) {
      for (const [table, id, text] of sent) {
        (syncedRows[table] ||= new Map()).set(id, text);
      }
    }
    return true;
  } catch (e) {
    console.warn('[LegalOffice Cloudflare save] error', e);
    return false;
  }
}

// ---- Client photo upload (POST /api/upload-photo) -------------------------
// Returns the public URL of the uploaded photo, or null on failure (callers
// fall back to a data URL preview).

export async function uploadClientPhotoToStorage(
  file: File,
  clientId: string,
): Promise<string | null> {
  const form = new FormData();
  form.append('file', file);
  form.append('clientId', clientId);
  try {
    const res = await fetch(WORKER_URL + '/api/upload-photo', {
      method: 'POST',
      // NOTE: no Content-Type header — the browser sets the multipart boundary.
      headers: authHeader(),
      body: form,
    });
    if (!res.ok) {
      console.warn('[LegalOffice Cloudflare storage] photo upload failed', res.status, await res.text());
      return null;
    }
    const data = (await res.json()) as { url?: string };
    return data.url || null;
  } catch (e) {
    console.warn('[LegalOffice Cloudflare storage] photo upload error', e);
    return null;
  }
}

// ---- Word / PowerPoint → PDF (POST /api/convert-to-pdf) -------------------
// For the annexes program, which runs in the browser and cannot convert Office
// documents itself. The Worker has Dropbox render the PDF. Available only to
// the office whose documents live in Dropbox; `unavailable` tells the caller
// to ask the user to save the document as PDF instead.

export type ConvertToPdfResult =
  | { ok: true; pdf: Blob }
  | { ok: false; reason: 'unavailable' | 'too_large' | 'failed' };

export async function convertToPdfViaWorker(file: File): Promise<ConvertToPdfResult> {
  if (!WORKER_URL) return { ok: false, reason: 'unavailable' };
  try {
    const res = await fetch(
      WORKER_URL + '/api/convert-to-pdf?' + new URLSearchParams({ name: file.name }).toString(),
      {
        method: 'POST',
        headers: { ...authHeader(), 'Content-Type': 'application/octet-stream' },
        body: file,
      },
    );
    if (res.ok) return { ok: true, pdf: await res.blob() };
    // 404: a Worker that predates this route
    if (res.status === 501 || res.status === 415 || res.status === 404) {
      return { ok: false, reason: 'unavailable' };
    }
    if (res.status === 413) return { ok: false, reason: 'too_large' };
    console.warn('[LegalOffice] convert to PDF failed', res.status, await res.text().catch(() => ''));
    return { ok: false, reason: 'failed' };
  } catch (e) {
    console.warn('[LegalOffice] convert to PDF error', e);
    return { ok: false, reason: 'failed' };
  }
}

// ---- Remote document upload (POST /api/document) --------------------------
// Upload a filing document THROUGH the Worker into the office's canonical
// Dropbox — the same tree make.com scans and that GET /api/document reads back.
// Used by remote devices (phones/laptops) so an upload never depends on the
// device having connected its own Dropbox: the Worker holds the office's single
// server-side credentials, exactly like the download proxy. The client builds
// the SAME filing-relative path the local/desktop save uses so the two backends
// stay identical; the Worker returns the actual stored path (an autorename is
// reflected) to persist on the record.

export type WorkerDocumentUploadResult =
  | { ok: true; relativePath: string }
  | { ok: false; error: string };

export async function uploadDocumentViaWorker(
  file: File,
  opts: {
    client?: Client | null;
    caseObj?: Case | null;
    lang?: Lang;
    /** Running document id (e.g. "DOC-001") appended before the extension. */
    docId?: string;
  } = {},
): Promise<WorkerDocumentUploadResult> {
  if (!WORKER_URL) {
    return { ok: false, error: 'Worker URL not configured (NEXT_PUBLIC_WORKER_URL).' };
  }
  const segments = filingFolderSegments(opts.client, opts.caseObj, opts.lang ?? 'he');
  const filename = filingFileName(opts.client, opts.caseObj, file.name, opts.docId);
  // Filing-RELATIVE path (no base folder) — the Worker nests it under the
  // office's DROPBOX_BASE_FOLDER, guarding the doubled-"Clients" case itself.
  const relPath = `${FILING_ROOT}/${segments.join('/')}/${filename}`;

  // The file goes as the RAW request body; the path and the ids (for the
  // server's automatic summary + reply draft) ride in the query string. A
  // multipart form made the Worker parse the whole file, which could run past
  // its CPU limit on a large PDF and surface here only as "Failed to fetch".
  const q = new URLSearchParams({ path: relPath });
  if (opts.docId) q.set('docId', opts.docId);
  if (opts.caseObj?.id) q.set('caseId', String(opts.caseObj.id));
  if (opts.client?.id) q.set('clientId', String(opts.client.id));

  // A dropped connection ("Failed to fetch"), a rate limit or a server error is
  // usually momentary: try again before telling the lawyer. Safe to repeat —
  // Dropbox leaves an identical file at the same path as it is (no second copy).
  const WAITS_MS = [0, 1500, 4000];
  let lastError = 'unknown error';
  for (let attempt = 0; attempt < WAITS_MS.length; attempt++) {
    if (WAITS_MS[attempt]) await new Promise((r) => setTimeout(r, WAITS_MS[attempt]));
    try {
      const res = await fetch(WORKER_URL + '/api/document?' + q.toString(), {
        method: 'POST',
        headers: { ...authHeader(), 'Content-Type': 'application/octet-stream' },
        body: file,
      });
      if (!res.ok) {
        const detail = await res.text().catch(() => '');
        console.warn('[LegalOffice Cloudflare storage] document upload failed', res.status, detail);
        lastError = `Worker upload failed (${res.status}): ${detail || 'unknown error'}`;
        // A request the server understood and refused will be refused again.
        if (res.status < 500 && res.status !== 429 && res.status !== 408) break;
        continue;
      }
      const data = (await res.json()) as { ok?: boolean; path?: string; error?: string };
      if (!data.ok || !data.path) {
        lastError = data.error || 'Worker returned no path.';
        break;
      }
      return { ok: true, relativePath: data.path };
    } catch (e) {
      console.warn('[LegalOffice Cloudflare storage] document upload error', attempt + 1, e);
      lastError = e instanceof Error ? e.message : String(e);
    }
  }
  return { ok: false, error: lastError };
}
