'use client';

import { officeMarkup } from '@/lib/contentClass';
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import {
  Bot,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  FileText,
  FolderOpen,
  Lock,
  MessageCircle,
  Mic,
  Paperclip,
  Search,
  Send,
  ShieldCheck,
  User,
  Users,
  WalletCards,
} from 'lucide-react';
import { useAppState } from '@/hooks/useAppState';
import { useFitToScreen } from '@/hooks/useFitToScreen';
import { useModalStack } from '@/hooks/useModalStack';
import { WhatsAppConnectModal } from '@/components/WhatsAppConnectModal';
import { useT } from '@/hooks/useT';
import {
  clientDisplayName,
  findClientByPhone,
  normalizePhoneForLinks,
  whatsappWindowClosedText,
} from '@/lib/clients';
import { downloadFilingDocument, openDocumentFromLegalOfficeFolder } from '@/lib/disk';
import {
  dropboxPathForRelative,
  dropboxRawUrl,
  getDropboxTemporaryLink,
  isDropboxConfigured,
} from '@/lib/dropbox';
import {
  addPortalBotHistory,
  caseStatusSummary,
  downloadedDocIdsForClient,
  isCaseStatusQuestion,
  isDocumentQuestion,
  loadPortalBotHistory,
  portalAccessText,
  portalBotAnswer,
  portalBotQuickQuestion,
  portalBotText,
  portalClientMatchesCredentials,
  portalHistoryForClient,
  recordPortalBotDownload,
  seedPortalBotHistoryDemo,
  type PortalBotHistoryItem,
} from '@/lib/portal';
import { useBotHistoryPull, useBotHistoryVersion } from '@/lib/botHistorySync';
import { caseName } from '@/lib/cases';
import { formatDMY, formatHM } from '@/lib/dates';
import { isOperatorOffice, officeAuthHeader } from '@/lib/officeToken';
import { getPortalOffice, getPortalToken } from '@/lib/cloudflare';
import { useWhatsAppEnabled } from '@/hooks/useIsOperatorOffice';
import { useBackHandler } from '@/hooks/useBackHandler';
import {
  financeCaseBalance,
  financePaidItemsForCase,
  paymentTypeLabel,
} from '@/lib/finance';
import { langDir, localeFor, pick, t as translate } from '@/lib/translations';
import type { Case, Client, DocumentRecord, Lang } from '@/types';
import { MainScreenBackButton } from '../MainScreenBackButton';
import { AddPaymentModal } from '../AddPaymentModal';
import { CaseDetail } from '../CaseDetail';
import { CaseDocumentsModal } from '../CaseDocumentsModal';
import { ClientDetail } from '../ClientDetail';
import { DocumentPreviewModal } from '../DocumentPreviewModal';
import { Modal } from '../Modal';
import { NewEventModal } from '../NewEventModal';
import { TaskModal } from '../TaskModal';

/**
 * Modern client-communication ("portal") screen. Uses Tailwind utilities,
 * scoped via the .modern-portal-root wrapper (see tailwind.config.ts).
 * Lucide-react for icons (no conflict with the rest of the app, which uses
 * Font Awesome).
 *
 * Mounted from ScreenRouter for the "portal" tab.
 */

type ClientCaseSummary = {
  id: string;
  caseNumber: string;
  title: string;
};

type ClientRow = {
  id: string;
  name: string;
  caseNo: string;
  caseType: string;
  cases: ClientCaseSummary[];
  /** When the chat is opened by clicking a case-chip on the hub list,
   * this carries the picked case so the chat screen's "select case →
   * new document" flow can pre-select it instead of starting empty. */
  initialCaseId?: string;
  time: string;
  /** Incoming WhatsApp messages neither answered nor opened (the badge). */
  unread: number;
  /** The client is still waiting for an office reply (ordering + green dot). */
  waiting?: boolean;
  avatar: string;
  /** 'online' = the client is waiting for a reply (drives the green dot). */
  status: 'online' | 'offline';
  /** Last WhatsApp message, ms (0 = never wrote). Used for ordering. */
  lastTs?: number;
  /** Digits of the client's phone, for search. */
  phoneDigits?: string;
  /** The WhatsApp number itself (972…) — set on a sender who is not a client
   *  in the system, so the chat can still be opened and answered. */
  phone?: string;
  unknownSender?: boolean;
  /** The sender's own last message (the "not clients" list shows it). */
  lastText?: string;
};

/** One row of GET /api/whatsapp-summary. */
type WhatsAppPhoneSummary = {
  phone: string;
  last_ts: number | null;
  unanswered: number | null;
  /** Unanswered AND arrived after the chat was last opened. */
  unseen?: number | null;
  waiting_since: number | null;
  /** The sender's own last message: when, and its text. */
  last_in_ts?: number | null;
  last_in_text?: string | null;
};

/** Hub time label: today -> HH:MM, yesterday -> "אתמול", else DD/MM. */
function hubTimeLabel(ts: number, lang: Lang): string {
  if (!ts) return '';
  const d = new Date(ts);
  const now = new Date();
  const day = (x: Date) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const diffDays = Math.round((day(now) - day(d)) / 86400000);
  if (diffDays === 0) {
    return d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false });
  }
  if (diffDays === 1) return pick(lang, 'אתמול', 'أمس', 'Yesterday');
  return String(d.getDate()).padStart(2, '0') + '/' + String(d.getMonth() + 1).padStart(2, '0');
}

type Screen =
  | 'chooser'
  | 'hub'
  | 'chat'
  | 'bot'
  | 'lang-choice'
  | 'lawyer-search'
  // Deep-link ("kiosk") screens — used only when a client opens the
  // WhatsApp portal link. 'gate' waits for app data to hydrate and the
  // phone→client match to resolve; 'denied' is the dead-end shown when
  // the number isn't recognized or the client logs out (it never exposes
  // the all-clients hub).
  | 'gate'
  | 'denied';

const cn = (...parts: Array<string | false | null | undefined>): string =>
  parts.filter(Boolean).join(' ');

export default function PortalModern({
  autoLoginPhone,
  deepLink,
}: {
  /** The WhatsApp sender phone to auto-bind to a single client in
   *  deep-link mode. */
  autoLoginPhone?: string;
  /** Forces client-facing "deep-link" (kiosk) mode: skips the
   *  chooser/hub/login flow and locks the user inside their scoped bot,
   *  so the all-clients screens are never reachable. Defaults to true
   *  whenever a phone is supplied. The /portal route sets it explicitly
   *  so a bare visit (no phone) still can't fall through to the hub. */
  deepLink?: boolean;
} = {}) {
  const { lang } = useT();
  return (
    <div className="modern-portal-root" dir={langDir(lang)} style={{ minHeight: '100%' }}>
      <PortalShell autoLoginPhone={autoLoginPhone} deepLink={deepLink} />
    </div>
  );
}

function PortalShell({
  autoLoginPhone,
  deepLink: deepLinkProp,
}: {
  autoLoginPhone?: string;
  deepLink?: boolean;
}) {
  const { state, dispatch } = useAppState();
  const { lang, t } = useT();
  // Deep-link mode: a client opened the WhatsApp portal link. We auto-bind
  // them to their file by phone and lock them inside the bot — the
  // chooser/hub/login screens (which list every client) are never reachable.
  const deepLink = deepLinkProp ?? Boolean(autoLoginPhone);

  // One-shot demo seed: as soon as the app has hydrated and we have at
  // least one client with a case, drop a few sample Q+A pairs into the
  // bot history so the lawyer view has something to read. The seeder
  // bails the moment any saved history exists, so real conversations
  // are never overwritten.
  useEffect(() => {
    if (!state.hydrated) return;
    seedPortalBotHistoryDemo({
      lang,
      clients: state.clients,
      cases: state.casesArr,
      events: state.eventsList,
      timeline: state.timelineItems,
      finances: state.finances,
      documents: state.documentsArr,
      tasks: state.tasksArr,
      t,
    });
    // We intentionally only depend on hydration + client/case counts.
    // The seeder is idempotent so retriggering is safe but wasteful.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.hydrated, state.clients.length, state.casesArr.length]);

  // Real WhatsApp activity per phone (last message, unanswered count). Polled
  // so a new incoming message moves its client to the top. Not in deep-link
  // mode: a client's own browser has no office session.
  const [waSummary, setWaSummary] = useState<Map<string, WhatsAppPhoneSummary>>(new Map());
  useEffect(() => {
    if (deepLink) return;
    let alive = true;
    const load = async () => {
      try {
        const res = await fetch(
          (process.env.NEXT_PUBLIC_WORKER_URL || '') + '/api/whatsapp-summary',
          { headers: officeAuthHeader(), cache: 'no-store' },
        );
        if (!res.ok) return;
        const data = (await res.json()) as { phones?: WhatsAppPhoneSummary[] };
        if (!alive) return;
        const m = new Map<string, WhatsAppPhoneSummary>();
        for (const row of data.phones || []) {
          const key = normalizePhoneForLinks(String(row.phone || ''));
          if (key) m.set(key, row);
        }
        setWaSummary(m);
      } catch {
        /* keep the last good summary */
      }
    };
    void load();
    const id = window.setInterval(load, 20000);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
  }, [deepLink]);

  // EVERY client (old and new). Clients still waiting for a reply come first
  // (newest message first), then the rest by their last conversation, then
  // clients who never wrote, by name.
  const clients = useMemo<ClientRow[]>(() => {
    const rows = state.clients.map((c: Client) => {
      const allCases = state.casesArr.filter((cs) => cs.clientId === c.id);
      // Active cases only — closed/inactive shouldn't appear as chat targets.
      const activeCases = allCases.filter((cs) => cs.status !== 'inactive');
      const displayCases = activeCases.length > 0 ? activeCases : allCases;
      const caseSummaries: ClientCaseSummary[] = displayCases.map((cs) => ({
        id: cs.id,
        caseNumber: cs.caseNumber || cs.id,
        title: cs.title || cs.caseNumber || cs.id,
      }));
      const name = clientDisplayName(c, lang);
      const first = caseSummaries[0];
      return {
        id: c.id,
        name: name || (pick(lang, 'לקוח', 'موكل', 'Client')),
        caseNo: first?.caseNumber || '',
        caseType: first?.title || (pick(lang, 'ללא תיק', 'بدون قضية', 'No case')),
        cases: caseSummaries,
        ...(() => {
          const phoneKey = normalizePhoneForLinks(c.phone);
          const wa = phoneKey ? waSummary.get(phoneKey) : undefined;
          const lastTs = Number(wa?.last_ts) || 0;
          // Badge = not yet answered or opened (same count as the home bell);
          // opening the chat clears it. Ordering still follows "waiting".
          const unread = Number(wa?.unseen) || 0;
          const waiting = (Number(wa?.unanswered) || 0) > 0;
          return {
            time: hubTimeLabel(lastTs, lang),
            unread,
            waiting,
            status: (waiting ? 'online' : 'offline') as ClientRow['status'],
            lastTs,
            phoneDigits: String(c.phone || '').replace(/\D/g, ''),
          };
        })(),
        avatar: (name || '?').trim().charAt(0).toUpperCase(),
      };
    });
    return rows.sort((a, b) => {
      const wa = a.unread > 0 ? 2 : a.waiting ? 1 : 0;
      const wb = b.unread > 0 ? 2 : b.waiting ? 1 : 0;
      if (wa !== wb) return wb - wa; // waiting for a reply first
      const ta = a.lastTs || 0;
      const tb = b.lastTs || 0;
      if (ta !== tb) return tb - ta; // most recent conversation next
      return a.name.localeCompare(b.name, lang);
    });
  }, [state.clients, state.casesArr, lang, waSummary]);

  // The second list of the WhatsApp screen: everyone whose message is neither
  // answered nor opened yet — the same messages the home bell counts. A sender
  // whose number belongs to no client is listed by the number itself (the bell
  // used to count such a message while no row anywhere showed it). Opening the
  // chat marks the messages seen, which takes the sender off this list.
  const pendingWa = useMemo<ClientRow[]>(() => {
    const byPhone = new Map<string, ClientRow>();
    for (const c of state.clients) {
      const key = normalizePhoneForLinks(c.phone);
      const row = key ? clients.find((r) => r.id === c.id) : undefined;
      if (key && row && !byPhone.has(key)) byPhone.set(key, row);
    }
    const out: ClientRow[] = [];
    for (const [key, wa] of waSummary) {
      const unseen = Number(wa.unseen) || 0;
      if (unseen <= 0) continue;
      const known = byPhone.get(key);
      const lastTs = Number(wa.last_ts) || 0;
      if (known) {
        out.push({ ...known, unread: unseen });
        continue;
      }
      const local = key.startsWith('972') ? '0' + key.slice(3) : '+' + key;
      out.push({
        id: 'wa:' + key,
        name: local,
        caseNo: '',
        caseType: pick(lang, 'מספר שאינו רשום כלקוח', 'رقم غير مسجَّل كموكّل', 'Number not registered as a client'),
        cases: [],
        time: hubTimeLabel(lastTs, lang),
        unread: unseen,
        waiting: true,
        avatar: '?',
        status: 'online',
        lastTs,
        phoneDigits: key,
        phone: key,
        unknownSender: true,
      });
    }
    return out.sort((a, b) => (b.lastTs || 0) - (a.lastTs || 0));
  }, [state.clients, clients, waSummary, lang]);

  // The third list: everyone who wrote to the office's WhatsApp from a number
  // that belongs to no client — a possible new client. Unlike the pending list
  // they STAY here after the message was opened, so an inquiry is never lost
  // (it used to vanish from every list the moment it was read).
  const prospectsWa = useMemo<ClientRow[]>(() => {
    const clientPhones = new Set<string>();
    for (const c of state.clients) {
      const key = normalizePhoneForLinks(c.phone);
      if (key) clientPhones.add(key);
    }
    const out: ClientRow[] = [];
    for (const [key, wa] of waSummary) {
      if (clientPhones.has(key)) continue;
      const lastIn = Number(wa.last_in_ts) || 0;
      if (!lastIn) continue; // the office wrote to this number; nobody wrote from it
      const unseen = Number(wa.unseen) || 0;
      const waiting = (Number(wa.unanswered) || 0) > 0;
      const local = key.startsWith('972') ? '0' + key.slice(3) : '+' + key;
      out.push({
        id: 'wa:' + key,
        name: local,
        caseNo: '',
        caseType: pick(lang, 'מספר שאינו רשום כלקוח', 'رقم غير مسجَّل كموكّل', 'Number not registered as a client'),
        cases: [],
        time: hubTimeLabel(lastIn, lang),
        unread: unseen,
        waiting,
        avatar: '?',
        status: waiting ? 'online' : 'offline',
        lastTs: lastIn,
        phoneDigits: key,
        phone: key,
        unknownSender: true,
        lastText: String(wa.last_in_text || '').trim(),
      });
    }
    return out.sort((a, b) => (b.lastTs || 0) - (a.lastTs || 0));
  }, [state.clients, waSummary, lang]);

  const [screen, setScreen] = useState<Screen>(deepLink ? 'gate' : 'chooser');
  const [selectedClient, setSelectedClient] = useState<ClientRow | null>(null);
  // The raw matched client (deep link) — kept so the ClientRow can be rebuilt in
  // whichever language the client picks on the language-choice screen.
  const [matchedClient, setMatchedClient] = useState<Client | null>(null);
  // Why the deep-link 'denied' dead-end is showing: 'unmatched' (phone not
  // recognized) vs 'ended' (the client logged out of their bot session).
  const [deniedReason, setDeniedReason] = useState<'unmatched' | 'ended'>(
    'unmatched',
  );
  // True when the lawyer enters the bot screen directly (bypassing the
  // client-side ID + phone verification). The bot screen then renders in
  // read-only mode so the lawyer can browse the conversation but not send.
  const [lawyerView, setLawyerView] = useState(false);
  // Where the bot screen's back button returns to: 'lawyer-search' when a
  // client was picked from the search list, or 'chat' when the bot was opened
  // from a specific client's WhatsApp conversation.
  const [botReturnScreen, setBotReturnScreen] = useState<Screen>('lawyer-search');

  // Deep-link auto-login: resolve the WhatsApp phone to exactly one client and
  // drop them into their scoped bot. CRUCIAL: wait until client data has
  // actually LOADED before deciding. On a fresh phone, localStorage is empty,
  // so `state.hydrated` flips true with an empty clients list a beat before the
  // worker data lands — deciding then would wrongly show 'denied'. So we hold
  // on the 'gate' spinner until `state.clients` is populated, then match (or,
  // only once data exists, deny an unknown number).
  const autoMatchedRef = useRef(false);
  useEffect(() => {
    if (!deepLink || autoMatchedRef.current) return;
    if (!state.clients.length) return; // data not loaded yet → keep waiting
    const matched = findClientByPhone(state.clients, autoLoginPhone);
    autoMatchedRef.current = true;
    if (!matched) {
      setDeniedReason('unmatched');
      setScreen('denied');
      return;
    }
    setMatchedClient(matched);
    setSelectedClient(buildClientRow(matched, lang));
    setLawyerView(false);
    // Ask the client which language to converse in BEFORE opening the bot; the
    // bot then answers in the chosen language.
    setScreen('lang-choice');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deepLink, autoLoginPhone, state.clients, state.casesArr, lang]);

  // Build the bot's ClientRow directly from the matched client (so we don't
  // depend on the 30-row hub slice) in a given language — rebuilt when the
  // client picks a language, so the name/case labels match their choice.
  function buildClientRow(matched: Client, lng: Lang): ClientRow {
    const allCases = state.casesArr.filter((cs) => cs.clientId === matched.id);
    const activeCases = allCases.filter((cs) => cs.status !== 'inactive');
    const displayCases = activeCases.length > 0 ? activeCases : allCases;
    const caseSummaries: ClientCaseSummary[] = displayCases.map((cs) => ({
      id: cs.id,
      caseNumber: cs.caseNumber || cs.id,
      title: cs.title || cs.caseNumber || cs.id,
    }));
    const name = clientDisplayName(matched, lng);
    return {
      id: matched.id,
      name: name || (pick(lng, 'לקוח', 'موكل', 'Client')),
      caseNo: caseSummaries[0]?.caseNumber || '',
      caseType: caseSummaries[0]?.title || (pick(lng, 'ללא תיק', 'بدون قضية', 'No case')),
      cases: caseSummaries,
      time: '',
      unread: 0,
      avatar: (name || '?').trim().charAt(0).toUpperCase(),
      status: 'online',
    };
  }

  // Client picked a conversation language on the language-choice screen → set
  // it app-wide, rebuild their row in that language, and open the bot.
  const chooseLangAndStart = (chosen: 'he' | 'ar') => {
    dispatch({ type: 'SET_LANG', lang: chosen });
    if (matchedClient) setSelectedClient(buildClientRow(matchedClient, chosen));
    setScreen('bot');
  };

  // Safety net: if data never loads (network/CORS/token failure), don't spin
  // forever — fall back to the 'denied' dead-end after a grace period.
  useEffect(() => {
    if (!deepLink) return;
    const id = window.setTimeout(() => {
      if (!autoMatchedRef.current) {
        autoMatchedRef.current = true;
        setDeniedReason('unmatched');
        setScreen('denied');
      }
    }, 20000);
    return () => window.clearTimeout(id);
  }, [deepLink]);

  // Pin the bot-chat header on the client's phone. The sticky header only
  // stays put when the two portal wrappers are `overflow: visible`; the CSS
  // that grants this is scoped with `:has(.modern-portal-bot-chat)`, which
  // some in-app / older mobile browsers (how clients open the WhatsApp link)
  // don't support — there the wrappers keep `overflow: hidden`, break
  // `position: sticky`, and the header scrolls away (while it stays pinned in
  // the office's modern desktop browser). Toggling a plain body class gives
  // the same override with NO :has() dependency, so it also works there.
  useEffect(() => {
    const active = screen === 'bot';
    document.body.classList.toggle('portal-bot-chat-open', active);
    return () => document.body.classList.remove('portal-bot-chat-open');
  }, [screen]);

  // The phone's BACK inside the communication screen = each step's own back
  // button (hub → chooser, chat → hub, bot → where it was opened from, the
  // bot search → chooser). Not in a client's deep-link session: there BACK
  // simply leaves, rather than logging the client out.
  const backTarget: Screen | null = deepLink
    ? null
    : screen === 'hub' || screen === 'lawyer-search'
      ? 'chooser'
      : screen === 'chat'
        ? 'hub'
        : screen === 'bot'
          ? botReturnScreen
          : null;
  useBackHandler(backTarget !== null, () => {
    if (backTarget) setScreen(backTarget);
  });

  const openChat = (client: ClientRow, caseId?: string) => {
    // If a specific case chip was clicked, surface that case's number/title
    // in the chat header AND pre-seed `initialCaseId` so the chat screen's
    // "select case → new document" chain skips the redundant first picker.
    const pickedCase =
      caseId != null ? client.cases.find((cs) => cs.id === caseId) : undefined;
    const focused: ClientRow = pickedCase
      ? {
          ...client,
          caseNo: pickedCase.caseNumber,
          caseType: pickedCase.title,
          initialCaseId: pickedCase.id,
        }
      : client;
    setSelectedClient(focused);
    setScreen('chat');
    // The chat screen marks this client's messages read on the server; clear
    // the badge now rather than on the next summary poll.
    const key = normalizePhoneForLinks(
      String(state.clients.find((c) => c.id === client.id)?.phone || client.phone || ''),
    );
    if (key && waSummary.get(key)?.unseen) {
      setWaSummary((prev) => {
        const next = new Map(prev);
        const row = next.get(key);
        if (row) next.set(key, { ...row, unseen: 0 });
        return next;
      });
    }
  };

  return (
    <div className="tw-bg-[#FDFBF5] tw-text-slate-900 tw-min-h-full">
      {screen === 'chooser' && (
        <ChooserScreen
          onPickWhatsApp={() => {
            setScreen('hub');
          }}
          onPickBot={() => {
            // Bot → straight into the lawyer's "search client bot
            // conversations" screen. The old bot hub is removed.
            setLawyerView(true);
            setSelectedClient(null);
            setScreen('lawyer-search');
          }}
          lang={lang}
        />
      )}
      {screen === 'hub' && (
        <HubScreen
          clients={clients}
          pending={pendingWa}
          prospects={prospectsWa}
          onOpenChat={openChat}
          onBack={() => setScreen('chooser')}
          lang={lang}
        />
      )}
      {screen === 'chat' && selectedClient && (
        <ClientChatScreen
          client={selectedClient}
          onBack={() => setScreen('hub')}
          onOpenBotLogin={() => {
            // Jump straight into THIS client's bot — no secure-login screen.
            // `selectedClient` is already the chat's client.
            setLawyerView(false);
            setBotReturnScreen('chat');
            setScreen('bot');
          }}
          lang={lang}
        />
      )}
      {screen === 'lawyer-search' && (
        <LawyerSearchScreen
          clients={clients}
          onPick={(c) => {
            setSelectedClient(c);
            setBotReturnScreen('lawyer-search');
            setScreen('bot');
          }}
          onBack={() => setScreen('chooser')}
          lang={lang}
        />
      )}
      {screen === 'gate' && <GateScreen lang={lang} />}
      {screen === 'lang-choice' && (
        <LanguageChoiceScreen
          clientName={selectedClient?.name || ''}
          onChoose={chooseLangAndStart}
        />
      )}
      {screen === 'denied' && (
        <DeniedScreen reason={deniedReason} lang={lang} />
      )}
      {screen === 'bot' && (
        <BotChatScreen
          onBack={() => {
            if (deepLink) {
              // Deep-link client logout: end the session on a neutral
              // dead-end. Never fall back to the hub/search screens — those
              // would expose other clients.
              setSelectedClient(null);
              setDeniedReason('ended');
              setScreen('denied');
              return;
            }
            // Return to wherever the bot was opened from — the lawyer's
            // search list, or the client's WhatsApp chat.
            setScreen(botReturnScreen);
          }}
          lang={lang}
          lawyerView={lawyerView}
          client={selectedClient}
          onOpenClientChat={
            // In deep-link mode the "open WhatsApp chat" jump is disabled —
            // ClientChatScreen dispatches global tab changes and lists other
            // clients, which must never be reachable from a client link.
            deepLink
              ? undefined
              :
            // "Open chat" jumps to the in-app WhatsApp screen
            // (ClientChatScreen) for the selected client — wired for
            // BOTH lawyer view AND authenticated client view per the
            // user's contact-office flow request. The authenticated
            // client clicking [[WHATSAPP:...]] should land in their
            // own WhatsApp chat with their name pre-selected.
            // Note: ClientChatScreen has handlers that dispatch
            // SET_TAB into global tabs — fine in lawyer view, but a
            // leak vector for an authenticated client. Keep an eye on
            // those handlers as the chat screen grows.
            selectedClient
              ? () => {
                  setLawyerView(false);
                  setScreen('chat');
                }
              : undefined
          }
        />
      )}
    </div>
  );
}

/* ────────────────────────────────────────────────────────── *
 * Deep-link (kiosk) screens
 * ────────────────────────────────────────────────────────── */

/**
 * Deep-link language picker. Shown right after the client is matched, BEFORE the
 * bot opens, so the whole conversation runs in the language they choose. Bilingual
 * on purpose — the client hasn't picked yet.
 */
function LanguageChoiceScreen({
  clientName,
  onChoose,
}: {
  clientName: string;
  onChoose: (lang: 'he' | 'ar') => void;
}) {
  return (
    <div className="tw-flex tw-min-h-[80vh] tw-flex-col tw-items-center tw-justify-center tw-gap-6 tw-px-6 tw-py-10 tw-text-center">
      <div className="tw-grid tw-h-16 tw-w-16 tw-place-items-center tw-rounded-full tw-bg-indigo-500 tw-text-white tw-shadow-sm">
        <Bot className="tw-h-8 tw-w-8" />
      </div>
      <div>
        {clientName ? (
          <div className="tw-mb-1 tw-text-lg tw-font-bold tw-text-slate-900">
            {'أهلاً ' + clientName + ' · שלום ' + clientName}
          </div>
        ) : null}
        <div className="tw-text-base tw-font-semibold tw-text-slate-700">
          اختر لغة المحادثة · בחר שפת השיחה
        </div>
      </div>
      <div className="tw-flex tw-w-full tw-max-w-sm tw-flex-col tw-gap-3">
        <button
          type="button"
          onClick={() => onChoose('ar')}
          className="tw-flex tw-items-center tw-justify-center tw-gap-3 tw-rounded-2xl tw-bg-emerald-500 tw-px-6 tw-py-4 tw-text-lg tw-font-bold tw-text-white tw-shadow-sm hover:tw-bg-emerald-600"
        >
          العربية
        </button>
        <button
          type="button"
          onClick={() => onChoose('he')}
          className="tw-flex tw-items-center tw-justify-center tw-gap-3 tw-rounded-2xl tw-bg-indigo-500 tw-px-6 tw-py-4 tw-text-lg tw-font-bold tw-text-white tw-shadow-sm hover:tw-bg-indigo-600"
        >
          עברית
        </button>
      </div>
    </div>
  );
}

/** Shown while app data hydrates and the phone→client match resolves. */
function GateScreen({ lang }: { lang: Lang }) {
  return (
    <div className="tw-flex tw-min-h-[70vh] tw-flex-col tw-items-center tw-justify-center tw-gap-4 tw-px-6 tw-text-center">
      <div className="tw-h-12 tw-w-12 tw-animate-spin tw-rounded-full tw-border-4 tw-border-slate-200 tw-border-t-slate-700" />
      <p className="tw-text-base tw-font-semibold tw-text-slate-700">
        {pick(lang, 'מאמתים את המספר שלך…', 'جارٍ التحقق من رقمك…', 'Verifying your number…')}
      </p>
    </div>
  );
}

/**
 * Dead-end for deep-link sessions. 'unmatched' = the WhatsApp number isn't
 * tied to any client; 'ended' = the client logged out. Neither path exposes
 * the all-clients hub.
 */
function DeniedScreen({
  reason,
  lang,
}: {
  reason: 'unmatched' | 'ended';
  lang: Lang;
}) {
  const title =
    reason === 'ended'
      ? pick(lang, 'השיחה הסתיימה', 'انتهت الجلسة', 'The conversation has ended')
      : pick(lang, 'המספר אינו מזוהה', 'الرقم غير معروف', 'Number not recognised');
  const body =
    reason === 'ended'
      ? pick(lang, 'לפתיחה מחדש, לחץ שוב על הקישור שנשלח אליך בוואטסאפ.', 'لإعادة الفتح، اضغط مجدداً على الرابط في رسالة واتساب.', 'To reopen, tap the link sent to you on WhatsApp again.')
      : pick(lang, 'מספר הטלפון שלך אינו רשום במערכת. נא ליצור קשר עם המשרד.', 'رقم هاتفك غير مسجّل في ملفاتنا. يرجى التواصل مع المكتب.', 'Your phone number is not registered in the system. Please contact the office.');
  return (
    <div className="tw-flex tw-min-h-[70vh] tw-flex-col tw-items-center tw-justify-center tw-gap-3 tw-px-6 tw-text-center">
      <div className="tw-flex tw-h-14 tw-w-14 tw-items-center tw-justify-center tw-rounded-full tw-bg-slate-100">
        <Lock className="tw-h-7 tw-w-7 tw-text-slate-500" />
      </div>
      <h1 className="tw-text-lg tw-font-[900] tw-text-slate-900">{title}</h1>
      <p className="tw-max-w-sm tw-text-sm tw-text-slate-500">{body}</p>
      <p className="tw-mt-2 tw-text-sm tw-font-semibold tw-text-slate-700" dir="ltr">
        02-6288479
      </p>
    </div>
  );
}

/* ────────────────────────────────────────────────────────── *
 * Top bar
 * ────────────────────────────────────────────────────────── */

function TopBar({
  title,
  subtitle,
  lang,
  leadingIcon,
}: {
  /** Plain string for most screens; ReactNode allows inline icons
   *  or other markup adjacent to the title text (e.g. the bot icon
   *  rendered inside the title block on the bot-mode hub screen). */
  title: ReactNode;
  subtitle: string;
  lang: Lang;
  /** Optional decorative icon rendered immediately before the title
   *  inside the title block. In RTL this appears to the right of
   *  the title text (visually "before" it in reading order). */
  leadingIcon?: ReactNode;
}) {
  return (
    <header className="tw-sticky tw-top-0 tw-z-20 tw-border-b tw-border-slate-200 tw-bg-[#FDFBF5]/95 tw-px-5 tw-py-4 tw-backdrop-blur lg:tw-px-10">
      {/* Header on a single 44px horizontal line. WhatsApp-connected
       *  pill (MessageCircle icon + "WhatsApp מחובר" + green dot)
       *  removed per user request — was distracting on both the
       *  WhatsApp and Bot hubs. Leading icon + title block now own
       *  the full row. */}
      <div className="tw-flex tw-h-11 tw-items-center tw-justify-between tw-gap-4">
        <div className="tw-flex tw-h-11 tw-items-center tw-gap-3">
          {leadingIcon}
          <div className="tw-flex tw-flex-col tw-justify-center">
            {/* Title sized to match the Global Search title
             *  (`.case-search-wrap > label`, see globals.css ~21087):
             *  18px, weight 950, slate-900, tight letter-spacing.
             *  Applies to both Bot Hub and WhatsApp Hub since both
             *  use this shared TopBar. */}
            <h1 className="tw-text-[18px] tw-font-[950] tw-tracking-[-0.01em] tw-leading-[1.25] tw-text-slate-900">
              {title}
            </h1>
            {subtitle && (
              <p className="tw-mt-1 tw-text-sm tw-text-slate-500 tw-leading-none">
                {subtitle}
              </p>
            )}
          </div>
        </div>
      </div>
    </header>
  );
}

/* ────────────────────────────────────────────────────────── *
 * Hub (main landing)
 * ────────────────────────────────────────────────────────── */

function HubScreen({
  clients,
  pending,
  prospects,
  onOpenChat,
  onBack,
  lang,
}: {
  /** Senders who are not clients of the office (the third list). */
  prospects: ClientRow[];
  clients: ClientRow[];
  /** Senders whose message is neither answered nor opened (the second list). */
  pending: ClientRow[];
  onOpenChat: (c: ClientRow, caseId?: string) => void;
  onBack: () => void;
  lang: Lang;
}) {
  const { state: appState } = useAppState();
  const pendingTitle = pick(lang, 'הודעות שטרם נענו', 'رسائل لم يُرد عليها', 'Unanswered messages');
  const pendingEmpty = pick(lang, 'אין הודעות שממתינות למענה', 'لا توجد رسائل بانتظار الرد', 'No messages awaiting a reply');
  const prospectsTitle = pick(lang, 'פונים שאינם לקוחות', 'متوجّهون ليسوا موكّلين', 'Enquirers who are not clients');
  const prospectsEmpty = pick(lang, 'אין פניות ממי שאינו לקוח', 'لا توجد توجّهات من غير الموكّلين', 'No enquiries from non-clients');
  const noText = pick(lang, 'הודעה ללא טקסט', 'رسالة بدون نص', 'Message without text');
  const T = {
    title:
      pick(lang, 'מרכז תקשורת עם לקוחות', 'مركز التواصل مع الموكلين', 'Client communication centre'),
    searchPh:
      pick(lang, 'חיפוש לקוח או מספר תיק...', 'ابحث عن موكل أو رقم ملف...', 'Search for a client or case number...'),
    recent: pick(lang, 'שיחות אחרונות', 'محادثات أخيرة', 'Recent conversations'),
    caseLabel: pick(lang, 'תיק', 'ملف', 'case'),
  };

  const backLabel = pick(lang, 'חזרה', 'رجوع', 'Back');
  // Search by name, phone, or case number / title.
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const qDigits = q.replace(/\D/g, '');
  const shown = !q
    ? clients
    : clients.filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          (qDigits.length >= 3 && (c.phoneDigits || '').includes(qDigits)) ||
          c.cases.some(
            (cs) =>
              cs.caseNumber.toLowerCase().includes(q) || cs.title.toLowerCase().includes(q),
          ),
      );

  // "Classic Design" (Settings → home style = classic): the same search, the
  // same client list and the same open-chat actions (row / case chip), in the
  // dark navy + gold look of the office design.
  if (officeMarkup(appState.homeStyle)) {
    const unreadLabel = (n: number) =>
      n <= 0
        ? pick(lang, 'אין הודעות חדשות', 'لا توجد رسائل جديدة', 'No new messages')
        : n === 1
          ? pick(lang, 'הודעה חדשה אחת', 'رسالة جديدة واحدة', 'One new message')
          : pick(lang, `${n} הודעות חדשות`, `${n} رسائل جديدة`, `${n} new messages`);
    return (
      <div className="wh-root">
        <div className="wh-art" aria-hidden>
          <img src={appState.homeStyle !== 'classic' ? '/classic/modern-clients-art.png' : '/classic/tasks-art-2.jpg'} alt="" />
        </div>
        <button type="button" className="wh-back" onClick={onBack} aria-label={backLabel} title={backLabel}>
          <i className="fas fa-arrow-left" aria-hidden />
          <span>{backLabel}</span>
        </button>
        <header className="wh-hero">
          <i className="fab fa-whatsapp wh-hero-fa" aria-hidden />
          <div className="wh-hero-text">
            <h2 className="wh-h">{pick(lang, 'מרכז שיחות הוואטסאפ עם הלקוחות', 'مركز محادثات الواتساب مع الموكلين', 'WhatsApp conversations with clients')}</h2>
            <span className="wh-rule" aria-hidden />
            <p className="wh-sub">
              {pick(lang, 'חיפוש וצפייה בכל שיחות הלקוחות עם המשרד בוואטסאפ', 'البحث واستعراض جميع محادثات الموكلين مع المكتب عبر الواتساب', 'Search and view all client conversations with the office on WhatsApp')}
            </p>
          </div>
        </header>
        <label className="wh-search">
          <i className="fas fa-magnifying-glass" aria-hidden />
          <input
            type="search"
            autoComplete="off"
            placeholder={pick(lang, 'חיפוש לקוח, מספר טלפון או מספר תיק...', 'ابحث عن موكل، رقم هاتف أو رقم ملف...', 'Search for a client, phone number or case number...')}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="wh-cols wh-cols-3">
        <section className="wh-col">
        <h3 className="wh-title">{pick(lang, 'שיחות הלקוחות', 'محادثات الموكلين', 'Client conversations')}</h3>
        <div className="wh-list">
          {clients.length === 0 && <div className="wh-none">{pick(lang, 'אין לקוחות עדיין', 'لا يوجد موكلون بعد', 'No clients yet')}</div>}
          {q && shown.length === 0 && <div className="wh-none">{pick(lang, 'לא נמצאו תוצאות', 'لا توجد نتائج', 'No results found')}</div>}
          {shown.map((client) => (
            <div key={client.id} className={'wh-entry' + (client.unread > 0 ? ' wh-new' : '')}>
              <div className="wh-box">
                <button type="button" className="wh-main" onClick={() => onOpenChat(client, client.cases[0]?.id)} aria-label={client.name}>
                  <span className="wh-av" aria-hidden>{client.avatar}</span>
                  <span className="wh-txt">
                    <b>
                      {client.status === 'online' && <span className="wh-dot" aria-hidden />}
                      {client.name}
                      {client.unread > 0 && <span className="wh-badge" aria-label={unreadLabel(client.unread)}>{client.unread}</span>}
                    </b>
                    <small>{unreadLabel(client.unread)}</small>
                  </span>
                  <i className="far fa-comment wh-go" aria-hidden />
                </button>
                <div className="wh-cases">
                  {client.cases.length > 0 ? (
                    client.cases.map((cs) => (
                      <button key={cs.id} type="button" className="wh-cs" onClick={() => onOpenChat(client, cs.id)} title={cs.title}>
                        <span className="wh-cs-dot" aria-hidden />
                        <span className="wh-cs-name">{cs.title}</span>
                        {cs.caseNumber && cs.caseNumber !== cs.title && <bdi className="wh-cs-no">#{cs.caseNumber}</bdi>}
                      </button>
                    ))
                  ) : (
                    <span className="wh-cs wh-cs-none">{pick(lang, 'ללא תיק', 'بدون قضية', 'No case')}</span>
                  )}
                </div>
              </div>
              <span className="wh-when">{client.time || ''}</span>
            </div>
          ))}
        </div>
        </section>
        <section className="wh-col wh-col-pending">
          <h3 className="wh-title">
            {pendingTitle}
            {pending.length > 0 && <span className="wh-badge">{pending.reduce((n, c) => n + c.unread, 0)}</span>}
          </h3>
          <div className="wh-list">
            {pending.length === 0 && <div className="wh-none">{pendingEmpty}</div>}
            {pending.map((client) => (
              <div key={client.id} className="wh-entry wh-new">
                <div className="wh-box">
                  <button type="button" className="wh-main" onClick={() => onOpenChat(client, client.cases[0]?.id)} aria-label={client.name}>
                    <span className="wh-av" aria-hidden>{client.avatar}</span>
                    <span className="wh-txt">
                      <b>
                        <bdi>{client.name}</bdi>
                        <span className="wh-badge" aria-label={unreadLabel(client.unread)}>{client.unread}</span>
                      </b>
                      <small>{client.unknownSender ? client.caseType : unreadLabel(client.unread)}</small>
                    </span>
                    <i className="far fa-comment wh-go" aria-hidden />
                  </button>
                </div>
                <span className="wh-when">{client.time || ''}</span>
              </div>
            ))}
          </div>
        </section>
        <section className="wh-col wh-col-prospects">
          <h3 className="wh-title">
            {prospectsTitle}
            {prospects.length > 0 && <span className="wh-count">{prospects.length}</span>}
          </h3>
          <div className="wh-list">
            {prospects.length === 0 && <div className="wh-none">{prospectsEmpty}</div>}
            {prospects.map((p) => (
              <div key={p.id} className={'wh-entry' + (p.unread > 0 ? ' wh-new' : '')}>
                <div className="wh-box">
                  <button type="button" className="wh-main" onClick={() => onOpenChat(p)} aria-label={p.name}>
                    <span className="wh-av" aria-hidden>{p.avatar}</span>
                    <span className="wh-txt">
                      <b>
                        {p.status === 'online' && <span className="wh-dot" aria-hidden />}
                        <bdi>{p.name}</bdi>
                        {p.unread > 0 && <span className="wh-badge" aria-label={unreadLabel(p.unread)}>{p.unread}</span>}
                      </b>
                      <small className="wh-ask" dir="auto">{p.lastText || noText}</small>
                    </span>
                    <i className="far fa-comment wh-go" aria-hidden />
                  </button>
                </div>
                <span className="wh-when">{p.time || ''}</span>
              </div>
            ))}
          </div>
        </section>
        </div>
      </div>
    );
  }

  return (
    <div className="modern-portal-hub">
      {/* Back arrow — white pill (Global Search `.main-screen-back-btn`
       *  styling), anchored 0.25cm from the top-left on mobile. Returns
       *  to the parent chooser screen. */}
      <button
        type="button"
        className="main-screen-back-btn portal-hub-wa-back"
        aria-label={backLabel}
        title={backLabel}
        onClick={onBack}
      >
        <i className="fas fa-arrow-left" />
        <span>{backLabel}</span>
      </button>
      <TopBar
        title={T.title}
        subtitle=""
        lang={lang}
        leadingIcon={
          <div
            className="tw-grid tw-h-11 tw-w-11 tw-place-items-center tw-rounded-2xl tw-bg-emerald-500 tw-text-white tw-shadow-sm"
            style={{ transform: 'translateY(-6px)' }}
            aria-label="WhatsApp"
          >
            <MessageCircle className="tw-h-6 tw-w-6" />
          </div>
        }
      />
      <SearchBox
        placeholder={T.searchPh}
        className="portal-hub-wa-search"
        value={query}
        onChange={setQuery}
      />
      <div className="tw-grid tw-flex-1 tw-grid-cols-1 tw-gap-5 tw-px-5 tw-pb-5 tw-pt-3 lg:tw-px-10 lg:tw-pb-10">
        <Panel className="tw-min-h-[520px]">
          <div>
            {pending.length > 0 && (
              <div className="tw-mb-5">
                <div className="tw-mb-3 tw-text-sm tw-font-semibold tw-text-emerald-700">{pendingTitle}</div>
                <div className="tw-flex tw-flex-col tw-gap-2">
                  {pending.map((client) => (
                    <button
                      key={client.id}
                      type="button"
                      onClick={() => onOpenChat(client, client.cases[0]?.id)}
                      className="tw-flex tw-items-center tw-justify-between tw-gap-3 tw-rounded-2xl tw-border tw-border-emerald-200 tw-bg-emerald-50 tw-px-4 tw-py-3 tw-text-start"
                    >
                      <span className="tw-truncate tw-font-bold tw-text-slate-900"><bdi>{client.name}</bdi></span>
                      <span className="tw-grid tw-h-6 tw-min-w-6 tw-place-items-center tw-rounded-full tw-bg-red-600 tw-px-2 tw-text-xs tw-font-bold tw-text-white">{client.unread}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            {prospects.length > 0 && (
              <div className="tw-mb-5">
                <div className="tw-mb-3 tw-text-sm tw-font-semibold tw-text-amber-700">{prospectsTitle}</div>
                <div className="tw-flex tw-flex-col tw-gap-2">
                  {prospects.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => onOpenChat(p)}
                      className="tw-flex tw-flex-col tw-gap-1 tw-rounded-2xl tw-border tw-border-amber-200 tw-bg-amber-50 tw-px-4 tw-py-3 tw-text-start"
                    >
                      <span className="tw-flex tw-items-center tw-justify-between tw-gap-3">
                        <span className="tw-truncate tw-font-bold tw-text-slate-900"><bdi>{p.name}</bdi></span>
                        <span className="tw-text-xs tw-text-slate-500">{p.time}</span>
                      </span>
                      <span className="tw-text-sm tw-text-slate-700" dir="auto" style={{ display: '-webkit-box', WebkitLineClamp: 3, WebkitBoxOrient: 'vertical', overflow: 'hidden' }}>
                        {p.lastText || noText}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
            <div className="tw-mb-3 tw-text-sm tw-font-semibold tw-text-slate-500">
              {T.recent}
            </div>
            <div className="tw-flex tw-flex-col tw-gap-2">
              {clients.length === 0 && (
                <div className="tw-rounded-3xl tw-border tw-border-slate-100 tw-bg-[#FDFBF5] tw-p-6 tw-text-center tw-text-sm tw-text-slate-400">
                  {pick(lang, 'אין לקוחות עדיין', 'لا يوجد موكلون بعد', 'No clients yet')}
                </div>
              )}
              {q && shown.length === 0 && (
                <div className="tw-rounded-3xl tw-border tw-border-slate-100 tw-bg-[#FDFBF5] tw-p-6 tw-text-center tw-text-sm tw-text-slate-400">
                  {pick(lang, 'לא נמצאו תוצאות', 'لا توجد نتائج', 'No results found')}
                </div>
              )}
              {shown.map((client) => (
                <ClientChatCard
                  key={client.id}
                  client={client}
                  caseSingular={T.caseLabel}
                  casePlural={pick(lang, 'תיקים', 'ملفات', 'cases')}
                  emptyLabel={pick(lang, 'ללא תיק', 'بدون قضية', 'No case')}
                  onOpen={(caseId) => onOpenChat(client, caseId)}
                />
              ))}
            </div>
          </div>
        </Panel>
      </div>
    </div>
  );
}

/* ────────────────────────────────────────────────────────── *
 * Chooser — first screen in the communication tab. Two big icon
 * cards: WhatsApp (clients chat list) and Bot (client bot login +
 * lawyer view). Picking one routes into the corresponding flow;
 * back from any of those flows returns here.
 * ────────────────────────────────────────────────────────── */
/** The operator office's shared WhatsApp number (not stored per office). */
const OPERATOR_WA_NUMBER = '+972 54-897-2289';
const WA_NUMBER_KEY = 'office_wa_number_v1';

function ChooserScreen({
  onPickWhatsApp,
  onPickBot,
  lang,
}: {
  onPickWhatsApp: () => void;
  onPickBot: () => void;
  lang: Lang;
}) {
  const waEnabled = useWhatsAppEnabled();
  const chooserModals = useModalStack();
  // An office that has not connected its WhatsApp number yet sees the same two
  // choices; either one opens the connection screen, and nothing is sent or
  // shown from another office's number.
  const connect = () => chooserModals.open(<WhatsAppConnectModal />);
  const pickWhatsApp = waEnabled ? onPickWhatsApp : connect;
  const pickBot = waEnabled ? onPickBot : connect;
  const notConnected =
    pick(lang, 'עדיין לא חובר מספר WhatsApp למשרד — לחיצה לחיבור', 'لم يُربط رقم WhatsApp بالمكتب بعد — اضغط للربط', 'No WhatsApp number is connected to the office yet — click to connect');
  const { state: appState } = useAppState();
  // Phones: the gateway fills exactly one screen (shrunk if needed), no scroll.
  const cpRef = useRef<HTMLDivElement>(null);
  // The office's WhatsApp number, shown under the card's name: the number the
  // office connected (Worker), or the operator office's own shared number.
  const [waNumber, setWaNumber] = useState('');
  useEffect(() => {
    let alive = true;
    try {
      setWaNumber(localStorage.getItem(WA_NUMBER_KEY) || (isOperatorOffice() ? OPERATOR_WA_NUMBER : ''));
    } catch {
      /* no storage */
    }
    void (async () => {
      let num = '';
      let answered = false;
      try {
        const res = await fetch((process.env.NEXT_PUBLIC_WORKER_URL || '') + '/api/whatsapp-config', {
          headers: officeAuthHeader(),
          cache: 'no-store',
        });
        answered = res.ok;
        if (res.ok) num = String(((await res.json()) as { display_phone?: string | null }).display_phone || '');
      } catch {
        /* offline — keep what is shown */
      }
      if (!num && isOperatorOffice()) num = OPERATOR_WA_NUMBER;
      // No answer and no number: keep what is shown. An answer with no number
      // (an office that has not connected one) clears a number left by another office.
      if (!alive || (!num && !answered)) return;
      setWaNumber(num);
      try {
        localStorage.setItem(WA_NUMBER_KEY, num);
      } catch {
        /* no storage */
      }
    })();
    return () => {
      alive = false;
    };
  }, []);
  useFitToScreen(cpRef, `${appState.homeStyle}|${lang}|${waEnabled}|${waNumber}`);

  // "Classic Design" (Settings → home style = classic): the same two choices
  // with the same handlers, as two glowing glass cards on the office's
  // artwork (public/classic/portal-*.jpg, cut from the office's mock-up).
  // "Modern Design": the same two choices in a light shell (.cp-modern).
  if (officeMarkup(appState.homeStyle)) {
    const modern = appState.homeStyle !== 'classic';
    const C = {
      title: pick(lang, 'שער התקשורת עם הלקוחות', 'بوابة التواصل مع الموكلين', 'Client communication portal'),
      sub: modern
        ? pick(lang, 'מרכז התקשורת הדיגיטלי בין המשרד ללקוחות', 'مركز التواصل الرقمي بين المكتب والموكلين', 'The digital communication centre between the office and its clients')
        : pick(lang, 'ערוצי תקשורת ישירים ומאובטחים עם הלקוחות למתן שירות ומעקב אחר התיקים שלהם', 'قنوات تواصل مباشرة وآمنة مع الموكلين لتقديم الخدمات ومتابعة ملفاتهم', 'Direct, secure channels with clients for service and for following their cases'),
      waSub: modern
        ? pick(lang, 'תקשורת ישירה עם הלקוחות באפליקציית וואטסאפ', 'التواصل المباشر مع الموكلين عبر تطبيق واتساب', 'Direct communication with clients on WhatsApp')
        : pick(lang, 'ניהול ושליחת הודעות ועדכונים ללקוחות באפליקציית WhatsApp', 'إدارة وإرسال الرسائل والتحديثات للموكلين عبر تطبيق WhatsApp', 'Manage and send messages and updates to clients on WhatsApp'),
      bot: modern ? (pick(lang, 'בוט הלקוחות', 'بوت الموكلين', 'Client bot')) : pick(lang, 'שער הלקוחות', 'بوابة الموكلين', 'Client portal'),
      botSub: modern
        ? pick(lang, 'צ׳אט חכם לשירות הלקוחות ולמענה על שאלותיהם', 'دردشة ذكية لخدمة الموكلين والإجابة على استفساراتهم', 'A smart chat that serves clients and answers their questions')
        : pick(lang, 'פלטפורמה מקוונת ייעודית ללקוחות למעקב אחר התיקים והבקשות שלהם', 'منصة إلكترونية مخصصة للموكلين لمتابعة ملفاتهم وطلباتهم', 'A dedicated online platform where clients follow their cases and requests'),
    };
    return (
      <div ref={cpRef} className={'cp-root' + (modern ? ' cp-modern' : '')}>
        <MainScreenBackButton />
        <div className="cp-art-l" aria-hidden>
          <img src={modern ? '/classic/modern-portal-left.jpg' : '/classic/portal-left.jpg'} alt="" />
        </div>
        {modern ? (
          <div className="cp-mark" aria-hidden>
            <i className="fas fa-building-columns" />
            <i className="fas fa-scale-balanced" />
            <i className="fas fa-gavel" />
          </div>
        ) : (
          <div className="cp-art-r" aria-hidden>
            <img src="/classic/portal-right.jpg" alt="" />
          </div>
        )}
        <header className="cp-hero">
          <i className={'fas cp-hero-fa ' + (modern ? 'fa-users' : 'fa-link')} aria-hidden />
          <h1 className="cp-h">{C.title}</h1>
          <span className="cp-rule" aria-hidden />
          <p className="cp-sub">{C.sub}</p>
        </header>
        <div className="cp-cards">
          <button type="button" className="cp-choice cp-bot" onClick={pickBot}>
            <i className="fas fa-briefcase cp-choice-fa" aria-hidden />
            <b>{C.bot}</b>
            <span className="cp-choice-text">{waEnabled ? C.botSub : notConnected}</span>
            <span className="cp-go" aria-hidden>
              <i className={'fas ' + (modern ? (lang === 'en' ? 'fa-angles-right' : 'fa-angles-left') : 'fa-arrow-right')} />
            </span>
          </button>
          <button type="button" className="cp-choice cp-wa" onClick={pickWhatsApp}>
            <i className="fab fa-whatsapp cp-choice-fa" aria-hidden />
            <b>WhatsApp</b>
            {waNumber && (
              <span className="cp-choice-text cp-wa-num" dir="ltr" style={{ fontWeight: 800, letterSpacing: '.02em' }}>
                {waNumber}
              </span>
            )}
            <span className="cp-choice-text">{waEnabled ? C.waSub : notConnected}</span>
            <span className="cp-go" aria-hidden>
              <i className={'fas ' + (modern ? (lang === 'en' ? 'fa-angles-right' : 'fa-angles-left') : 'fa-arrow-right')} />
            </span>
          </button>
        </div>
      </div>
    );
  }

  const T = {
    title: pick(lang, 'מרכז תקשורת', 'مركز التواصل', 'Communication centre'),
    subtitle:
      pick(lang, 'בחר את מערכת התקשורת להמשך', 'اختر نظام التواصل للمتابعة', 'Choose a communication channel to continue'),
    whatsapp: lang === 'ar' ? 'WhatsApp' : 'WhatsApp',
    whatsappSub:
      pick(lang, 'שיחות ישירות עם הלקוחות', 'محادثات مباشرة مع الموكلين', 'Direct conversations with clients'),
    bot: pick(lang, 'בוט הלקוחות', 'بوت الموكلين', 'Client bot'),
    botSub:
      pick(lang, 'עוזר חכם ללקוחות וצפייה בשיחות', 'مساعد ذكي للموكلين وعرض المحادثات', 'A smart assistant for clients, and a view of the conversations'),
  };
  // Stacked layout (one card under the other) on every viewport. Icon +
  // padding sizes are clamped against the VIEWPORT HEIGHT so the two
  // stacked cards always fit on a phone screen without scrolling, no
  // matter how short the device is. Width-based clamps would leave the
  // bot card below the fold on a narrow tall phone.
  return (
    <div className="portal-chooser-screen tw-relative tw-flex tw-min-h-full tw-flex-col tw-items-center tw-justify-center tw-px-4 tw-py-[clamp(0.5rem,1.5vh,2.5rem)]">
      <MainScreenBackButton />
      <div className="tw-mb-[clamp(0.5rem,1.5vh,2rem)] tw-text-center">
        {/* "שער תקשורת עם לקוחות" — sized to match the Global
         *  Search title style (18px, weight 950, slate-900). */}
        <h1 className="tw-text-[18px] tw-font-[950] tw-tracking-[-0.01em] tw-leading-[1.25] tw-text-slate-900">
          {T.title}
        </h1>
        <p className="tw-mt-1 tw-text-slate-500 tw-text-[clamp(0.7rem,1.5vh,0.875rem)]">
          {T.subtitle}
        </p>
      </div>
      <div className="tw-grid tw-w-full tw-max-w-md tw-grid-cols-1 tw-gap-[clamp(0.5rem,1.5vh,1.5rem)]">
        <button
          type="button"
          onClick={pickWhatsApp}
          className="tw-group tw-flex tw-flex-col tw-items-center tw-gap-[clamp(0.35rem,1vh,1rem)] tw-rounded-[clamp(1rem,3vh,2rem)] tw-border tw-border-slate-200 tw-bg-[#FDFBF5] tw-shadow-sm tw-transition hover:tw-border-emerald-400 hover:tw-shadow-md tw-p-[clamp(0.5rem,2vh,2.5rem)]"
        >
          <div className="tw-grid tw-place-items-center tw-rounded-full tw-bg-emerald-500 tw-text-white tw-shadow-sm tw-transition group-hover:tw-scale-105 tw-h-[clamp(2.5rem,9vh,7rem)] tw-w-[clamp(2.5rem,9vh,7rem)]">
            <MessageCircle className="tw-h-[clamp(1.25rem,4.5vh,3.5rem)] tw-w-[clamp(1.25rem,4.5vh,3.5rem)]" />
          </div>
          <div className="tw-text-center">
            <div className="tw-font-bold tw-text-slate-900 tw-text-[clamp(0.9rem,2.1vh,1.5rem)]">
              {T.whatsapp}
            </div>
            <div className="tw-mt-0.5 tw-text-slate-500 tw-text-[clamp(0.65rem,1.4vh,0.875rem)]">
              {waEnabled ? T.whatsappSub : notConnected}
            </div>
          </div>
        </button>
        {/* The client bot works for every office with WhatsApp: each invite
            carries a signed link scoped to that office and that client. */}
        <button
          type="button"
          onClick={pickBot}
          className="tw-group tw-flex tw-flex-col tw-items-center tw-gap-[clamp(0.35rem,1vh,1rem)] tw-rounded-[clamp(1rem,3vh,2rem)] tw-border tw-border-slate-200 tw-bg-[#FDFBF5] tw-shadow-sm tw-transition hover:tw-border-indigo-400 hover:tw-shadow-md tw-p-[clamp(0.5rem,2vh,2.5rem)]"
        >
          <div className="tw-grid tw-place-items-center tw-rounded-full tw-bg-indigo-500 tw-text-white tw-shadow-sm tw-transition group-hover:tw-scale-105 tw-h-[clamp(2.5rem,9vh,7rem)] tw-w-[clamp(2.5rem,9vh,7rem)]">
            <Bot className="tw-h-[clamp(1.25rem,4.5vh,3.5rem)] tw-w-[clamp(1.25rem,4.5vh,3.5rem)]" />
          </div>
          <div className="tw-text-center">
            <div className="tw-font-bold tw-text-slate-900 tw-text-[clamp(0.9rem,2.1vh,1.5rem)]">
              {T.bot}
            </div>
            <div className="tw-mt-0.5 tw-text-slate-500 tw-text-[clamp(0.65rem,1.4vh,0.875rem)]">
              {waEnabled ? T.botSub : notConnected}
            </div>
          </div>
        </button>
      </div>
    </div>
  );
}

/* ────────────────────────────────────────────────────────── *
 * Client chat
 * ────────────────────────────────────────────────────────── */

/**
 * Modal listing every case linked to the current client. Each row
 * shows the case title, its number, a live document-count badge (so
 * the lawyer can preview what the "new document" step will surface),
 * and an emerald check on the currently-selected case for orientation.
 *
 * Renders all client cases — no status filter — because the user's
 * mental model is "every case I'm working on for this client should
 * be one click away from the chat".
 */
function CasePickerModal({
  cases,
  documents,
  currentCaseId,
  lang,
  onPick,
}: {
  cases: Case[];
  documents: import('@/types').DocumentRecord[];
  currentCaseId: string | null;
  lang: Lang;
  onPick: (caseId: string) => void;
}) {
  const modalStack = useModalStack();
  const close = () => modalStack.close(modalStack.topId() ?? 0);
  // Two-step pattern: tap a row to highlight ("pending"), then confirm
  // with the bottom "בחר" button. Closing via "בטל" never calls onPick,
  // so the underlying selection stays untouched.
  const [pendingId, setPendingId] = useState<string | null>(
    currentCaseId ?? cases[0]?.id ?? null,
  );
  const confirmLabel = pick(lang, 'בחר', 'اختيار', 'Select');
  const cancelLabel = pick(lang, 'בטל', 'إلغاء', 'Cancel');
  // Confirm the pick: close the picker, then hand the id to the parent. Used by
  // the bottom "בחר" button AND by a double-click on a row (both close + select).
  const confirmWith = (id: string | null) => {
    if (!id) return;
    close();
    onPick(id);
  };
  const confirm = () => confirmWith(pendingId);
  const heading = pick(lang, 'בחר תיק', 'اختر القضية', 'Select a case');
  const subtitle =
    pick(lang, 'כל תיקי הלקוח — בחר אחד כדי לשייך אליו את מסמכי השיחה', 'كل قضايا الموكل — اختر واحدة لربط مستندات المحادثة بها', "All of the client's cases — select one to link the conversation's documents to it");
  const docsLabel = pick(lang, 'מסמכים', 'مستندات', 'documents');
  const noDocsLabel = pick(lang, 'אין מסמכים', 'لا توجد مستندات', 'No documents');
  const noCasesLabel = pick(lang, 'אין תיקים', 'لا توجد قضايا', 'No cases');
  const pendingTag = pick(lang, 'נבחר', 'مختار', 'Selected');
  const countLabel =
    pick(lang, `${cases.length} ${cases.length === 1 ? 'תיק' : 'תיקים'}`, `${cases.length} ${cases.length === 1 ? 'قضية' : 'قضايا'}`, `${cases.length} ${cases.length === 1 ? 'case' : 'cases'}`);
  return (
    <Modal onClose={close} hideBackBtn>
      <div className="modern-portal-root case-picker-modal-v2" dir={langDir(lang)}>
        <div
          style={{
            display: 'flex',
            flexDirection: 'column',
            gap: 'clamp(0.75rem, 2vw, 1rem)',
            width: 'min(92vw, 28rem)',
            padding: 'clamp(0.5rem, 2vw, 0.75rem)',
          }}
        >
          <div style={{ textAlign: 'center' }}>
            <h2 style={{ margin: 0, fontSize: 'clamp(1.1rem, 3.2vw, 1.35rem)', fontWeight: 800 }}>
              {heading}
            </h2>
            <div
              style={{
                marginTop: '0.35rem',
                color: '#64748B',
                fontSize: 'clamp(0.78rem, 1.8vw, 0.85rem)',
                lineHeight: 1.45,
              }}
            >
              {subtitle}
            </div>
            <div
              style={{
                marginTop: '0.6rem',
                display: 'inline-flex',
                alignItems: 'center',
                gap: '0.4rem',
                padding: '0.25rem 0.75rem',
                borderRadius: '999px',
                background: '#ECFDF5',
                color: '#047857',
                fontSize: 'clamp(0.72rem, 1.6vw, 0.78rem)',
                fontWeight: 700,
              }}
            >
              <span
                style={{
                  width: '0.4rem',
                  height: '0.4rem',
                  borderRadius: '999px',
                  background: '#10B981',
                }}
              />
              {countLabel}
            </div>
          </div>

          {cases.length === 0 ? (
            <div
              style={{
                padding: '1.25rem',
                textAlign: 'center',
                color: '#94A3B8',
                background: '#F8FAFC',
                borderRadius: '1rem',
                fontSize: '0.875rem',
              }}
            >
              {noCasesLabel}
            </div>
          ) : (
            <div
              style={{
                display: 'flex',
                flexDirection: 'column',
                gap: '0.5rem',
                maxHeight: 'min(60vh, 24rem)',
                overflowY: 'auto',
                paddingInlineEnd: '0.25rem',
              }}
            >
              {cases.map((c) => {
                const title =
                  (lang === 'ar' ? c.titleAr || c.title : c.title || c.titleAr) ||
                  c.caseNumber ||
                  '-';
                const docCount = documents.filter(
                  (d) => String(d.caseId || '') === String(c.id),
                ).length;
                const isCurrent = pendingId === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setPendingId(c.id)}
                    onDoubleClick={() => confirmWith(c.id)}
                    title={
                      pick(lang, 'קליק לסימון · דאבל-קליק לבחירה', 'اضغط للتحديد، انقر مرتين للاختيار', 'Click to mark · double-click to select')
                    }
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      gap: '0.75rem',
                      padding: '0.85rem 1rem',
                      borderRadius: '1rem',
                      border: isCurrent ? '1.5px solid #10B981' : '1px solid #E5E7EB',
                      background: isCurrent ? '#F0FDF4' : '#FFFFFF',
                      cursor: 'pointer',
                      textAlign: 'start',
                      transition: 'border-color .15s, background .15s',
                    }}
                    onMouseEnter={(e) => {
                      if (!isCurrent) {
                        (e.currentTarget as HTMLButtonElement).style.borderColor = '#A7F3D0';
                        (e.currentTarget as HTMLButtonElement).style.background = '#F8FAF7';
                      }
                    }}
                    onMouseLeave={(e) => {
                      if (!isCurrent) {
                        (e.currentTarget as HTMLButtonElement).style.borderColor = '#E5E7EB';
                        (e.currentTarget as HTMLButtonElement).style.background = '#FFFFFF';
                      }
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: '0.75rem',
                        minWidth: 0,
                        flex: 1,
                      }}
                    >
                      <div
                        style={{
                          width: '2.25rem',
                          height: '2.25rem',
                          borderRadius: '0.75rem',
                          background: isCurrent ? '#10B981' : '#F1F5F9',
                          color: isCurrent ? '#FFFFFF' : '#475569',
                          display: 'grid',
                          placeItems: 'center',
                          flexShrink: 0,
                        }}
                      >
                        {isCurrent ? (
                          <Check className="tw-h-4 tw-w-4" />
                        ) : (
                          <FolderOpen className="tw-h-4 tw-w-4" />
                        )}
                      </div>
                      <div
                        style={{
                          display: 'flex',
                          flexDirection: 'column',
                          gap: '0.15rem',
                          minWidth: 0,
                        }}
                      >
                        <strong
                          style={{
                            fontSize: 'clamp(0.85rem, 2vw, 0.95rem)',
                            color: '#0F172A',
                            whiteSpace: 'nowrap',
                            overflow: 'hidden',
                            textOverflow: 'ellipsis',
                          }}
                        >
                          {title}
                        </strong>
                        <div
                          style={{
                            display: 'flex',
                            alignItems: 'center',
                            gap: '0.5rem',
                            fontSize: 'clamp(0.7rem, 1.6vw, 0.78rem)',
                            color: '#64748B',
                          }}
                        >
                          {c.caseNumber && <span>#{c.caseNumber}</span>}
                          <span
                            style={{
                              padding: '0.1rem 0.5rem',
                              borderRadius: '999px',
                              background: docCount > 0 ? '#EFF6FF' : '#F1F5F9',
                              color: docCount > 0 ? '#1D4ED8' : '#94A3B8',
                              fontWeight: 600,
                            }}
                          >
                            {docCount > 0 ? `${docCount} ${docsLabel}` : noDocsLabel}
                          </span>
                          {isCurrent && (
                            <span style={{ color: '#047857', fontWeight: 700 }}>
                              · {pendingTag}
                            </span>
                          )}
                        </div>
                      </div>
                    </div>
                    <i
                      className={lang === 'en' ? 'fas fa-chevron-right' : 'fas fa-chevron-left'}
                      style={{ color: isCurrent ? '#10B981' : '#CBD5E1', fontSize: '0.75rem' }}
                    />
                  </button>
                );
              })}
            </div>
          )}

          {/* Footer — בטל / בחר. The two buttons inherit the
           *  `.cpm-footer-btn` styling from globals.css, which has
           *  light + dark mode variants. */}
          <div className="cpm-footer">
            <button
              type="button"
              className="cpm-footer-btn cpm-cancel"
              onClick={close}
            >
              {cancelLabel}
            </button>
            <button
              type="button"
              className="cpm-footer-btn cpm-confirm"
              onClick={confirm}
              disabled={!pendingId}
            >
              {confirmLabel}
            </button>
          </div>
        </div>
      </div>
    </Modal>
  );
}

const SAMPLE_MESSAGES = [
  { id: 1, side: 'client', type: 'text', text: 'שלום עו"ד, האם התקבלו המסמכים ששלחתי?', time: '11:30' },
  { id: 2, side: 'office', type: 'text', text: 'שלום אדון, כן. התקבלו וטופלו. אצרף לך את האישור.', time: '11:32' },
  { id: 3, side: 'office', type: 'file', text: 'אישור_קבלת_מסמכים.pdf', time: '11:33' },
  { id: 4, side: 'client', type: 'voice', text: '0:28', time: '11:35' },
  { id: 5, side: 'office', type: 'voice', text: '0:34', time: '11:38' },
  // Client-uploaded sample file — double-click on it (per spec) to open
  // the "add document" modal pre-filled with the case + this file.
  { id: 6, side: 'client', type: 'file', text: 'תלוש_שכר_אחרון.pdf', time: '11:41' },
];

type ChatMessage = {
  id: number;
  side: 'client' | 'office';
  type: 'text' | 'file' | 'image' | 'voice' | 'bot-help';
  text: string;
  time: string;
  /** When the message was sent or received (ms). Absent on a bubble added on
   *  this screen a moment ago — that one counts as now. Drives the date line
   *  that opens each day of the conversation. */
  ts?: number;
  /** True for an OPTIMISTIC outgoing bubble added on send, before its D1 twin
   *  is polled back. The poll merge reconciles it (adopts the D1 id) instead of
   *  appending a duplicate. Cleared once reconciled. */
  pending?: boolean;
  /** When the client uploads a real file to the chat (vs. a sample
   *  message with only a name), we keep the File object on the
   *  message so the "add document" flow can pre-attach the actual
   *  bytes instead of a stub placeholder. */
  file?: File;
  /** Object URL for a recorded voice clip — the play button on the
   *  bubble streams the audio from this URL. */
  voiceUrl?: string;
  /** Direct URL for a document attachment, used by the open button. */
  documentUrl?: string;
  /** Same-origin URL that streams an attached image's bytes (via the WhatsApp
   *  media proxy), used to preview it inline and to download it. */
  imageUrl?: string;
  /** MIME type of the attached document, when available. */
  mimeType?: string;
  /** Speech-to-text of an incoming voice message (empty until transcribed). */
  transcript?: string;
};

function ClientChatScreen({
  client,
  onBack,
  onOpenBotLogin,
  lang,
}: {
  client: ClientRow;
  onBack: () => void;
  /** Called when the client clicks the "Open secure bot login" link
   *  inside an auto-injected bot-help bubble. */
  onOpenBotLogin: () => void;
  lang: Lang;
}) {
  const { state, dispatch } = useAppState();
  const modalStack = useModalStack();

  // Local chat-message state — seeded with the demo conversation. When
  // the lawyer attaches a document via the "new document" flow we append
  // a file message here so the new bubble shows up in the chat.
  const [messages, setMessages] = useState<ChatMessage[]>(
  () => [] as ChatMessage[],
  );
  // Resolve the client's phone (digits, normalized to 972…) in the component
  // body so the poll effect can depend on a STABLE primitive. Depending on
  // state.clients (an array) made the deps array change size/identity between
  // renders → "useEffect changed size between renders", which broke polling.
  const pollClient = state.clients.find((c: any) => c.id === client.id);
  const pollRawPhone = ((pollClient?.phone || (client as any).phone) || '').replace(/\D/g, '');
  const pollPhone = pollRawPhone.startsWith('0') ? '972' + pollRawPhone.slice(1) : pollRawPhone;
  // Poll D1 for WhatsApp messages every 5 seconds
  useEffect(() => {
    if (!pollPhone) return;
  const poll = async () => {
    try {
      // Same-origin proxy — the office token stays on the server (see
      // app/api/whatsapp/messages/[phone]). No token in the client portal.
      const res = await fetch(
        `${process.env.NEXT_PUBLIC_WORKER_URL || ''}/api/whatsapp-messages/${pollPhone}?seen=1`,
        { headers: officeAuthHeader(), cache: 'no-store' },
      );
      const data = await res.json();

      const msgs = (data.messages || []).map((m: any) => {
        const mime = String(m.media_mime_type || '');
        const isImage = m.message_type === 'image' || mime.startsWith('image/');
        const isVoice = m.message_type === 'audio' || mime.startsWith('audio/');
        const isDocument =
          !isImage &&
          !isVoice &&
          Boolean(
            m.message_type === 'document' || m.file_name || m.media_url || String(m.message_text || '').startsWith('📎')
          );
        // Bytes for a media attachment: an already-stored direct URL wins;
        // otherwise stream it through the same-origin WhatsApp media proxy,
        // which resolves the Meta media id server-side (browsers can't).
        // A connected office's media come as signed Worker links; the
        // operator's original setup still streams them through the app proxy.
        const mediaSrc: string | undefined = m.media_url
          ? m.media_url
          : m.signed_media_url
            ? m.signed_media_url
            : m.media_id
              ? `/api/whatsapp/media/${m.media_id}`
              : undefined;
        const fileName = String(m.file_name || m.message_text || '').trim();
        const label = fileName.replace(/^📎\s*/, '');
        // For an image the stored text is a placeholder ("[תמונה]"); show a real
        // caption only when the client sent one, else nothing.
        const imageCaption =
          label && !label.startsWith('[') ? label : '';
        if (isVoice) {
          // Stored as "🎤 <transcript>" once transcribed, "[הודעה קולית]" before.
          const raw = String(m.message_text || '');
          return {
            id: m.id,
            side: m.direction === 'incoming' ? 'client' : 'office',
            type: 'voice',
            text: pick(lang, 'הודעה קולית', 'رسالة صوتية', 'Voice message'),
            transcript: raw.startsWith('🎤') ? raw.replace(/^🎤\s*/, '') : '',
            time: formatHM(new Date(m.timestamp)),
            ts: new Date(m.timestamp).getTime(),
            voiceUrl: mediaSrc,
            mimeType: m.media_mime_type || undefined,
          };
        }
        return {
          id: m.id,
          side: m.direction === 'incoming' ? 'client' : 'office',
          type: isImage ? 'image' : isDocument ? 'file' : 'text',
          text: isImage ? imageCaption : label || (m.message_text || ''),
          time: formatHM(new Date(m.timestamp)),
          ts: new Date(m.timestamp).getTime(),
          documentUrl: isDocument ? mediaSrc : undefined,
          imageUrl: isImage ? mediaSrc : undefined,
          mimeType: m.media_mime_type || undefined,
        };
      });
      if (msgs.length > 0) {
        setMessages((prev) => {
          const seen = new Set(prev.map((msg) => msg.id));
          const merged = [...prev];
          msgs.forEach((msg: ChatMessage) => {
            if (seen.has(msg.id)) {
              // A voice message is transcribed a few seconds after it lands —
              // pick the transcript up on a later poll.
              if (msg.type === 'voice' && msg.transcript) {
                const at = merged.findIndex((x) => x.id === msg.id);
                if (at !== -1 && merged[at].transcript !== msg.transcript) {
                  merged[at] = { ...merged[at], transcript: msg.transcript };
                }
              }
              return;
            }
            // Reconcile an optimistic OUTGOING bubble (added on send with a
            // Date.now() id) with its now-persisted D1 twin, so a sent message
            // doesn't render TWICE. Match the first still-pending office bubble
            // of the same type+text and adopt the D1 id instead of appending.
            if (msg.side === 'office') {
              const idx = merged.findIndex(
                (m) =>
                  m.pending &&
                  m.side === 'office' &&
                  m.type === msg.type &&
                  m.text === msg.text,
              );
              if (idx !== -1) {
                merged[idx] = { ...merged[idx], ...msg, pending: false };
                seen.add(msg.id);
                return;
              }
            }
            merged.push(msg);
            seen.add(msg.id);
          });
          return merged;
        });
      }
    } catch (e) {
      console.error('Poll error:', e);
    }
  };

  void poll();
  // Auto-refresh so newly-arrived incoming messages show without reopening
  // the chat (the comment above always promised this; it was never wired).
  const intervalId = window.setInterval(() => void poll(), 5000);
  return () => window.clearInterval(intervalId);
}, [pollPhone]);

  // Keep the chat pinned to the newest message. Without this, a message added
  // by the 5s poll lands below the fold and looks like it "didn't arrive" until
  // a manual refresh re-lays-out the list.
  // Only while the reader is already at the bottom: the poll replaces `messages`
  // every 5s, and jumping down each time made it impossible to read back
  // through the conversation. Scrolling up releases the pin; scrolling back to
  // the bottom restores it.
  const chatListRef = useRef<HTMLDivElement | null>(null);
  const chatPinnedRef = useRef(true);
  const chatSeenCountRef = useRef(0);
  const onChatScroll = (e: React.UIEvent<HTMLDivElement>) => {
    const el = e.currentTarget;
    chatPinnedRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
  };
  useEffect(() => {
    // A different client's chat opens at its newest message.
    chatPinnedRef.current = true;
    chatSeenCountRef.current = 0;
  }, [pollPhone]);
  useEffect(() => {
    const el = chatListRef.current;
    if (!el) return;
    const first = chatSeenCountRef.current === 0 && messages.length > 0;
    chatSeenCountRef.current = messages.length;
    if (first || chatPinnedRef.current) el.scrollTop = el.scrollHeight;
  }, [messages]);

  // All of this client's cases. The two-step quick-actions flow uses
  // this: "select case" picks one, then "new document" opens that
  // case's docs modal in attach mode.
  const clientCases = state.casesArr.filter((c) => c.clientId === client.id);
  const firstCase = clientCases[0];

  // The currently-selected case for the "select case → new document"
  // chain. Initial value priority:
  //   1. Case picked via chip on the hub list (`client.initialCaseId`)
  //   2. Auto-select when the client has exactly one case
  //   3. null — picker forces a choice before "new document" works
  const [selectedCaseId, setSelectedCaseId] = useState<string | null>(() => {
    if (client.initialCaseId && clientCases.some((c) => c.id === client.initialCaseId)) {
      return client.initialCaseId;
    }
    return clientCases.length === 1 ? clientCases[0].id : null;
  });
  // Mobile-only floating Quick-Actions panel. Opens/closes via the
  // round button at the top of the chat. Closing also fires after the
  // user picks any action so the panel doesn't linger over the chat.
  const [quickActionsOpen, setQuickActionsOpen] = useState(false);
  const closeQuickActions = () => setQuickActionsOpen(false);
  const selectedCase = selectedCaseId
    ? clientCases.find((c) => c.id === selectedCaseId) ?? null
    : null;
  const selectedCaseLabel = selectedCase
    ? (lang === 'ar'
        ? selectedCase.titleAr || selectedCase.title
        : selectedCase.title || selectedCase.titleAr) || selectedCase.caseNumber || ''
    : '';
  // Header values: live from the user's current pick (selectedCase) when
  // present, falling back to whatever the chat opened with (client.caseNo
  // / client.caseType from the chip click). Without this fallback the
  // header would empty out on the very first open before any pick.
  const headerCaseNumber = selectedCase
    ? selectedCase.caseNumber || ''
    : client.caseNo;
  const headerCaseTitle = selectedCase ? selectedCaseLabel : client.caseType;
  // Phone shown beside the name in the header. `pollClient` is already the
  // resolved state.clients record (see the poll effect above); fall back to
  // whatever phone the chat was opened with.
  const headerPhone = pollClient?.phone || (client as any).phone || '';

  // "צפה בתיק" opens the case picked under "פעולות מהירות" (בחירת תיק);
  // the client's first case only when none was picked.
  const openCase = () => {
    const target = selectedCase || firstCase;
    if (target) {
      modalStack.open(<CaseDetail caseId={target.id} />);
    } else {
      dispatch({ type: 'SET_TAB', tab: 'cases' });
    }
  };
  const goToDocuments = () => dispatch({ type: 'SET_TAB', tab: 'documents' });
  const goToTasks = () => dispatch({ type: 'SET_TAB', tab: 'tasks' });

  // "צור משימה" quick action: open a fresh TaskModal on top of the
  // WhatsApp chat, pre-seeded with the case the lawyer picked via
  // "בחירת תיק". TaskModal pulls the clientId from the case itself,
  // so passing the caseId is enough to bind the new task to both
  // client and case. We do NOT switch tabs — the modal opens as an
  // overlay so the lawyer stays in the conversation.
  const createTaskForSelectedCase = () => {
    modalStack.open(
      <TaskModal preselectedCaseId={selectedCaseId ?? ''} />,
    );
  };

  // "צור פגישה" quick action: open NewEventModal as an overlay on
  // top of the WhatsApp chat, pre-seeded with the case. Stays on
  // the chat screen so the lawyer doesn't lose the conversation.
  const createMeetingForSelectedCase = () => {
    modalStack.open(
      <NewEventModal preselectedCaseId={selectedCaseId ?? ''} />,
    );
  };

  // "צור תשלום" quick action: open AddPaymentModal as an overlay
  // on top of the WhatsApp chat. The modal reads the case from
  // `state.selectedFinanceCaseId`, so we dispatch SET_FINANCE_CASE
  // first to bind it to whichever case the lawyer picked via
  // "בחירת תיק" — but we do NOT switch to the finance tab, so the
  // chat remains visible underneath the modal. Without a selected
  // case the modal would auto-close with an alert, so we guard
  // upfront and surface a friendlier message in that path.
  const createPaymentForSelectedCase = () => {
    if (!selectedCaseId) {
      window.alert(pick(lang, 'יש לבחור תיק קודם', 'اختر ملفاً أولاً', 'Select a case first'));
      return;
    }
    dispatch({ type: 'SET_FINANCE_CASE', caseId: selectedCaseId });
    modalStack.open(<AddPaymentModal />);
  };

  // Double-click on a client-uploaded file bubble: switch to the
  // Documents tab and open NewEventModal pre-seeded with the file +
  // the selected case (which auto-derives the client). The lawyer
  // can review the case selection in the modal then press "שמור" —
  // NewEventModal handles the Dropbox upload + document record
  // creation, so the file ends up persisted to the case docs list.
  const openAddDocumentFromClientFile = (msg: ChatMessage) => {
    if (msg.side !== 'client' || msg.type !== 'file') return;
    if (!selectedCaseId) {
      window.alert(pick(lang, 'יש לבחור תיק קודם', 'اختر ملفاً أولاً', 'Select a case first'));
      return;
    }
    // Real File (from a future client-upload flow) takes priority;
    // sample messages get a tiny stub File so the modal still pre-fills
    // the name + the upload box correctly.
    const file =
      msg.file ??
      new File([new Blob([''], { type: 'application/pdf' })], msg.text, {
        type: 'application/pdf',
      });
    dispatch({ type: 'SET_TAB', tab: 'documents' });
    modalStack.open(
      <NewEventModal
        preselectedCaseId={selectedCaseId}
        preselectedFile={file}
      />,
    );
  };

  // ──────────────────────────────────────────────────────────
  // Composer helpers: a single nowHHMM() formatter + three send
  // handlers (text / file / voice). All append office-side bubbles
  // to the local `messages` state so the chat updates live.
  // ──────────────────────────────────────────────────────────
  const nowHHMM = () =>
    new Date().toLocaleTimeString(localeFor(lang), {
      hour: '2-digit',
      minute: '2-digit',
    });

  // Append an attached document as an outgoing file bubble in the chat.
  // Used by the "new document → pick from list" double-click flow.
  const attachDocumentToChat = async (doc: DocumentRecord) => {
    const fileName = doc.fileName || doc.title || (lang === 'ar' ? 'مستند' : 'מסמך');
    chatPinnedRef.current = true;
    setMessages((prev) => [
      ...prev,
      {
        id: Date.now(),
        pending: true,
        side: 'office',
        type: 'file',
        text: fileName,
        time: nowHHMM(),
        documentUrl: typeof doc.relativePath === 'string' && doc.relativePath.trim()
          ? doc.relativePath
          : undefined,
      },
    ]);

    // Surface a delivery failure to the lawyer instead of silently pretending
    // the file arrived — a failed send used to leave the file bubble sitting
    // in the chat as if it had been delivered.
    const warn = (he: string, ar: string, en: string) =>
      setMessages((prev) => [
        ...prev,
        {
          id: Date.now() + 1,
          side: 'office',
          type: 'text',
          text: '⚠️ ' + pick(lang, he, ar, en),
          time: nowHHMM(),
        },
      ]);

    const clientRecord = state.clients.find((c) => c.id === client.id);
    const phone = normalizePhoneForLinks(clientRecord?.phone || client.phone || '');
    if (!phone) {
      warn(
        'המסמך לא נשלח: אין מספר טלפון ללקוח.',
        'لم يُرسل المستند: لا يوجد رقم هاتف للموكل.',
        'The document was not sent: the client has no phone number.',
      );
      return;
    }
    const caption = (lang === 'ar' ? 'تم إرسال ملف: ' : 'נשלח מסמך: ') + fileName;

    // Resolve a direct URL for the file HERE, in the browser, where the Dropbox
    // tokens live in localStorage — the fast path. If it fails, we still send:
    // the send route resolves the link server-side from `relativePath` via the
    // worker, so delivery no longer depends on this browser's Dropbox state.
    const relativePath =
      typeof doc.relativePath === 'string' && doc.relativePath.trim()
        ? doc.relativePath.trim()
        : undefined;
    let documentUrl: string | undefined;
    if (relativePath && /^https?:\/\//i.test(relativePath)) {
      // A stored Dropbox SHARE page URL (…?dl=0) must become a RAW/direct link,
      // or Meta fetches Dropbox's HTML preview page instead of the file.
      documentUrl = dropboxRawUrl(relativePath);
    } else if (relativePath && isDropboxConfigured()) {
      try {
        const link = await getDropboxTemporaryLink(dropboxPathForRelative(relativePath));
        if (link) documentUrl = link;
      } catch (e) {
        console.error('Dropbox link resolve failed:', e);
      }
    }

    try {
      const res = await fetch('/api/whatsapp/send/', {
        method: 'POST',
        // Authenticated route — send the logged-in office's session token.
        headers: { 'Content-Type': 'application/json', ...officeAuthHeader() },
        body: JSON.stringify({
          to: phone,
          message: caption,
          document: {
            name: fileName,
            url: documentUrl,
            relativePath,
          },
        }),
      });
      let data: any = null;
      try {
        data = await res.json();
      } catch {
        /* non-JSON error body */
      }
      // Meta returns { messages: [...] } on a successful send.
      if (!res.ok || !(data && data.messages)) {
        console.error('WhatsApp document send failed:', res.status, data);
        if (data?.code === 'window_closed') warn(whatsappWindowClosedText('he'), whatsappWindowClosedText('ar'), whatsappWindowClosedText('en'));
        else warn(
          'המסמך לא הגיע ללקוח. ודא/י שהמסמך שמור ב-Dropbox ונסה/י שוב.',
          'لم يصل المستند إلى الموكل. تأكد من حفظ المستند في دروبوكس وحاول مجددًا.',
          'The document did not reach the client. Make sure the document is saved in Dropbox and try again.',
        );
      }
    } catch (e) {
      console.error('WhatsApp document send failed:', e);
      warn(
        'שליחת המסמך נכשלה (שגיאת רשת).',
        'فشل إرسال المستند (خطأ في الشبكة).',
        'The document could not be sent (network error).',
      );
    }
  };

  // Send a typed text message (from the composer input or Enter key).
 const sendChatText = async (raw: string) => {
  const text = raw.trim();
  if (!text) return;
  chatPinnedRef.current = true;
  setMessages((prev) => [
    ...prev,
    {
      id: Date.now(),
      pending: true,
      side: 'office',
      type: 'text',
      text,
      time: nowHHMM(),
    },
  ]);
  // שלוף את הטלפון מ-state.clients
  const clientRecord = state.clients.find((c) => c.id === client.id);
  const phone = normalizePhoneForLinks(clientRecord?.phone || client.phone || '');
  if (phone) {
    let failed: '' | 'window' | 'other' = '';
    try {
     // The send route persists the outgoing message to D1 on success.
     const res = await fetch('/api/whatsapp/send/', {
  method: 'POST',
  // Authenticated route — send the logged-in office's session token.
  headers: { 'Content-Type': 'application/json', ...officeAuthHeader() },
  body: JSON.stringify({ to: phone, message: text }),
});
      const data = (await res.json().catch(() => null)) as { messages?: unknown; code?: string } | null;
      if (!res.ok || !(data && data.messages)) failed = data?.code === 'window_closed' ? 'window' : 'other';
    } catch (e) {
      console.error('WhatsApp send failed:', e);
      failed = 'other';
    }
    // A message that did not go out must not sit in the chat as if it had.
    if (failed) {
      const why = failed === 'window' ? whatsappWindowClosedText(lang) : pick(lang, 'שליחת ההודעה נכשלה.', 'فشل إرسال الرسالة.', 'The message could not be sent.');
      setMessages((prev) => [
        ...prev.filter((m) => !(m.pending && m.side === 'office' && m.type === 'text' && m.text === text)),
        { id: Date.now() + 1, side: 'office', type: 'text', text: `⚠️ ${why}\n\n«${text}»`, time: nowHHMM() },
      ]);
    }
  }
};
   
  // Attach a file the lawyer picked via the paperclip button. The
  // File object is kept on the message so future flows (e.g. saving
  // it to the case docs list) can use the real bytes.
  const attachFileToChat = (file: File) => {
    chatPinnedRef.current = true;
    setMessages((prev) => [
      ...prev,
      {
        id: Date.now(),
        pending: true,
        side: 'office',
        type: 'file',
        text: file.name,
        time: nowHHMM(),
        file,
      },
    ]);
  };

  // Append a recorded voice clip as an office-side voice bubble. The
  // Blob is turned into an object URL so the bubble's play button
  // can stream it back. Duration label is "mm:ss".
  const attachVoiceToChat = (blob: Blob, durationSeconds: number) => {
    const url = URL.createObjectURL(blob);
    const mm = Math.floor(durationSeconds / 60);
    const ss = String(Math.floor(durationSeconds % 60)).padStart(2, '0');
    chatPinnedRef.current = true;
    setMessages((prev) => [
      ...prev,
      {
        id: Date.now(),
        pending: true,
        side: 'office',
        type: 'voice',
        text: `${mm}:${ss}`,
        time: nowHHMM(),
        voiceUrl: url,
      },
    ]);
  };

  // The bot-help prompt is no longer injected into the scrolling message
  // list. It's rendered as a FIXED banner pinned just above the composer
  // (see the BotHelpBanner near the ChatComposer below), so it stays in view
  // instead of scrolling away at the top of the chat.

  // Step 1: "Select case" — opens the case picker showing every case
  // linked to this client. Always opens (even for a single case) so the
  // lawyer gets visible confirmation of what's available; without this,
  // single-case clients made the button feel broken (no UI feedback).
  const onSelectCase = () => {
    if (clientCases.length === 0) {
      modalStack.open(<ClientDetail clientId={client.id} />);
      return;
    }
    modalStack.open(
      <CasePickerModal
        cases={clientCases}
        documents={state.documentsArr}
        currentCaseId={selectedCaseId}
        lang={lang}
        onPick={(caseId) => {
          // The picker closes itself on confirm; here we only remember the pick
          // so the chosen case shows under "פעולות מהירות".
          setSelectedCaseId(caseId);
        }}
      />,
    );
  };

  // "העלאת מסמך בתיק" — open the selected case's DOCUMENTS LIST (normal mode).
  // From there the lawyer can UPLOAD a new document into the case (header
  // "העלאת מסמך" button) and can still forward any existing document to the chat
  // (per-row "שלח לשיחה"). No attach-only pick mode.
  const openCaseDocuments = (caseId: string) => {
    // Close by THIS modal's own id (returned from open) after sending, so
    // "שלח לשיחה" reliably drops the lawyer back into the chat. The old
    // `modalStack.topId()` was read off the closure captured at open time —
    // stale, so it resolved to the stack as it was BEFORE this modal existed
    // (→ close(0), a no-op) and left the documents screen stuck open.
    let modalId = 0;
    modalId = modalStack.open(
      <CaseDocumentsModal
        caseId={caseId}
        onSendToChat={async (doc) => {
          await attachDocumentToChat(doc);
          modalStack.close(modalId);
        }}
      />,
    );
  };

  // Step 2: "העלאת מסמך בתיק" — open the previously-selected case's document
  // list. If no case was picked yet (and the client has multiple), bounce
  // through the picker first so step 1 happens implicitly.
  const onNewDocumentFromSelectedCase = () => {
    if (clientCases.length === 0) {
      modalStack.open(<ClientDetail clientId={client.id} />);
      return;
    }
    if (selectedCaseId) {
      openCaseDocuments(selectedCaseId);
      return;
    }
    if (clientCases.length === 1) {
      setSelectedCaseId(clientCases[0].id);
      openCaseDocuments(clientCases[0].id);
      return;
    }
    // No case picked yet — show picker first, then chain into docs.
    modalStack.open(
      <CasePickerModal
        cases={clientCases}
        documents={state.documentsArr}
        currentCaseId={selectedCaseId}
        lang={lang}
        onPick={(caseId) => {
          setSelectedCaseId(caseId);
          openCaseDocuments(caseId);
        }}
      />,
    );
  };

  const T = {
    case: pick(lang, 'תיק', 'ملف', 'Case'),
    online: pick(lang, 'מחובר', 'متصل', 'Online'),
    today: pick(lang, 'היום', 'اليوم', 'Today'),
  };
  return (
    <div className={'portal-wa-chat tw-flex tw-min-h-full tw-flex-col tw-bg-[#FDFBF5]' + (officeMarkup(state.homeStyle) ? ' wc-classic' : '')}>
      {/* Back arrow — visually identical to the Global Search
       *  `.main-screen-back-btn` (white pill, slate border, dark
       *  text + arrow, hover inverts). Positioned at 0.25cm from
       *  the top-left on mobile via the `.portal-wa-chat-back`
       *  CSS hook in globals.css. Returns to the WhatsApp hub. */}
      <button
        type="button"
        className="main-screen-back-btn portal-wa-chat-back"
        aria-label={pick(lang, 'חזרה', 'رجوع', 'Back')}
        title={pick(lang, 'חזרה', 'رجوع', 'Back')}
        onClick={onBack}
      >
        <i className="fas fa-arrow-left" />
        <span>{pick(lang, 'חזרה', 'رجوع', 'Back')}</span>
      </button>
      {officeMarkup(state.homeStyle) && (
        // "Classic Design": the office design's heading + artwork.
        <div className="wc-hero">
          <div className="wc-art" aria-hidden>
            <img src={state.homeStyle !== 'classic' ? '/classic/modern-clients-art.png' : '/classic/tasks-art-2.jpg'} alt="" />
          </div>
          <i className="fab fa-whatsapp wc-hero-fa" aria-hidden />
          <div className="wc-hero-text">
            <h2 className="wc-h">{pick(lang, 'שיחת הוואטסאפ עם הלקוח', 'محادثة الواتساب مع الموكل', 'WhatsApp conversation with the client')}</h2>
            <span className="wc-rule" aria-hidden />
            <p className="wc-sub">
              {pick(lang, 'צפייה בהתכתבות הוואטסאפ בין המשרד ללקוח', 'مراجعة مراسلات الواتساب بين المكتب والموكل', 'View the WhatsApp correspondence between the office and the client')}
            </p>
          </div>
        </div>
      )}
      <header className="tw-sticky tw-top-0 tw-z-20 tw-border-b tw-border-slate-200 tw-bg-[#FDFBF5]/95 tw-px-4 tw-py-3 tw-backdrop-blur">
        {/* In RTL: first JSX child = visual RIGHT, last = visual LEFT.
         *  WhatsApp icon sits on the right (replaces the old arrow),
         *  avatar + name/case info sit in the middle stretching to
         *  fill, and the rectangular back button anchors to the left
         *  (same visual style as the back button on the global-search
         *  main screen). `items-center` aligns the WhatsApp icon's
         *  vertical center with the midline of the two-line text
         *  block (client name on top, case info on bottom). */}
        <div className="tw-flex tw-items-start tw-gap-3">
          {/* WhatsApp icon column — icon on top, "מחובר" below. */}
          <div className="tw-flex tw-flex-col tw-items-center tw-gap-1">
            <div
              className="tw-grid tw-h-10 tw-w-10 tw-place-items-center tw-rounded-2xl tw-bg-emerald-500 tw-text-white tw-shadow-sm"
              aria-label="WhatsApp"
            >
              <MessageCircle className="tw-h-5 tw-w-5" />
            </div>
            <span className="tw-text-[10px] tw-font-semibold tw-text-emerald-600 tw-leading-none">
              {T.online}
            </span>
          </div>
          {/* Avatar + 3-line name/case block: name → case number → case type. */}
          <div className="tw-flex tw-flex-1 tw-items-center tw-gap-3">
            <Avatar label={client.avatar} />
            <div>
              <div className="tw-flex tw-items-center tw-gap-2">
                <span className="tw-font-bold">{client.name}</span>
                {headerPhone && (
                  // dir="ltr" keeps the digits and any leading + in dialing
                  // order inside the RTL header.
                  <a
                    href={`tel:${headerPhone}`}
                    dir="ltr"
                    className="tw-text-xs tw-text-slate-500 hover:tw-text-emerald-600"
                  >
                    {headerPhone}
                  </a>
                )}
              </div>
              <div className="tw-text-xs tw-text-slate-500">
                {T.case} {headerCaseNumber}
              </div>
              <div className="tw-text-xs tw-text-slate-500">
                {headerCaseTitle}
              </div>
            </div>
          </div>
          {/* Back button removed per user request — back navigation
           *  is now handled at the parent hub level. */}
        </div>
      </header>

      <div className="tw-grid tw-flex-1 lg:tw-grid-cols-[280px_1fr_280px]">
        <aside className="tw-hidden lg:tw-block tw-border-l tw-border-slate-200 tw-bg-[#FDFBF5]/70 tw-p-4">
          <CaseDetails lang={lang} onOpenCase={openCase} />
          <QuickActions
            lang={lang}
            onSelectCase={onSelectCase}
            selectedCaseLabel={selectedCaseLabel}
            onNewDocument={onNewDocumentFromSelectedCase}
            onCreateMeeting={createMeetingForSelectedCase}
            onCreateTask={createTaskForSelectedCase}
            onCreatePayment={createPaymentForSelectedCase}
          />
        </aside>
        <section className="tw-relative tw-flex tw-min-h-[calc(100vh-180px)] tw-flex-col tw-bg-[#FDFBF5]">
          {/* MOBILE-ONLY floating "פעולות מהירות" toggle. Sits sticky
           *  just below the chat header (`top` = approx header height)
           *  so it stays visible while the message list scrolls. The
           *  collapsible panel below it mounts only when open and
           *  uses the same QuickActions component as the desktop
           *  left sidebar — so behavior is identical. */}
          <div className="lg:tw-hidden tw-sticky tw-top-[68px] tw-z-30 tw-flex tw-flex-col tw-items-center tw-px-3 tw-pt-2">
            <button
              type="button"
              onClick={() => setQuickActionsOpen((v) => !v)}
              aria-expanded={quickActionsOpen}
              className={
                'tw-flex tw-items-center tw-gap-2 tw-rounded-full tw-px-4 tw-py-2 tw-text-sm tw-font-semibold tw-shadow-lg tw-transition ' +
                (quickActionsOpen
                  ? 'tw-bg-emerald-600 tw-text-white'
                  : 'tw-bg-emerald-500 tw-text-white hover:tw-bg-emerald-600')
              }
            >
              <span>{pick(lang, 'פעולות מהירות', 'إجراءات سريعة', 'Quick actions')}</span>
              <ChevronDown
                className={
                  'tw-h-4 tw-w-4 tw-transition-transform ' +
                  (quickActionsOpen ? 'tw-rotate-180' : '')
                }
              />
            </button>
            {quickActionsOpen && (
              <div className="tw-mt-2 tw-w-full tw-max-w-sm tw-rounded-2xl tw-bg-[#FDFBF5] tw-shadow-2xl tw-ring-1 tw-ring-slate-200">
                <QuickActions
                  lang={lang}
                  onSelectCase={() => {
                    closeQuickActions();
                    onSelectCase();
                  }}
                  selectedCaseLabel={selectedCaseLabel}
                  onNewDocument={() => {
                    closeQuickActions();
                    onNewDocumentFromSelectedCase();
                  }}
                  onCreateMeeting={() => {
                    closeQuickActions();
                    createMeetingForSelectedCase();
                  }}
                  onCreateTask={() => {
                    closeQuickActions();
                    createTaskForSelectedCase();
                  }}
                  onCreatePayment={() => {
                    closeQuickActions();
                    createPaymentForSelectedCase();
                  }}
                />
              </div>
            )}
          </div>

          {/* Chat list + composer are centered with `max-w-4xl mx-auto`
           *  to MATCH the Bot Chat container layout
           *  (`.modern-portal-bot-chat`, line ~2595). Without this
           *  constraint, on wide viewports the WhatsApp bubbles
           *  flush against the section's left/right edges; with it,
           *  the chat content is centered to the same 896px max as
           *  the bot chat, giving bubbles identical inset from the
           *  visible chat area boundaries. */}
          <div ref={chatListRef} onScroll={onChatScroll} className="portal-wa-chat-list tw-flex-1 tw-space-y-4 tw-overflow-y-auto tw-p-5 tw-mx-auto tw-w-full tw-max-w-4xl">
            {/* A date line opens every day of the conversation, so it is clear
             *  when it began and when each later exchange took place. Office
             *  time, like every other date in the app. */}
            {messages.map((m, i) => {
              const day = formatDMY(new Date(m.ts ?? Date.now()));
              const prev = i > 0 ? formatDMY(new Date(messages[i - 1].ts ?? Date.now())) : '';
              return (
                <Fragment key={m.id}>
                  {day !== prev && (
                    <div className="portal-wa-chat-today-row tw-flex tw-w-full tw-justify-center">
                      <div className="portal-wa-chat-today tw-w-fit tw-rounded-full tw-bg-slate-100 tw-px-4 tw-py-1 tw-text-xs tw-font-medium tw-text-slate-500">
                        {day === formatDMY(new Date()) ? `${T.today} · ${day}` : day}
                      </div>
                    </div>
                  )}
                  <MessageBubble
                    message={m}
                    onClientFileDoubleClick={openAddDocumentFromClientFile}
                    onOpenBotLogin={onOpenBotLogin}
                    lang={lang}
                  />
                </Fragment>
              );
            })}
          </div>
          {/* Fixed bot-help banner — pinned directly above the composer so it
           *  stays in view instead of scrolling away at the top of the chat. */}
          <BotHelpBanner lang={lang} onOpenBotLogin={onOpenBotLogin} />
          <div className="tw-mx-auto tw-w-full tw-max-w-4xl">
            <ChatComposer
              lang={lang}
              onSubmit={sendChatText}
              onAttach={attachFileToChat}
              onRecord={attachVoiceToChat}
            />
          </div>
        </section>
        <aside className="tw-hidden lg:tw-block tw-border-r tw-border-slate-200 tw-bg-[#FDFBF5]/70 tw-p-4">
          <ActionPanel lang={lang} selectedCaseId={selectedCaseId} />
        </aside>
      </div>
    </div>
  );
}

/* ────────────────────────────────────────────────────────── *
 * Lawyer-view: client search + bot chat
 * ────────────────────────────────────────────────────────── */

function LawyerSearchScreen({
  clients,
  onPick,
  onBack,
  lang,
}: {
  clients: ClientRow[];
  onPick: (c: ClientRow) => void;
  onBack: () => void;
  lang: Lang;
}) {
  const { state: appState } = useAppState();
  // Every client's bot conversations, from the office's database.
  const botHistoryVersion = useBotHistoryVersion();
  useBotHistoryPull(true);
  const [query, setQuery] = useState('');
  const q = query.trim().toLowerCase();
  const matches = useMemo(() => {
    if (!q) return clients;
    return clients.filter((c) =>
      [c.name, c.caseNo, c.caseType].filter(Boolean).join(' · ').toLowerCase().includes(q),
    );
  }, [clients, q]);

  // Clients who chatted with the bot in the last 7 days, sorted by most
  // recent activity first. We compute this from the same portal-bot-history
  // store that powers the per-client transcript view. Each unique clientId
  // maps to its most recent message timestamp + the message count.
  const recentClients = useMemo(() => {
    const history = loadPortalBotHistory();
    const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
    const byClient = new Map<string, { lastTime: number; count: number }>();
    for (const h of history) {
      const t = new Date(h.time).getTime();
      if (!Number.isFinite(t) || t < cutoff) continue;
      const prev = byClient.get(String(h.clientId));
      if (!prev) byClient.set(String(h.clientId), { lastTime: t, count: 1 });
      else {
        prev.count += 1;
        if (t > prev.lastTime) prev.lastTime = t;
      }
    }
    const rows: Array<ClientRow & { lastTime: number; msgCount: number }> = [];
    for (const c of clients) {
      const meta = byClient.get(String(c.id));
      if (!meta) continue;
      rows.push({ ...c, lastTime: meta.lastTime, msgCount: meta.count });
    }
    rows.sort((a, b) => b.lastTime - a.lastTime);
    return rows;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clients, botHistoryVersion]);

  const T = {
    title:
      pick(lang, 'חיפוש שיחות לקוחות עם הבוט', 'بحث عن محادثات الموكلين مع البوت', 'Search client conversations with the bot'),
    subtitle:
      pick(lang, 'בחר לקוח כדי לקרוא את השיחה שלו עם בוט הלקוחות', 'اختر موكلاً لقراءة محادثته مع بوت الموكلين', 'Select a client to read their conversation with the client bot'),
    placeholder:
      pick(lang, 'חיפוש לפי שם, מספר תיק או סוג תיק...', 'ابحث بالاسم، رقم الملف أو نوع القضية...', 'Search by name, case number or case type...'),
    empty:
      pick(lang, 'לא נמצאו לקוחות תואמים.', 'لا توجد نتائج مطابقة.', 'No matching clients found.'),
    count:
      pick(lang, `${matches.length} תוצאות`, `${matches.length} نتيجة`, `${matches.length} results`),
    caseLabel: pick(lang, 'תיק', 'ملف', 'Case'),
    lastCaseLabel:
      pick(lang, 'תביעה אחרונה של הלקוח:', 'آخر دعوى للموكل:', "Client's latest claim:"),
    back: pick(lang, 'חזרה', 'رجوع', 'Back'),
    lawyerBanner:
      pick(lang, 'מצב צפייה — עורך דין: קריאת שיחות הלקוחות עם הבוט', 'وضع العرض — محامي: قراءة محادثات الموكلين مع البوت', "View mode — lawyer: reading clients' conversations with the bot"),
    allClientsTitle:
      pick(lang, 'כל הלקוחות', 'جميع الموكلون', 'All clients'),
    recentTitle:
      pick(lang, 'לקוחות ששוחחו עם הבוט בשבוע האחרון', 'موكلون تحدثوا مع البوت خلال الأسبوع الماضي', 'Clients who talked to the bot in the past week'),
    recentEmpty:
      pick(lang, 'אין לקוחות ששוחחו עם הבוט בשבוע האחרון.', 'لا يوجد موكلون تواصلوا مع البوت خلال الأسبوع الماضي.', 'No clients talked to the bot in the past week.'),
    recentCount: (n: number) =>
      pick(lang, `${n} לקוחות`, `${n} موكلون`, `${n} clients`),
    msgsLabel: (n: number) =>
      pick(lang, `${n} הודעות`, `${n} رسائل`, `${n} messages`),
  };

  // Format an absolute ms timestamp as a short, locale-aware "X days
  // ago / X hours ago" label for the recent-activity list. Falls back
  // to a date string if older than 7 days (shouldn't happen here since
  // we filter by 7-day cutoff, but defensive). Uses the same logic for
  // Hebrew + Arabic — both render RTL.
  const formatRelative = (ms: number): string => {
    const diff = Date.now() - ms;
    const hours = Math.floor(diff / (60 * 60 * 1000));
    if (hours < 1) {
      return pick(lang, 'עכשיו', 'الآن', 'Now');
    }
    if (hours < 24) {
      return pick(lang, `לפני ${hours} שעות`, `قبل ${hours} ساعة`, `${hours} hours ago`);
    }
    const days = Math.floor(hours / 24);
    return pick(lang, `לפני ${days} ימים`, `قبل ${days} يوم`, `${days} days ago`);
  };

  // "Classic Design" (Settings → home style = classic): the same search,
  // the same two lists and the same row → bot-conversation action, in the
  // dark navy + gold look of the office design.
  if (officeMarkup(appState.homeStyle)) {
    const row = (c: ClientRow, recent?: { lastTime: number; msgCount: number }) => (
      <button key={c.id} type="button" className={'bs-item' + (recent ? ' bs-recent' : '')} onClick={() => onPick(c)}>
        <span className="bs-item-av" aria-hidden>{c.avatar}</span>
        <span className="bs-item-txt">
          <b>
            {c.name}
            {c.status === 'online' && <span className="bs-dot" aria-hidden />}
          </b>
          <small>
            {T.lastCaseLabel} {c.caseType} · <bdi>{c.caseNo}</bdi>
          </small>
          {recent && (
            <em>
              {formatRelative(recent.lastTime)} · {T.msgsLabel(recent.msgCount)}
            </em>
          )}
        </span>
        <i className="far fa-comment bs-item-fa" aria-hidden />
      </button>
    );
    return (
      <div className="bs-root">
        <div className="bs-art" aria-hidden>
          <img src={appState.homeStyle !== 'classic' ? '/classic/modern-clients-art.png' : '/classic/tasks-art-2.jpg'} alt="" />
        </div>
        <button type="button" className="bs-back" onClick={onBack} aria-label={T.back} title={T.back}>
          <i className="fas fa-arrow-left" aria-hidden />
          <span>{T.back}</span>
        </button>
        <header className="bs-hero">
          <i className="fas fa-robot bs-hero-fa" aria-hidden />
          <div className="bs-hero-text">
            <h2 className="bs-h">{T.title}</h2>
            <span className="bs-rule" aria-hidden />
            <p className="bs-sub">{T.subtitle}</p>
          </div>
        </header>
        <div className="bs-info">
          <i className="fas fa-circle-info" aria-hidden />
          <span>{T.lawyerBanner}</span>
        </div>
        <label className="bs-search">
          <i className="fas fa-magnifying-glass" aria-hidden />
          <input
            type="search"
            autoComplete="off"
            placeholder={T.placeholder}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        <div className="bs-cols">
          <section className="bs-panel bs-all">
            <div className="bs-panel-head">
              <i className="fas fa-layer-group" aria-hidden />
              <h3>{T.allClientsTitle}</h3>
              <span className="bs-count">{T.count}</span>
            </div>
            <div className="bs-list">
              {matches.length === 0 ? <div className="bs-none">{T.empty}</div> : matches.map((c) => row(c))}
            </div>
          </section>
          <section className="bs-panel bs-week">
            <div className="bs-panel-head">
              <i className="fas fa-clock-rotate-left" aria-hidden />
              <h3>{T.recentTitle}</h3>
              <span className="bs-count">{T.recentCount(recentClients.length)}</span>
            </div>
            <div className="bs-list">
              {recentClients.length === 0 ? (
                <div className="bs-none">{T.recentEmpty}</div>
              ) : (
                recentClients.map((c) => row(c, { lastTime: c.lastTime, msgCount: c.msgCount }))
              )}
            </div>
          </section>
        </div>
      </div>
    );
  }

  return (
    <div className="modern-portal-client-chat tw-mx-auto tw-flex tw-min-h-full tw-w-full tw-max-w-6xl tw-flex-col tw-bg-[#FDFBF5]">
      <header className="tw-sticky tw-top-0 tw-z-20 tw-border-b tw-border-slate-200 tw-bg-[#FDFBF5]/95 tw-px-4 tw-py-3 tw-backdrop-blur">
        <div className="tw-flex tw-items-center tw-justify-between tw-gap-3">
          {/* Bot icon and Back button swapped per user request.
           *  In RTL `justify-between`, first JSX child = visual RIGHT
           *  and last JSX child = visual LEFT. So:
           *    bot icon (first)  → visual RIGHT side of the header
           *    back button (last) → visual LEFT side of the header
           */}
          <div className="tw-grid tw-h-10 tw-w-10 tw-place-items-center tw-rounded-full tw-bg-indigo-500 tw-text-white">
            <Bot className="tw-h-5 tw-w-5" />
          </div>
          <div className="tw-flex tw-flex-1 tw-flex-col tw-text-center">
            {/* "חיפוש שיחות לקוחות עם הבוט" — match Global Search title. */}
            <div className="tw-text-[18px] tw-font-[950] tw-tracking-[-0.01em] tw-leading-[1.25] tw-text-slate-900">
              {T.title}
            </div>
            <div className="tw-text-xs tw-text-slate-500">{T.subtitle}</div>
          </div>
          {/* Back button — Global Search styling (white rectangle pill
           *  with `←` arrow + "חזרה" label). Reuses the
           *  `.main-screen-back-btn` class so it picks up the exact
           *  Global Search look. The `.portal-lawyer-search-back`
           *  marker class overrides the base `position: absolute /
           *  top:12 / left:12` so the button stays inline within this
           *  flex header — landing on the LEFT side of the screen in
           *  RTL (last JSX child in `justify-between` = visual left). */}
          <button
            type="button"
            onClick={onBack}
            aria-label={T.back}
            title={T.back}
            className="main-screen-back-btn portal-lawyer-search-back"
          >
            <i className="fas fa-arrow-left" />
            <span>{T.back}</span>
          </button>
        </div>
      </header>
      <div className="tw-flex tw-items-center tw-justify-center tw-gap-2 tw-border-b tw-border-amber-200 tw-bg-amber-50 tw-px-4 tw-py-2 tw-text-xs tw-font-medium tw-text-amber-800">
        <ShieldCheck className="tw-h-4 tw-w-4" />
        {T.lawyerBanner}
      </div>
      <div className="tw-p-5 lawyer-search-body">
        {/* Search box: on desktop, constrained to the SAME width as the
         * right-hand clients list (column 1 of the dual-list grid below)
         * so it doesn't visually cross the vertical divider into the
         * recent-activity column. Mobile keeps it full width. The skin
         * here is light green per the user's request — emerald-50 surface
         * with emerald-300 border + emerald-500 focus ring.
         * The `lawyer-search-search-strip` marker class makes this
         * row a non-scrolling flex item via CSS (sticky search). */}
        <div className="tw-grid tw-grid-cols-1 lg:tw-grid-cols-2 lg:tw-gap-[2cm] lawyer-search-search-strip">
          <SearchBox
            placeholder={T.placeholder}
            value={query}
            onChange={setQuery}
            className="tw-border-emerald-300 tw-bg-emerald-100 focus-within:tw-border-emerald-500 focus-within:tw-ring-emerald-100"
            inputClassName="tw-appearance-none tw-text-emerald-900 placeholder:tw-text-emerald-700/70 [&::-webkit-search-cancel-button]:tw-hidden [&::-webkit-search-decoration]:tw-hidden"
            // Inline style ALWAYS beats CSS — guarantees the input body
            // (where the "search by..." placeholder shows) is light green,
            // even if a browser UA stylesheet or autofill paints it white.
            inputStyle={{
              backgroundColor: '#D1FAE5', // tailwind emerald-100
              color: '#064E3B',            // tailwind emerald-900 for typed text
            }}
          />
        </div>
        {/* Two-column layout with a 2cm gap between the lists on desktop.
         * Centered vertical divider line lives inside the gap (absolutely
         * positioned at left:50%) so the visible distance between the
         * lists is exactly 1cm + line + 1cm = 2cm. Mobile collapses to
         * one column and the divider disappears. Every ROW now carries
         * its own outer border + rounded corners + small gap between
         * rows — no more divide-y stripes (which made some rows look
         * bordered and others not).
         * The `lawyer-search-results` marker class makes this block
         * the scroll body via CSS (search above stays sticky). */}
        <div className="tw-relative tw-mt-5 tw-grid tw-grid-cols-1 tw-gap-5 lg:tw-grid-cols-2 lg:tw-gap-[2cm] lawyer-search-results">
          {/* Vertical divider — only on desktop, dead center of the
           * 2cm column-gap. `pointer-events-none` so it never blocks
           * clicks on the rows. */}
          <div
            aria-hidden="true"
            className="tw-pointer-events-none tw-absolute tw-inset-y-0 tw-left-1/2 tw-hidden tw-w-px -tw-translate-x-1/2 tw-bg-slate-300 lg:tw-block"
          />

          {/* Column 1 (DOM-first → RIGHT in RTL on desktop): all matching
           * clients from the search box.
           * Mobile (single-column stack): `tw-order-2` so this section
           * appears BELOW the recent-week list per user request.
           * Desktop (`lg:`): order reset to 0 so DOM order applies and
           * this section stays on the visual right. */}
          <section className="tw-flex tw-flex-col tw-order-2 lg:tw-order-none">
            <div className="tw-mb-3 tw-flex tw-items-center tw-justify-between tw-px-1">
              <h2 className="tw-text-sm tw-font-bold tw-text-indigo-900">
                {T.allClientsTitle}
              </h2>
              <span className="tw-text-xs tw-text-slate-500">{T.count}</span>
            </div>
            <div className="tw-flex tw-flex-col tw-gap-2">
              {matches.length === 0 ? (
                <div className="tw-rounded-2xl tw-border tw-border-slate-200 tw-bg-[#FDFBF5] tw-p-6 tw-text-center tw-text-sm tw-text-slate-400">
                  {T.empty}
                </div>
              ) : (
                matches.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onPick(c)}
                    className="tw-flex tw-w-full tw-items-center tw-gap-3 tw-rounded-2xl tw-border tw-border-slate-200 tw-bg-[#FDFBF5] tw-p-4 tw-text-start tw-transition hover:tw-bg-[#F8F2E4]"
                  >
                    <Avatar label={c.avatar} />
                    <div className="tw-min-w-0 tw-flex-1">
                      <div className="tw-flex tw-items-center tw-gap-2">
                        <div className="tw-truncate tw-font-semibold">{c.name}</div>
                        {c.status === 'online' && (
                          <span className="tw-h-2 tw-w-2 tw-rounded-full tw-bg-emerald-500" />
                        )}
                      </div>
                      <div className="tw-truncate tw-text-xs tw-text-slate-500">
                        {T.lastCaseLabel} {c.caseType} · {c.caseNo}
                      </div>
                    </div>
                    <MessageCircle className="tw-h-5 tw-w-5 tw-text-indigo-600" />
                  </button>
                ))
              )}
            </div>
          </section>

          {/* Column 2 (DOM-second → LEFT in RTL on desktop): clients who
           * chatted with the bot in the last 7 days. Each row has its
           * own indigo-tinted bordered card to match the right list's
           * box pattern while staying visually distinct.
           * Mobile (single-column stack): `tw-order-1` so this section
           * appears ABOVE the all-clients list per user request.
           * Desktop (`lg:`): order reset to 0 so DOM order applies and
           * this section stays on the visual left. */}
          <section className="tw-flex tw-flex-col tw-order-1 lg:tw-order-none">
            <div className="tw-mb-3 tw-flex tw-items-center tw-justify-between tw-px-1">
              <h2 className="tw-text-sm tw-font-bold tw-text-indigo-900">
                {T.recentTitle}
              </h2>
              <span className="tw-text-xs tw-text-slate-500">
                {T.recentCount(recentClients.length)}
              </span>
            </div>
            <div className="tw-flex tw-flex-col tw-gap-2">
              {recentClients.length === 0 ? (
                <div className="tw-rounded-2xl tw-border tw-border-indigo-200 tw-bg-indigo-50/40 tw-p-6 tw-text-center tw-text-sm tw-text-slate-400">
                  {T.recentEmpty}
                </div>
              ) : (
                recentClients.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onPick(c)}
                    className="tw-flex tw-w-full tw-items-center tw-gap-3 tw-rounded-2xl tw-border tw-border-indigo-200 tw-bg-indigo-50/40 tw-p-4 tw-text-start tw-transition hover:tw-bg-indigo-100/60"
                  >
                    <Avatar label={c.avatar} />
                    <div className="tw-min-w-0 tw-flex-1">
                      <div className="tw-flex tw-items-center tw-gap-2">
                        <div className="tw-truncate tw-font-semibold">{c.name}</div>
                        {c.status === 'online' && (
                          <span className="tw-h-2 tw-w-2 tw-rounded-full tw-bg-emerald-500" />
                        )}
                      </div>
                      <div className="tw-truncate tw-text-xs tw-text-slate-500">
                        {T.lastCaseLabel} {c.caseType} · {c.caseNo}
                      </div>
                      <div className="tw-mt-1 tw-flex tw-items-center tw-gap-2 tw-text-[11px] tw-text-indigo-700">
                        <span>{formatRelative(c.lastTime)}</span>
                        <span aria-hidden="true">·</span>
                        <span>{T.msgsLabel(c.msgCount)}</span>
                      </div>
                    </div>
                    <MessageCircle className="tw-h-5 tw-w-5 tw-text-indigo-600" />
                  </button>
                ))
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}

function BotChatScreen({
  onBack,
  lang,
  lawyerView = false,
  client = null,
  onOpenClientChat,
}: {
  onBack: () => void;
  lang: Lang;
  lawyerView?: boolean;
  client?: ClientRow | null;
  onOpenClientChat?: () => void;
}) {
  const { state, dispatch } = useAppState();
  const { t } = useT();
  const modalStack = useModalStack();
  const goToTab = (tab: string) => dispatch({ type: 'SET_TAB', tab });
  // The bot converses with clients in Hebrew or Arabic only.
  const botLang = lang === 'ar' ? 'ar' : 'he';
  // labels inside an answer follow the answer's language, not the screen's
  const tBot = (key: string) => translate(key, botLang);
  // Conversations held on other devices (the client's phone) come from the
  // office's database.
  const botHistoryVersion = useBotHistoryVersion();
  useBotHistoryPull(!!client);

  // Defense in depth: if we somehow reached the bot screen in client
  // mode without a verified client identity (e.g. a future code path
  // sets screen='bot' before auth), refuse to render the bot UI. The
  // BotLoginScreen already gates this, but we never want unauthorised
  // access to another client's case/document data.
  const unauthorised = !lawyerView && !client;

  // Bot history for the active client — kept in component state so a new
  // Q+A appended from this screen shows up immediately, while still being
  // persisted to localStorage by addPortalBotHistory.
  const [history, setHistory] = useState<PortalBotHistoryItem[]>(() =>
    client ? portalHistoryForClient(client.id) : [],
  );
  const [pending, setPending] = useState(false);
  // Set of docIds this client has already downloaded via [[DOC:..]]
  // bot links. Read from localStorage on mount + after each successful
  // open. Lawyer view consults this to badge previously-downloaded
  // links with a red "file downloaded" indicator next to the file name.
  const [downloadedDocIds, setDownloadedDocIds] = useState<Set<string>>(() =>
    client ? downloadedDocIdsForClient(client.id) : new Set(),
  );
  useEffect(() => {
    setHistory(client ? portalHistoryForClient(client.id) : []);
    setDownloadedDocIds(
      client ? downloadedDocIdsForClient(client.id) : new Set(),
    );
  }, [client?.id, botHistoryVersion]);

  // Welcome splash: show the greeting card for 5s after the client lands on
  // the screen, then hide it so the questions/answers area fills its place.
  // Applies to every layout — the card is a greeting, not a permanent panel.
  const [showWelcome, setShowWelcome] = useState(true);
  useEffect(() => {
    if (typeof window === 'undefined') return;
    setShowWelcome(true);
    const id = window.setTimeout(() => setShowWelcome(false), 5000);
    return () => window.clearTimeout(id);
  }, [client?.id]);

  // Ask the bot a question on behalf of the current client.
  //
  // Path A (preferred): POST to /api/bot, which calls Claude Haiku with
  // the client's scoped data and returns a real LLM answer.
  // Path B (fallback): if the API is down / not configured (e.g. the
  // static export build with no server, or a missing ANTHROPIC_API_KEY),
  // fall back to the local pattern-matched portalBotAnswer so the screen
  // never goes blank. Both paths persist Q+A to localStorage so the
  // lawyer view sees the conversation.
  const runQuery = async (question: string) => {
    if (!client) return;
    if (pending) return;
    const text = String(question || '').trim();
    if (!text) return;

    const scopedClientRecord = state.clients.find((c) => c.id === client.id);
    if (!scopedClientRecord) return;

    const scopedContext = {
      client: {
        id: scopedClientRecord.id,
        name: scopedClientRecord.name,
        nameAr: scopedClientRecord.nameAr,
        idNumber: scopedClientRecord.idNumber,
        phone: scopedClientRecord.phone,
        email: scopedClientRecord.email,
        address: scopedClientRecord.address,
        addressAr: scopedClientRecord.addressAr,
        notes: scopedClientRecord.notes,
        notesAr: scopedClientRecord.notesAr,
      },
      cases: state.casesArr.filter((c) => String(c.clientId) === String(client.id)),
      events: state.eventsList.filter((e) => {
        const clientCaseIds = new Set(
          state.casesArr
            .filter((c) => String(c.clientId) === String(client.id))
            .map((c) => String(c.id)),
        );
        return (
          String(e.clientId) === String(client.id) || clientCaseIds.has(String(e.caseId))
        );
      }),
      finances: state.finances.filter((f) => {
        const clientCaseIds = new Set(
          state.casesArr
            .filter((c) => String(c.clientId) === String(client.id))
            .map((c) => String(c.id)),
        );
        return clientCaseIds.has(String(f.caseId));
      }),
      documents: state.documentsArr.filter((d) => {
        const clientCaseIds = new Set(
          state.casesArr
            .filter((c) => String(c.clientId) === String(client.id))
            .map((c) => String(c.id)),
        );
        return (
          String(d.clientId) === String(client.id) || clientCaseIds.has(String(d.caseId))
        );
      }),
      tasks: state.tasksArr.filter((tk) => {
        const clientCaseIds = new Set(
          state.casesArr
            .filter((c) => String(c.clientId) === String(client.id))
            .map((c) => String(c.id)),
        );
        return (
          String(tk.clientId) === String(client.id) || clientCaseIds.has(String(tk.caseId))
        );
      }),
      timeline: state.timelineItems.filter((ti) => {
        const clientCaseIds = new Set(
          state.casesArr
            .filter((c) => String(c.clientId) === String(client.id))
            .map((c) => String(c.id)),
        );
        return clientCaseIds.has(String(ti.caseId));
      }),
    };

    setPending(true);
    let answer = '';

    // SHORT-CIRCUIT for questions that need deterministic marker output
    // (document download links, case-selection buttons) — route them to
    // the local portalBotAnswer instead of the LLM. The local handler
    // has direct access to state with exact ids, and emits reliable
    // [[DOC:<id>|<fileName>]] / [[CASE:<id>|<name>]] markers the UI
    // turns into clickable blue links. Claude tends to paraphrase or
    // skip the marker syntax even with explicit prompt instructions,
    // so we don't round-trip these question kinds through the LLM.
    if (isDocumentQuestion(text) || isCaseStatusQuestion(text)) {
      answer = portalBotAnswer(client.id, text, {
        lang: botLang,
        clients: state.clients,
        cases: state.casesArr,
        events: state.eventsList,
        timeline: state.timelineItems,
        finances: state.finances,
        documents: state.documentsArr,
        tasks: state.tasksArr,
        t: tBot,
      });
    }

    try {
      // Only call the LLM if the local handler didn't already answer.
      if (!answer) {
        // The bot route needs either the client's signed portal link or an
        // office login; the office contact details make the bot give THIS
        // client's office, not the operator's.
        const resp = await fetch('/api/bot', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(getPortalToken() ? { 'X-Portal-Token': getPortalToken() } : officeAuthHeader()),
          },
          body: JSON.stringify({
            office: getPortalOffice() || undefined,
            clientId: client.id,
            question: text,
            history: portalHistoryForClient(client.id).map((h) => ({
              question: h.question,
              answer: h.answer,
              time: h.time,
            })),
            scopedContext,
            lang: botLang,
          }),
        });
        if (!resp.ok) throw new Error('api_unavailable');
        const data = (await resp.json()) as { answer?: string };
        answer = (data.answer || '').trim();
        if (!answer) throw new Error('empty_answer');
      }
    } catch {
      // Fallback to the local pattern-matched answer so the chat keeps
      // working when the API isn't reachable.
      answer = portalBotAnswer(client.id, text, {
        lang: botLang,
        clients: state.clients,
        cases: state.casesArr,
        events: state.eventsList,
        timeline: state.timelineItems,
        finances: state.finances,
        documents: state.documentsArr,
        tasks: state.tasksArr,
        t: tBot,
      });
    } finally {
      addPortalBotHistory(client.id, text, answer, state.clients, botLang);
      setHistory(portalHistoryForClient(client.id));
      setPending(false);
    }
  };

  const isBotInteractive = !lawyerView && !!client;

  // When the lawyer has picked a client every action below is scoped to
  // that client: case-related buttons open *their* case modal, document
  // buttons open *their* client detail (which lists every doc tied to
  // them), finance switches to *their* case financial view, and "open
  // chat" jumps to *their* chat screen — never the generic tab.
  const scopedClient =
    lawyerView && client ? state.clients.find((c) => c.id === client.id) : null;
  const scopedFirstCase = scopedClient
    ? state.casesArr.find((c) => c.clientId === scopedClient.id)
    : null;

  const openClientCase = () => {
    if (scopedFirstCase) {
      modalStack.open(<CaseDetail caseId={scopedFirstCase.id} />);
    } else if (scopedClient) {
      modalStack.open(<ClientDetail clientId={scopedClient.id} />);
    }
  };
  const openClientDetail = () => {
    if (scopedClient) modalStack.open(<ClientDetail clientId={scopedClient.id} />);
  };
  const openClientFinance = () => {
    if (scopedFirstCase) {
      dispatch({ type: 'SET_FINANCE_CASE', caseId: scopedFirstCase.id });
      dispatch({ type: 'SET_TAB', tab: 'financeDetail' });
    } else if (scopedClient) {
      modalStack.open(<ClientDetail clientId={scopedClient.id} />);
    }
  };
  const openClientChat = () => {
    if (onOpenClientChat) onOpenClientChat();
    else onBack();
  };

  /**
   * "Contact the office" action when the authenticated client clicks the
   * "open chat / contact lawyer" button in the bot UI. We deliberately
   * don't navigate to the lawyer-facing ClientChatScreen (its sidebars
   * dispatch SET_TAB into global tabs that expose other clients' data).
   * Instead we append a synthetic Q+A directly to the bot transcript with
   * clickable contact info — WhatsApp jumps into the client's chat in the
   * WhatsApp center (lawyer view) or opens wa.me/<office> (client view),
   * the phone is a tel: link, and the email is a mailto: link.
   */
  const askContactOffice = () => {
    if (!client) return;
    const question = botLang === 'ar'
      ? 'كيف يمكنني التواصل مع المحامي؟'
      : 'איך אפשר ליצור קשר עם המשרד?';
    const lines = botLang === 'ar'
      ? [
          'للتواصل مع المكتب:',
          '',
          '• واتساب: [[WHATSAPP:' + client.id + '|WhatsApp]]',
          '• هاتف: [[TEL:02-6288479]]',
          '• بريد إلكتروني: [[MAIL:sharifashraf@gmail.com]]',
          "• العنوان: شارع هاسوريغ 2، الطابق الرابع، القدس",
        ]
      : [
          'ליצירת קשר עם המשרד:',
          '',
          '• ווצאפ: [[WHATSAPP:' + client.id + '|WhatsApp]]',
          '• טלפון: [[TEL:02-6288479]]',
          '• אימייל: [[MAIL:sharifashraf@gmail.com]]',
          "• כתובת: רח' הסורג 2, קומה ד', ירושלים",
        ];
    const answer = lines.join('\n');
    addPortalBotHistory(client.id, question, answer, state.clients, botLang);
    setHistory(portalHistoryForClient(client.id));
  };

  const lawyerTitle =
    lang === 'ar'
      ? client
        ? `محادثة الموكل — ${client.name}`
        : 'محادثات الموكلين'
      : lang === 'en'
        ? client
          ? `Client conversation — ${client.name}`
          : 'Client conversations with the bot'
        : client
          ? `שיחת הלקוח — ${client.name}`
          : 'שיחות לקוחות עם הבוט';
  const T = {
    title: lawyerView ? lawyerTitle : pick(lang, 'בוט הלקוחות', 'بوت الموكلين', 'Client bot'),
    online: pick(lang, 'מחובר', 'متصل', 'Online'),
    lawyerBanner:
      lang === 'ar'
        ? client
          ? `وضع العرض — محامي: قراءة محادثة ${client.name} مع البوت`
          : 'وضع العرض — محامي: قراءة المحادثة فقط، بدون إرسال رسائل'
        : lang === 'en'
          ? client
            ? `View mode — lawyer: reading ${client.name}'s conversation with the bot`
            : 'View mode — lawyer: reading the conversation only, without sending messages'
          : client
            ? `מצב צפייה — עורך דין: קריאת השיחה של ${client.name} עם הבוט`
            : 'מצב צפייה — עורך דין: קריאת השיחה בלבד, ללא שליחת הודעות',
    suggestions: scopedClient
      ? ([
          [pick(lang, 'מה מצב התיק שלי?', 'ما حالة ملفي؟', 'What is the status of my case?'), openClientCase],
          [pick(lang, 'מתי הדיון הבא?', 'متى الجلسة القادمة؟', 'When is the next hearing?'), openClientCase],
          [pick(lang, 'הורדת מסמך אחרון בתיק', 'تنزيل آخر مستند في الملف', 'Download the latest document in the case'), openClientDetail],
          [pick(lang, 'צור קשר עם המשרד', 'تواصل مع المحامي', 'Contact the office'), openClientChat],
        ] as const)
      : isBotInteractive
        ? ([
            [
              pick(lang, 'מה מצב התיק שלי?', 'ما حالة ملفي؟', 'What is the status of my case?'),
              () => runQuery(portalBotQuickQuestion('summary', botLang)),
            ],
            [
              pick(lang, 'מתי הדיון הבא?', 'متى الجلسة القادمة؟', 'When is the next hearing?'),
              () => runQuery(portalBotQuickQuestion('hearings', botLang)),
            ],
            [
              pick(lang, 'הורדת מסמך אחרון בתיק', 'تنزيل آخر مستند في الملف', 'Download the latest document in the case'),
              () => runQuery(portalBotQuickQuestion('documents', botLang)),
            ],
            [
              pick(lang, 'צור קשר עם המשרד', 'تواصل مع المحامي', 'Contact the office'),
              askContactOffice,
            ],
          ] as const)
        : ([
            [pick(lang, 'מה מצב התיק שלי?', 'ما حالة ملفي؟', 'What is the status of my case?'), () => goToTab('cases')],
            [pick(lang, 'מתי הדיון הבא?', 'متى الجلسة القادمة؟', 'When is the next hearing?'), () => goToTab('calendar')],
            [pick(lang, 'הורדת מסמך אחרון בתיק', 'تنزيل آخر مستند في الملف', 'Download the latest document in the case'), () => goToTab('documents')],
            [pick(lang, 'צור קשר עם המשרד', 'تواصل مع المحامي', 'Contact the office'), onBack],
          ] as const),
    actions: scopedClient
      ? ([
          [User, pick(lang, 'מצב התיק', 'حالة الملف', 'Case status'), openClientCase],
          [CalendarDays, pick(lang, 'מועדים קרובים', 'المواعيد القادمة', 'Upcoming dates'), openClientCase],
          [FileText, pick(lang, 'מסמכים', 'مستندات', 'Documents'), openClientDetail],
          [WalletCards, pick(lang, 'תשלומים', 'مدفوعات', 'Payments'), openClientFinance],
          [MessageCircle, pick(lang, 'פתיחת שיחה', 'فتح محادثة', 'Open a conversation'), openClientChat],
        ] as const)
      : isBotInteractive
        ? ([
            [
              User,
              pick(lang, 'מצב התיק', 'حالة الملف', 'Case status'),
              () => runQuery(portalBotQuickQuestion('summary', botLang)),
            ],
            [
              CalendarDays,
              pick(lang, 'מועדים קרובים', 'المواعيد القادمة', 'Upcoming dates'),
              () => runQuery(portalBotQuickQuestion('hearings', botLang)),
            ],
            [
              FileText,
              pick(lang, 'מסמכים', 'مستندات', 'Documents'),
              () => runQuery(portalBotQuickQuestion('documents', botLang)),
            ],
            [
              WalletCards,
              pick(lang, 'תשלומים', 'مدفوعات', 'Payments'),
              () => runQuery(portalBotQuickQuestion('fees', botLang)),
            ],
            [
              MessageCircle,
              pick(lang, 'פתיחת שיחה', 'فتح محادثة', 'Open a conversation'),
              askContactOffice,
            ],
          ] as const)
        : ([
            [User, pick(lang, 'מצב התיק', 'حالة الملف', 'Case status'), () => goToTab('cases')],
            [CalendarDays, pick(lang, 'מועדים קרובים', 'المواعيد القادمة', 'Upcoming dates'), () => goToTab('calendar')],
            [FileText, pick(lang, 'מסמכים', 'مستندات', 'Documents'), () => goToTab('documents')],
            [WalletCards, pick(lang, 'תשלומים', 'مدفوعات', 'Payments'), () => goToTab('finance')],
            [MessageCircle, pick(lang, 'פתיחת שיחה', 'فتح محادثة', 'Open a conversation'), onBack],
          ] as const),
  };
  // Hard gate: if somehow we landed on this screen in client mode
  // without an authenticated client (no `client` prop), refuse to
  // render the bot UI. portalBotAnswer's clientId scoping would
  // otherwise short-circuit to "no client" anyway, but we don't want
  // to even expose the action buttons or the composer — they'd lead
  // to a UI that hints at other clients' data through the bot.
  if (unauthorised) {
    return (
      <div className="tw-mx-auto tw-flex tw-min-h-full tw-w-full tw-max-w-md tw-flex-col tw-items-center tw-justify-center tw-gap-4 tw-bg-[#FDFBF5] tw-p-6 tw-text-center">
        <ShieldCheck className="tw-h-10 tw-w-10 tw-text-amber-600" />
        <div className="tw-text-base tw-font-semibold tw-text-slate-800">
          {pick(lang, 'הסשן לא מאומת.', 'الجلسة غير مصادق عليها.', 'The session is not verified.')}
        </div>
        <div className="tw-text-sm tw-text-slate-500">
          {pick(lang, 'נא להתחבר באמצעות תעודת זהות ומספר טלפון כדי לצפות בתיק שלך.', 'يرجى تسجيل الدخول برقم الهوية ورقم الهاتف للاطلاع على ملفك.', 'Please sign in with your ID number and phone number to view your case.')}
        </div>
        <button
          type="button"
          onClick={onBack}
          className="tw-mt-2 tw-rounded-2xl tw-bg-slate-950 tw-px-5 tw-py-3 tw-text-sm tw-font-semibold tw-text-white"
        >
          {pick(lang, 'חזרה לכניסה', 'رجوع لتسجيل الدخول', 'Back to sign-in')}
        </button>
      </div>
    );
  }

  const greet = portalBotText('initial', botLang);
  // Render history oldest-first (addPortalBotHistory unshifts newest, so
  // we reverse the working copy for chat-style display).
  const orderedHistory = [...history].reverse();
  // Office time, like every other time in the app. An unreadable timestamp
  // shows nothing rather than breaking the transcript.
  const formatBubbleTime = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : formatHM(d);
  };
  const dayOf = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? '' : formatDMY(d);
  };
  // "Conversation started · 03.12.2026" — placed before the first question of
  // every day the client talked to the bot, so the transcript shows when each
  // visit took place (the bubbles themselves carry only the hour).
  const dayHeader = (i: number) => {
    const day = dayOf(orderedHistory[i].time);
    if (!day || (i > 0 && dayOf(orderedHistory[i - 1].time) === day)) return null;
    return (
      <div className="tw-flex tw-w-full tw-justify-center">
        <div className="tw-w-fit tw-rounded-full tw-bg-slate-100 tw-px-4 tw-py-1 tw-text-xs tw-font-medium tw-text-slate-500">
          {(pick(lang, 'תחילת השיחה', 'بداية المحادثة', 'Conversation started')) + ' · ' + day}
        </div>
      </div>
    );
  };

  // Handle a double-click on a blue file-name link in a bot answer.
  //   • CLIENT VIEW (the bot chatting with a client): save the file STRAIGHT to
  //     the client's device — no in-app preview. The client just wants the file.
  //   • LAWYER VIEW (reviewing a client's transcript): keep the in-app preview so
  //     the lawyer can eyeball what the bot offered.
  const openDocById = (docId: string) => {
    const doc = state.documentsArr.find((d) => String(d.id) === String(docId));
    if (!doc) {
      window.alert(
        pick(lang, 'מסמך זה אינו זמין יותר.', 'لم يعد هذا المستند متاحاً.', 'This document is no longer available.'),
      );
      return;
    }
    if (!doc.relativePath) {
      window.alert(
        pick(lang, 'לא נשמר קובץ עבור מסמך זה.', 'لم يتم حفظ ملف لهذا المستند.', 'No file was saved for this document.'),
      );
      return;
    }

    // Record that this document was accessed so the lawyer-view bot screen can
    // badge the [[DOC:id|name]] link in this client's transcript.
    const recordAccess = () => {
      if (!client) return;
      recordPortalBotDownload(String(client.id), docId, doc.fileName || '');
      setDownloadedDocIds(downloadedDocIdsForClient(String(client.id)));
    };

    if (!lawyerView) {
      // Client view — download to the device. Only badge it as downloaded once
      // the bytes actually reach the client.
      void downloadFilingDocument(doc, lang === 'ar' ? 'ar' : 'he').then((ok) => {
        if (ok) {
          recordAccess();
        } else {
          window.alert(
            pick(lang, 'הורדת המסמך נכשלה. נסה שוב.', 'تعذّر تنزيل المستند. حاول مرة أخرى.', 'The document could not be downloaded. Try again.'),
          );
        }
      });
      return;
    }

    // Lawyer view — keep the in-app preview. Not recorded: the "downloaded"
    // mark says the CLIENT took the file, not that the office looked at it.
    modalStack.open(<DocumentPreviewModal doc={doc} />);
  };

  // Append a per-case status summary as a fresh Q+A to the chat
  // history when the client clicks a [[CASE:<id>|...]] button in
  // a previous bot answer. The summary is built locally from
  // `caseStatusSummary` (same data the Case Detail screen reads)
  // and stays consistent with what the bot would say if the client
  // typed the case-status question directly.
  const showCaseStatus = (caseId: string) => {
    if (!client) return;
    const c = state.casesArr.find((x) => String(x.id) === String(caseId));
    if (!c) return;
    const niceName = (caseName(c, botLang) || '-') + ' (' + (c.caseNumber || '-') + ')';
    const question =
      botLang === 'ar'
        ? `حالة القضية ${niceName}`
        : `מצב התיק ${niceName}`;
    const answer = caseStatusSummary(caseId, {
      lang: botLang,
      cases: state.casesArr,
      events: state.eventsList,
      finances: state.finances,
      documents: state.documentsArr,
      tasks: state.tasksArr,
      timeline: state.timelineItems,
      t: tBot,
    });
    addPortalBotHistory(client.id, question, answer, state.clients, botLang);
    setHistory(portalHistoryForClient(client.id));
  };

  // Open the WhatsApp chat for the given client. Whenever the parent
  // wired `onOpenClientChat` (now wired for BOTH lawyer view AND the
  // authenticated client view per the user's contact-office flow), we
  // navigate INSIDE the app to ClientChatScreen with that client
  // pre-selected — so the client lands on their own WhatsApp thread
  // with the office instead of a generic external wa.me page.
  // Fallback (no onOpenClientChat wired): open wa.me with the office
  // phone number so the client can still reach the office.
  const openWhatsAppFor = (whatsappClientId: string) => {
    if (onOpenClientChat) {
      onOpenClientChat();
      return;
    }
    // Office number `02-6288479` → international `+972 2 628 8479`
    // → wa.me path `97226288479` (strip leading 0, prepend country code).
    void whatsappClientId; // reserved for future per-client targeting
    window.open(
      'https://wa.me/97226288479',
      '_blank',
      'noopener,noreferrer',
    );
  };

  // Parse a bot answer body for marker syntax and render each marker
  // as a clickable blue link. Supported markers:
  //   [[DOC:<id>|<displayText>]]      — downloadable document (dbl-click)
  //   [[CASE:<id>|<displayText>]]     — single-case summary follow-up
  //   [[WHATSAPP:<clientId>|<text>]]  — opens that client's WhatsApp chat
  //   [[TEL:<phone>]]                 — tel: link with the phone as text
  //   [[MAIL:<email>]]                — mailto: link with the email as text
  // Everything outside markers is rendered as plain text, so
  // `tw-whitespace-pre-line` on the parent preserves newlines.
  const renderAnswerBody = (text: string): ReactNode[] => {
    const re = /\[\[(DOC|CASE|WHATSAPP|TEL|MAIL):([^|\]]+)(?:\|([^\]]+))?\]\]/g;
    const linkClass =
      'tw-inline tw-cursor-pointer tw-bg-transparent tw-p-0 tw-font-semibold tw-text-blue-600 tw-underline tw-decoration-blue-600 hover:tw-text-blue-800 hover:tw-decoration-blue-800';
    const out: ReactNode[] = [];
    let last = 0;
    let key = 0;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) {
      if (m.index > last) out.push(text.slice(last, m.index));
      const type = m[1];
      const arg = m[2];
      const displayText = m[3] || arg;
      if (type === 'DOC') {
        out.push(
          <button
            key={`doc-${key++}-${arg}`}
            type="button"
            onDoubleClick={() => openDocById(arg)}
            title={
              pick(lang, 'לחץ פעמיים להורדה', 'انقر مرتين للتنزيل', 'Double-click to download')
            }
            className={linkClass}
          >
            {displayText}
          </button>,
        );
        // LAWYER VIEW ONLY — if this client already downloaded the
        // doc, append a red "file downloaded" indicator inline with
        // the file name so the lawyer can see at a glance which
        // suggestions the client acted on. Hidden in client view
        // (the client doesn't need to be told they downloaded their
        // own file).
        if (lawyerView && downloadedDocIds.has(String(arg))) {
          out.push(
            <span
              key={`dlbadge-${key++}-${arg}`}
              className="tw-mx-1 tw-text-xs tw-font-bold tw-text-red-600"
            >
              <i className="fas fa-download" aria-hidden />{' '}
              {pick(lang, 'הקובץ הורד', 'تم تنزيل الملف', 'File downloaded')}
            </span>,
          );
        }
      } else if (type === 'CASE') {
        out.push(
          <button
            key={`case-${key++}-${arg}`}
            type="button"
            onClick={() => showCaseStatus(arg)}
            title={
              pick(lang, 'לחץ להצגת סיכום התיק', 'انقر لعرض ملخص هذه القضية', 'Click to show the case summary')
            }
            className={linkClass}
          >
            {displayText}
          </button>,
        );
      } else if (type === 'WHATSAPP') {
        out.push(
          <button
            key={`wa-${key++}-${arg}`}
            type="button"
            onClick={() => openWhatsAppFor(arg)}
            title={
              pick(lang, 'פתיחת שיחת ווצאפ', 'فتح محادثة واتساب', 'Open a WhatsApp conversation')
            }
            className={linkClass}
          >
            {displayText}
          </button>,
        );
      } else if (type === 'TEL') {
        out.push(
          <a
            key={`tel-${key++}-${arg}`}
            href={`tel:${arg.replace(/\s+/g, '')}`}
            className={linkClass}
            // Force LTR rendering on the phone number itself so the
            // dashes/digits read left-to-right even inside an RTL line.
            dir="ltr"
          >
            {displayText}
          </a>,
        );
      } else if (type === 'MAIL') {
        out.push(
          <a
            key={`mail-${key++}-${arg}`}
            href={`mailto:${arg}`}
            className={linkClass}
            dir="ltr"
          >
            {displayText}
          </a>,
        );
      }
      last = m.index + m[0].length;
    }
    if (last < text.length) out.push(text.slice(last));
    return out;
  };

  // "Classic Design" (Settings → home style = classic), lawyer's read-only
  // view of a client's bot conversation: the same transcript, links and back
  // action in the dark navy + gold look of the office design.
  if (officeMarkup(state.homeStyle) && lawyerView) {
    return (
      <div className="bc-root">
        <div className="bc-art" aria-hidden>
          <img src={state.homeStyle !== 'classic' ? '/classic/modern-clients-art.png' : '/classic/tasks-art-2.jpg'} alt="" />
        </div>
        <header className="bc-hero">
          <i className="far fa-comment-dots bc-hero-fa" aria-hidden />
          <div className="bc-hero-text">
            <h2 className="bc-h">{pick(lang, 'שיחת הלקוח עם הבוט', 'محادثة الموكل مع البوت', "The client's conversation with the bot")}</h2>
            <span className="bc-rule" aria-hidden />
            <p className="bc-sub">
              {pick(lang, 'עיון וצפייה בשיחת הלקוח עם העוזר החכם', 'مراجعة واستعراض محادثة الموكل مع المساعد الذكي', "Review the client's conversation with the smart assistant")}
            </p>
          </div>
        </header>
        <div className="bc-box">
          <div className="bc-head">
            <span className="bc-head-av" aria-hidden>
              <i className="fas fa-robot" />
            </span>
            <span className="bc-head-text">
              <b>{T.title}</b>
              <small>
                <span className="bc-dot" aria-hidden />
                {T.online}
              </small>
            </span>
            <button type="button" className="bc-back" onClick={onBack} aria-label={pick(lang, 'חזרה', 'رجوع', 'Back')} title={pick(lang, 'חזרה', 'رجوع', 'Back')}>
              <i className="fas fa-arrow-left" aria-hidden />
              <span>{pick(lang, 'חזרה', 'رجوع', 'Back')}</span>
            </button>
          </div>
          <div className="bc-note">
            <i className="fas fa-shield-halved" aria-hidden />
            <span>{T.lawyerBanner}</span>
          </div>
          <div className="bc-msgs">
            <div className="bc-msg bc-bot">
              <span className="bc-av" aria-hidden><i className="fas fa-robot" /></span>
              <div className="bc-say">{greet}</div>
            </div>
            {orderedHistory.map((h, i) => (
              <div key={h.id} className="bc-pair">
                {dayHeader(i)}
                <div className="bc-msg bc-client">
                  <span className="bc-av" aria-hidden><i className="far fa-user" /></span>
                  <div className="bc-say">
                    {h.question}
                    <time>{formatBubbleTime(h.time)}</time>
                  </div>
                </div>
                <div className="bc-msg bc-bot">
                  <span className="bc-av" aria-hidden><i className="fas fa-robot" /></span>
                  <div className="bc-say">
                    {renderAnswerBody(h.answer)}
                    <time>{formatBubbleTime(h.time)}</time>
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="bc-foot">
            <i className="fas fa-circle-info" aria-hidden />
            <span>{pick(lang, 'מצב קריאה בלבד — לא ניתן לשלוח הודעות חדשות', 'وضع القراءة فقط — لا يمكن إرسال رسائل جديدة', 'Read-only mode — new messages cannot be sent')}</span>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="modern-portal-bot-chat tw-mx-auto tw-flex tw-min-h-full tw-w-full tw-max-w-4xl tw-flex-col tw-bg-[#FDFBF5]">
      <header className="tw-sticky tw-top-0 tw-z-20 tw-border-b tw-border-slate-200 tw-bg-[#FDFBF5]/95 tw-px-4 tw-py-3 tw-backdrop-blur">
        <div className="tw-relative tw-flex tw-items-center tw-justify-between">
          <div className="tw-grid tw-h-10 tw-w-10 tw-place-items-center tw-rounded-full tw-bg-indigo-500 tw-text-white">
            <Bot className="tw-h-5 tw-w-5" />
          </div>
          <div
            className="tw-pointer-events-none tw-absolute tw-left-1/2 tw-top-1/2 tw-text-center"
            style={{ transform: 'translate(-50%, -50%)' }}
          >
            {/* Bot chat title — match Global Search title. */}
            <div className="tw-text-[18px] tw-font-[950] tw-tracking-[-0.01em] tw-leading-[1.25] tw-text-slate-900">
              {T.title}
            </div>
            <div className="tw-text-xs tw-text-emerald-600">{T.online}</div>
          </div>
          <button
            type="button"
            onClick={onBack}
            aria-label={pick(lang, 'חזרה', 'رجوع', 'Back')}
            title={pick(lang, 'חזרה', 'رجوع', 'Back')}
            className="main-screen-back-btn portal-bot-chat-back-mobile"
          >
            <i className="fas fa-arrow-left" />
            <span>{pick(lang, 'חזרה', 'رجوع', 'Back')}</span>
          </button>
        </div>
      </header>
      {/* Back arrow — visually identical to Global Search
       *  `.main-screen-back-btn` (white pill, slate border, dark
       *  text + arrow, hover inverts). Anchored 0.25cm from the
       *  top-left of the bot chat container via the
       *  `.portal-bot-chat-back` CSS hook in globals.css. */}
      {lawyerView && (
        <div className="tw-flex tw-items-center tw-justify-center tw-gap-2 tw-border-b tw-border-amber-200 tw-bg-amber-50 tw-px-4 tw-py-2 tw-text-xs tw-font-medium tw-text-amber-800">
          <ShieldCheck className="tw-h-4 tw-w-4" />
          {T.lawyerBanner}
        </div>
      )}
      {/* Welcome card — greets the authenticated client by name and tells
          them what the bot can answer. Shown only when a real client is
          using the bot (non-lawyer mode), not in lawyer-view. */}
      {isBotInteractive && client && showWelcome && (
        <div className="tw-border-b tw-border-slate-100 tw-bg-indigo-50/40 tw-p-5">
          <div className="tw-mx-auto tw-max-w-3xl">
            <div className="tw-mb-2 tw-flex tw-items-center tw-gap-2 tw-text-base tw-font-bold tw-text-indigo-900">
              <Bot className="tw-h-5 tw-w-5" />
              {pick(lang, `שלום ${client.name}, ברוך הבא לבוט הלקוחות`, `مرحباً ${client.name}، أهلاً بك في بوت الموكلين`, `Hello ${client.name}, welcome to the client bot`)}
            </div>
            <div className="tw-mb-3 tw-text-sm tw-leading-6 tw-text-slate-700">
              {pick(lang, 'אני העוזר האוטומטי שלך לגישה מהירה למידע על התיק שלך. אפשר לשאול אותי על:', 'أنا مساعدك الآلي للوصول السريع إلى معلومات ملفك. يمكنك سؤالي عن:', 'I am your automated assistant for quick access to information about your case. You can ask me about:')}
            </div>
            <ul className="tw-grid tw-grid-cols-1 tw-gap-x-6 tw-gap-y-1 tw-text-sm tw-text-slate-600 sm:tw-grid-cols-2">
              <li className="tw-flex tw-items-center tw-gap-2">
                <User className="tw-h-4 tw-w-4 tw-text-indigo-600" />
                {pick(lang, 'מצב התיק שלך ופרטיו', 'حالة ملفك وتفاصيله', 'The status and details of your case')}
              </li>
              <li className="tw-flex tw-items-center tw-gap-2">
                <CalendarDays className="tw-h-4 tw-w-4 tw-text-indigo-600" />
                {pick(lang, 'דיונים ומועדים קרובים', 'الجلسات والمواعيد القادمة', 'Hearings and upcoming dates')}
              </li>
              <li className="tw-flex tw-items-center tw-gap-2">
                <WalletCards className="tw-h-4 tw-w-4 tw-text-indigo-600" />
                {pick(lang, 'שכר טרחה, תשלומים ויתרת חוב', 'الأتعاب، المدفوعات ورصيد الدين', 'Fees, payments and the outstanding balance')}
              </li>
              <li className="tw-flex tw-items-center tw-gap-2">
                <FileText className="tw-h-4 tw-w-4 tw-text-indigo-600" />
                {pick(lang, 'המסמכים השמורים בתיק שלך', 'المستندات المحفوظة في ملفك', 'The documents saved in your case')}
              </li>
              <li className="tw-flex tw-items-center tw-gap-2">
                <MessageCircle className="tw-h-4 tw-w-4 tw-text-indigo-600" />
                {pick(lang, 'איך ליצור קשר עם המשרד', 'كيفية التواصل مع المكتب', 'How to contact the office')}
              </li>
              <li className="tw-flex tw-items-center tw-gap-2">
                <Lock className="tw-h-4 tw-w-4 tw-text-emerald-600" />
                {pick(lang, 'כל המידע מוגבל לתיק האישי שלך בלבד', 'جميع المعلومات مقتصرة على ملفك الشخصي', 'All information is limited to your own case only')}
              </li>
            </ul>
            <div className="tw-mt-3 tw-text-xs tw-leading-5 tw-text-slate-500">
              {pick(lang, 'הבוט אינו מספק ייעוץ משפטי. לשאלות משפטיות, נא ליצור קשר ישיר עם עורך הדין.', 'البوت لا يقدم استشارة قانونية. للأسئلة القانونية، يرجى التواصل مع المحامي مباشرة.', 'The bot does not give legal advice. For legal questions, please contact the lawyer directly.')}
            </div>
          </div>
        </div>
      )}
      <div className="tw-flex-1 tw-space-y-4 tw-overflow-y-auto tw-p-5">
        {/* Initial bot greeting — always shown so the chat doesn't start empty. */}
        <div className="tw-max-w-[80%] tw-whitespace-pre-line tw-rounded-3xl tw-rounded-tr-md tw-bg-slate-100 tw-p-4 tw-text-sm tw-leading-7 tw-text-slate-700">
          {greet}
        </div>

        {/* Saved conversation: oldest-first. Each entry is a client
            question (saturated blue with matching border, end-aligned)
            followed by the bot's answer (neutral slate). The two bubbles
            now use clearly different hues + borders so the dialogue
            scans as two voices, not one. */}
        {orderedHistory.map((h, i) => (
          <div key={h.id} className="tw-space-y-3">
            {dayHeader(i)}
            <div className="tw-flex tw-justify-end">
              <div className="tw-max-w-[78%] tw-whitespace-pre-line tw-rounded-3xl tw-rounded-tl-md tw-border tw-border-blue-300 tw-bg-blue-200 tw-p-4 tw-text-sm tw-leading-7 tw-text-blue-950 tw-shadow-sm">
                {h.question}
                <div className="tw-mt-1 tw-text-xs tw-text-blue-700/70">
                  {formatBubbleTime(h.time)}
                </div>
              </div>
            </div>
            <div className="tw-flex tw-justify-start">
              <div className="tw-max-w-[78%] tw-whitespace-pre-line tw-rounded-3xl tw-rounded-tr-md tw-border tw-border-slate-200 tw-bg-slate-100 tw-p-4 tw-text-sm tw-leading-7 tw-text-slate-700 tw-shadow-sm">
                {renderAnswerBody(h.answer)}
              </div>
            </div>
          </div>
        ))}

        {/* Pending: bot is generating an answer. Animated dots. */}
        {pending && (
          <div className="tw-flex tw-justify-start">
            <div className="tw-flex tw-items-center tw-gap-1 tw-rounded-3xl tw-rounded-tr-md tw-bg-slate-100 tw-px-4 tw-py-3 tw-text-sm tw-text-slate-500 tw-shadow-sm">
              <span className="tw-h-2 tw-w-2 tw-animate-bounce tw-rounded-full tw-bg-slate-400" style={{ animationDelay: '0ms' }} />
              <span className="tw-h-2 tw-w-2 tw-animate-bounce tw-rounded-full tw-bg-slate-400" style={{ animationDelay: '150ms' }} />
              <span className="tw-h-2 tw-w-2 tw-animate-bounce tw-rounded-full tw-bg-slate-400" style={{ animationDelay: '300ms' }} />
            </div>
          </div>
        )}

        {/* Suggestion chips: shown only when the client can actually
            interact (so they fire a real Q+A). Hidden in the lawyer view
            (read-only transcript browsing — the lawyer has no use for
            "what's my case status?" chips) and when there's no client
            identified at all. */}
        {!lawyerView && (
          <div className="tw-grid tw-grid-cols-1 sm:tw-grid-cols-2 tw-gap-3">
            {T.suggestions.map(([item, onClick]) => (
              <button
                key={item}
                type="button"
                onClick={onClick}
                className="tw-rounded-2xl tw-border tw-border-slate-200 tw-bg-[#FDFBF5] tw-px-4 tw-py-4 tw-text-sm tw-font-medium tw-text-slate-800 tw-shadow-sm hover:tw-bg-[#F8F2E4]"
              >
                {item}
              </button>
            ))}
          </div>
        )}
      </div>
      <ChatComposer
        lang={lang}
        bot
        readOnly={lawyerView || pending}
        onSubmit={isBotInteractive ? runQuery : undefined}
      />
    </div>
  );
}

/* ────────────────────────────────────────────────────────── *
 * Reusable parts
 * ────────────────────────────────────────────────────────── */

function Panel({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        'tw-rounded-[32px] tw-border tw-border-slate-200 tw-bg-[#FDFBF5] tw-p-6 tw-shadow-sm',
        className,
      )}
    >
      {children}
    </section>
  );
}

function SearchBox({
  placeholder,
  value,
  onChange,
  className,
  inputClassName,
  inputStyle,
}: {
  placeholder: string;
  value?: string;
  onChange?: (v: string) => void;
  /** Extra Tailwind classes on the outer container — used to recolor
   *  the box per-screen (e.g. light green for the lawyer-search). */
  className?: string;
  /** Extra Tailwind classes on the inner <input>. By default the input
   *  is `bg-transparent` and inherits the outer container's color, but
   *  some browser UAs (notably WebKit on type="search") still paint a
   *  white background inside the input — pass an explicit bg color here
   *  to override that. */
  inputClassName?: string;
  /** Inline style on the inner <input>. Use this when you need an
   *  iron-clad background-color override that beats UA styles on
   *  type="search" (inline styles always win over external CSS). */
  inputStyle?: React.CSSProperties;
}) {
  const baseClass =
    'tw-flex tw-items-center tw-gap-3 tw-rounded-2xl tw-border tw-px-4 tw-shadow-sm focus-within:tw-ring-4';
  // Default neutral skin (white surface, slate border, indigo focus ring).
  const defaultSkin =
    'tw-border-slate-200 tw-bg-white focus-within:tw-border-indigo-500 focus-within:tw-ring-indigo-100';
  const inputBase =
    'tw-h-12 tw-flex-1 tw-text-sm tw-outline-none placeholder:tw-text-slate-400';
  return (
    <div
      className={`${baseClass} ${className ? className : defaultSkin}`}
    >
      <Search className="tw-h-5 tw-w-5 tw-text-slate-400" />
      <input
        type="search"
        placeholder={placeholder}
        value={value}
        onChange={onChange ? (e) => onChange(e.target.value) : undefined}
        autoComplete="off"
        className={`${inputBase} ${inputClassName ? inputClassName : 'tw-bg-transparent'}`}
        style={inputStyle}
      />
    </div>
  );
}

function Avatar({ label }: { label: string }) {
  return (
    <div className="tw-grid tw-h-11 tw-w-11 tw-shrink-0 tw-place-items-center tw-rounded-full tw-bg-slate-900 tw-text-sm tw-font-bold tw-text-white">
      {label}
    </div>
  );
}

/* Client row redesigned: one card per client, with a dedicated chip per
 * active case. Each chip opens that case's WhatsApp thread, so clients
 * with multiple active cases (e.g. alimony + custody) are no longer
 * collapsed to just the first case. */
function ClientChatCard({
  client,
  caseSingular,
  casePlural,
  emptyLabel,
  onOpen,
}: {
  client: ClientRow;
  caseSingular: string;
  casePlural: string;
  emptyLabel: string;
  onOpen: (caseId?: string) => void;
}) {
  const hasCases = client.cases.length > 0;
  const countLabel = client.cases.length === 1 ? caseSingular : casePlural;
  return (
    <div className="tw-group tw-relative tw-overflow-hidden tw-rounded-3xl tw-border tw-border-slate-100 tw-bg-[#FDFBF5] tw-transition hover:tw-border-emerald-200 hover:tw-shadow-sm">
      <div className="tw-flex tw-items-center tw-gap-3 tw-px-4 tw-pt-4">
        <button
          type="button"
          onClick={() => onOpen(client.cases[0]?.id)}
          className="tw-flex tw-min-w-0 tw-flex-1 tw-items-center tw-gap-3 tw-text-start"
          aria-label={client.name}
        >
          <Avatar label={client.avatar} />
          <div className="tw-min-w-0 tw-flex-1">
            <div className="tw-flex tw-items-center tw-gap-2">
              <div className="tw-truncate tw-font-semibold">{client.name}</div>
              {client.status === 'online' && (
                <span className="tw-h-2 tw-w-2 tw-rounded-full tw-bg-emerald-500" />
              )}
            </div>
            <div className="tw-mt-0.5 tw-truncate tw-text-xs tw-text-slate-400">
              {hasCases ? `${client.cases.length} ${countLabel}` : emptyLabel}
            </div>
          </div>
        </button>
        <div className="tw-flex tw-flex-col tw-items-end tw-gap-2 tw-text-xs tw-text-slate-500">
          <span>{client.time}</span>
          {client.unread > 0 && (
            <span className="tw-grid tw-h-6 tw-min-w-[1.5rem] tw-place-items-center tw-rounded-full tw-bg-emerald-500 tw-px-2 tw-text-xs tw-font-bold tw-text-white">
              {client.unread}
            </span>
          )}
        </div>
      </div>
      <div className="tw-flex tw-flex-wrap tw-gap-1.5 tw-px-4 tw-pb-3 tw-pt-3">
        {hasCases ? (
          client.cases.map((cs) => (
            <button
              key={cs.id}
              type="button"
              onClick={() => onOpen(cs.id)}
              className="tw-inline-flex tw-max-w-full tw-items-center tw-gap-1.5 tw-rounded-full tw-border tw-border-slate-200 tw-bg-white tw-px-3 tw-py-1.5 tw-text-xs tw-font-medium tw-text-slate-700 tw-transition hover:tw-border-emerald-300 hover:tw-bg-emerald-50 hover:tw-text-emerald-700"
              title={cs.title}
            >
              <span className="tw-h-1.5 tw-w-1.5 tw-shrink-0 tw-rounded-full tw-bg-emerald-500" />
              <span className="tw-truncate">{cs.title}</span>
              {cs.caseNumber && cs.caseNumber !== cs.title && (
                <span className="tw-shrink-0 tw-text-[10px] tw-font-normal tw-text-slate-400">
                  #{cs.caseNumber}
                </span>
              )}
            </button>
          ))
        ) : (
          <span className="tw-inline-flex tw-items-center tw-rounded-full tw-border tw-border-dashed tw-border-slate-200 tw-px-3 tw-py-1.5 tw-text-xs tw-text-slate-400">
            {emptyLabel}
          </span>
        )}
      </div>
    </div>
  );
}

function CaseDetails({
  lang,
  onOpenCase,
}: {
  lang: Lang;
  onOpenCase?: () => void;
}) {
  const T = {
    title: pick(lang, 'פרטי תיק', 'تفاصيل الملف', 'Case details'),
    status: pick(lang, 'סטטוס', 'الحالة', 'Status'),
    active: pick(lang, 'פעיל', 'نشط', 'Active'),
    lawyer: pick(lang, 'עוה״ד אחראי', 'المحامي المسؤول', 'Lawyer in charge'),
    nextHearing: pick(lang, 'מועד הדיון הבא', 'الجلسة القادمة', 'Next hearing date'),
    opened: pick(lang, 'תאריך פתיחת התיק', 'تاريخ الفتح', 'Case opening date'),
    open: pick(lang, 'צפה בתיק', 'فتح الملف', 'View case'),
  };
  return (
    <Panel className="tw-mb-4 tw-rounded-3xl tw-p-4">
      <h3 className="tw-mb-4 tw-font-bold">{T.title}</h3>
      <InfoRow label={T.status} value={T.active} badge />
      <InfoRow label={T.lawyer} value={pick(lang, 'עו״ד אשרף שריף', 'أ. أشرف شريف', 'Adv. Ashraf Sharif')} />
      <InfoRow label={T.nextHearing} value="18.06.2026" />
      <InfoRow label={T.opened} value="12.05.2026" />
      <button
        type="button"
        onClick={onOpenCase}
        className="tw-mt-4 tw-flex tw-w-full tw-items-center tw-justify-center tw-gap-2 tw-rounded-2xl tw-border tw-border-slate-200 tw-px-4 tw-py-3 tw-text-sm tw-font-semibold hover:tw-bg-[#F8F2E4]"
      >
        <FolderOpen className="tw-h-4 tw-w-4" />
        {T.open}
      </button>
    </Panel>
  );
}

function QuickActions({
  lang,
  onSelectCase,
  selectedCaseLabel,
  onNewDocument,
  onCreateMeeting,
  onCreateTask,
  onCreatePayment,
}: {
  lang: Lang;
  onSelectCase?: () => void;
  selectedCaseLabel?: string;
  onNewDocument?: () => void;
  onCreateMeeting?: () => void;
  onCreateTask?: () => void;
  onCreatePayment?: () => void;
}) {
  const T = {
    title: pick(lang, 'פעולות מהירות', 'إجراءات سريعة', 'Quick actions'),
    selectedCase: pick(lang, 'תיק נבחר', 'الملف المختار', 'Selected case'),
    items: [
      pick(lang, 'בחירת תיק', 'اختيار ملف', 'Select a case'),
      pick(lang, 'העלאת מסמך בתיק', 'رفع مستند للملف', 'Upload a document to the case'),
      pick(lang, 'צור משימה', 'إنشاء مهمة', 'Create a task'),
      pick(lang, 'צור פגישה', 'إنشاء موعد', 'Create a meeting'),
      pick(lang, 'צור תשלום', 'إنشاء دفعة', 'Create a payment'),
    ],
  };
  const handlers: Array<(() => void) | undefined> = [
    onSelectCase,
    onNewDocument,
    onCreateTask,
    onCreateMeeting,
    onCreatePayment,
  ];
  return (
    <Panel className="tw-rounded-3xl tw-p-4">
      <h3 className="tw-mb-2 tw-font-bold">{T.title}</h3>
      {selectedCaseLabel && (
        <div className="tw-mb-3 tw-flex tw-items-center tw-gap-2 tw-rounded-xl tw-bg-emerald-50 tw-px-3 tw-py-2 tw-text-xs tw-font-medium tw-text-emerald-800">
          <FolderOpen className="tw-h-4 tw-w-4" />
          <span className="tw-truncate">
            {T.selectedCase}: {selectedCaseLabel}
          </span>
        </div>
      )}
      {T.items.map((item, i) => (
        <button
          key={item}
          type="button"
          onClick={handlers[i]}
          className="tw-flex tw-w-full tw-items-center tw-justify-between tw-border-b tw-border-slate-100 tw-px-1 tw-py-3 tw-text-sm last:tw-border-b-0 hover:tw-text-indigo-700"
        >
          {item}
          {lang === 'en' ? <ChevronRight className="tw-h-4 tw-w-4" /> : <ChevronLeft className="tw-h-4 tw-w-4" />}
        </button>
      ))}
    </Panel>
  );
}

function InfoRow({
  label,
  value,
  badge,
}: {
  label: string;
  value: string;
  badge?: boolean;
}) {
  return (
    <div className="tw-flex tw-items-center tw-justify-between tw-border-b tw-border-slate-100 tw-py-3 tw-text-sm last:tw-border-b-0">
      <span className="tw-text-slate-500">{label}</span>
      {badge ? (
        <span className="tw-rounded-full tw-bg-emerald-50 tw-px-3 tw-py-1 tw-text-xs tw-font-semibold tw-text-emerald-700">
          {value}
        </span>
      ) : (
        <span className="tw-font-medium">{value}</span>
      )}
    </div>
  );
}

/* Tiny audio player for voice bubbles — toggles play/pause on the
 * hidden <audio> element so the lawyer can listen back to a clip
 * they (or, in a future flow, the client) recorded. Falls back to
 * just the duration label if no voiceUrl is present (sample data). */
function VoiceBubble({ message }: { message: ChatMessage }) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const toggle = () => {
    const el = audioRef.current;
    if (!el || !message.voiceUrl) return;
    if (playing) {
      el.pause();
      setPlaying(false);
    } else {
      void el.play().then(() => setPlaying(true));
    }
  };
  return (
    <div className="tw-min-w-[220px]">
    <div className="tw-flex tw-items-center tw-gap-3">
      <button
        type="button"
        onClick={toggle}
        disabled={!message.voiceUrl}
        className="tw-grid tw-h-9 tw-w-9 tw-place-items-center tw-rounded-full tw-bg-white tw-shadow-sm disabled:tw-opacity-50"
        aria-label={playing ? 'pause' : 'play'}
      >
        {playing ? '⏸' : '▶'}
      </button>
      <div className="tw-h-3 tw-flex-1 tw-rounded-full tw-bg-slate-300" />
      <span className="tw-text-xs">{message.text}</span>
      {message.voiceUrl && (
        <audio
          ref={audioRef}
          src={message.voiceUrl}
          onEnded={() => setPlaying(false)}
          preload="none"
        />
      )}
      </div>
      {message.transcript && (
        // Automatic transcript — marked as such, since speech-to-text can
        // mishear names and numbers; the recording above is the original.
        <div className="tw-mt-2 tw-text-sm tw-leading-relaxed">
          <span className="tw-text-[11px] tw-font-bold tw-opacity-60">🎤 תמלול אוטומטי: </span>
          {message.transcript}
        </div>
      )}
    </div>
  );
}

// Inline preview for an image a client sent over WhatsApp. Shows the picture
// right in the chat bubble (tap to open it full-size in a new tab) and a
// download button that saves it to the device. The bytes stream through the
// same-origin /api/whatsapp/media proxy, so the browser can render <img> and a
// real <a download>. If the media has aged out of Meta's store the <img> errors
// and we fall back to an "unavailable" note.
function ImageBubble({
  message,
  lang,
}: {
  message: ChatMessage;
  lang?: Lang;
}) {
  const [failed, setFailed] = useState(false);
  const url = message.imageUrl;
  const caption = (message.text || '').trim();
  const downloadName = caption || (lang === 'ar' ? 'صورة.jpg' : lang === 'en' ? 'image.jpg' : 'תמונה.jpg');

  if (!url || failed) {
    return (
      <div className="tw-flex tw-items-center tw-gap-2 tw-rounded-2xl tw-border tw-border-slate-200/80 tw-bg-white/80 tw-p-3 tw-text-xs tw-font-medium tw-text-slate-500">
        <FileText className="tw-h-4 tw-w-4" />
        {lang === 'ar' ? 'الصورة غير متاحة' : lang === 'en' ? 'The image is unavailable' : 'התמונה אינה זמינה'}
      </div>
    );
  }

  return (
    <div className="tw-flex tw-flex-col tw-gap-2">
      {/* Tap the picture to view it full-size. */}
      <a href={url} target="_blank" rel="noopener noreferrer" className="tw-block">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={url}
          alt={downloadName}
          onError={() => setFailed(true)}
          className="tw-max-h-72 tw-w-full tw-max-w-[260px] tw-cursor-zoom-in tw-rounded-2xl tw-object-cover tw-shadow-sm"
        />
      </a>
      {caption && (
        <div className="tw-text-xs tw-leading-5" dir="auto">
          {caption}
        </div>
      )}
      <a
        href={url}
        download={downloadName}
        className="tw-inline-flex tw-w-fit tw-items-center tw-gap-1 tw-rounded-xl tw-bg-emerald-600 tw-px-3 tw-py-2 tw-text-xs tw-font-semibold tw-text-white hover:tw-bg-emerald-700"
      >
        {lang === 'ar' ? 'تنزيل الصورة' : lang === 'en' ? 'Download image' : 'הורדת תמונה'}
      </a>
    </div>
  );
}

function MessageBubble({
  message,
  onClientFileDoubleClick,
  onOpenBotLogin,
  lang,
}: {
  message: ChatMessage;
  onClientFileDoubleClick?: (m: ChatMessage) => void;
  /** Click handler for the link inside a `bot-help` bubble — takes
   *  the client to the secure bot login screen. */
  onOpenBotLogin?: () => void;
  lang?: Lang;
}) {
  const office = message.side === 'office';
  const isClientFile = !office && message.type === 'file';

  // Bot-help bubbles render as a centered card spanning the full chat
  // width — visually distinct from the back-and-forth client/office
  // bubbles. The "כניסה לבוט מאובטח" link launches BotLoginScreen.
  if (message.type === 'bot-help') {
    const title = lang === 'ar' ? 'بحاجة لمساعدة سريعة؟' : lang === 'en' ? 'Need quick help?' : 'צריך עזרה מהירה?';
    const sub =
      lang === 'ar' ? 'بوت الموكلين يجيب على الأسئلة الشائعة 24/7. اضغط لدخول آمن.' : lang === 'en' ? 'The client bot answers common questions 24/7. Click for secure access.' : 'בוט הלקוחות עונה על שאלות נפוצות 24/7. לחץ לכניסה מאובטחת.';
    const cta =
      lang === 'ar' ? 'دخول إلى البوت المؤمَّن →' : lang === 'en' ? 'Open the secure bot →' : 'כניסה לבוט המאובטח ←';
    return (
      <div className="tw-flex tw-justify-center">
        <div className="tw-w-full tw-max-w-md tw-rounded-3xl tw-border tw-border-indigo-200 tw-bg-indigo-50/60 tw-p-4 tw-shadow-sm">
          <div className="tw-flex tw-items-start tw-gap-3">
            <div
              className="tw-grid tw-h-10 tw-w-10 tw-shrink-0 tw-place-items-center tw-rounded-2xl tw-bg-indigo-500 tw-text-white tw-shadow-sm"
              aria-label="Bot"
            >
              <Bot className="tw-h-5 tw-w-5" />
            </div>
            <div className="tw-min-w-0 tw-flex-1">
              <div className="tw-text-sm tw-font-bold tw-text-indigo-900">
                {title}
              </div>
              <div className="tw-mt-1 tw-text-xs tw-leading-5 tw-text-slate-600">
                {sub}
              </div>
              <button
                type="button"
                onClick={onOpenBotLogin}
                disabled={!onOpenBotLogin}
                className="tw-mt-3 tw-inline-flex tw-items-center tw-gap-2 tw-rounded-xl tw-bg-indigo-600 tw-px-4 tw-py-2 tw-text-xs tw-font-semibold tw-text-white tw-shadow-sm tw-transition hover:tw-bg-indigo-700 disabled:tw-cursor-not-allowed disabled:tw-opacity-50"
              >
                {cta}
              </button>
            </div>
          </div>
          <div className="tw-mt-2 tw-text-end tw-text-[10px] tw-text-slate-400">
            {message.time}
          </div>
        </div>
      </div>
    );
  }

  // WhatsApp Hebrew convention: lawyer ("office") bubbles sit on the
  // RIGHT, client bubbles on the LEFT. The chat container is RTL, so
  // `tw-justify-start` resolves to visual-right and `tw-justify-end`
  // to visual-left. The "tail" corner (`rounded-t?-md`) sits on the
  // side closest to the chat edge so the bubble points at its sender.
  //
  // Spacing matches the bot-chat pattern (see ClientBotChatScreen):
  // outer flex container has NO padding, bubble's `tw-max-w-[78%]`
  // plus the chat list's `tw-p-5` (20px) handle the inset from
  // the chat edges. No extra per-bubble padding needed.
  return (
    <div className={cn('tw-flex', office ? 'tw-justify-start' : 'tw-justify-end')}>
      <div
        className={cn(
          'tw-max-w-[78%] tw-rounded-3xl tw-p-4 tw-text-sm tw-shadow-sm',
          office
            ? 'tw-rounded-tr-md tw-bg-emerald-100 tw-text-slate-800'
            : 'tw-rounded-tl-md tw-bg-slate-100 tw-text-slate-700',
        )}
      >
        {/* A long unbroken token (the bot's signed portal link) wraps inside
         *  the bubble instead of running past its edge. */}
        {message.type === 'text' && (
          <div
            className="tw-leading-7"
            style={{ overflowWrap: 'anywhere', wordBreak: 'break-word', whiteSpace: 'pre-wrap' }}
          >
            {message.text}
          </div>
        )}
        {message.type === 'file' && (
          <div
            className={cn(
              'tw-flex tw-items-center tw-gap-3 tw-rounded-2xl tw-border tw-border-slate-200/80 tw-bg-white/80 tw-p-3',
              isClientFile && onClientFileDoubleClick ? 'tw-cursor-pointer' : '',
            )}
            onDoubleClick={
              isClientFile && onClientFileDoubleClick
                ? () => onClientFileDoubleClick(message)
                : undefined
            }
            title={
              isClientFile && onClientFileDoubleClick
                ? lang === 'ar' ? 'انقر نقرة مزدوجة لإضافة المستند إلى ملف الموكل' : lang === 'en' ? "Double-click to add the document to the client's case" : 'לחיצה כפולה להוספת המסמך לתיק הלקוח'
                : undefined
            }
          >
            <div className="tw-grid tw-h-10 tw-w-10 tw-shrink-0 tw-place-items-center tw-rounded-2xl tw-bg-red-50 tw-text-red-600">
              <FileText className="tw-h-5 tw-w-5" />
            </div>
            <div className="tw-min-w-0 tw-flex-1">
              <div className="tw-font-semibold tw-truncate">{message.text}</div>
              <div className="tw-mt-1 tw-text-xs tw-font-medium tw-text-slate-500">
                {lang === 'ar' ? 'ملف مرفق' : lang === 'en' ? 'Attached file' : 'קובץ מצורף'}
              </div>
            </div>
            <button
              type="button"
              className="tw-rounded-xl tw-bg-emerald-600 tw-px-3 tw-py-2 tw-text-xs tw-font-semibold tw-text-white hover:tw-bg-emerald-700"
              onClick={(e) => {
                e.stopPropagation();
                const target = message.documentUrl || message.text;
                if (!target) return;
                const isAbsoluteUrl = /^https?:\/\//i.test(target) || /^data:/i.test(target);
                if (isAbsoluteUrl) {
                  window.open(target, '_blank', 'noopener,noreferrer');
                } else {
                  void openDocumentFromLegalOfficeFolder(
                    target,
                    lang === 'ar' ? 'ar' : 'he',
                  );
                }
              }}
            >
              {lang === 'ar' ? 'فتح' : lang === 'en' ? 'Open' : 'פתח'}
            </button>
          </div>
        )}
        {message.type === 'image' && <ImageBubble message={message} lang={lang} />}
        {message.type === 'voice' && <VoiceBubble message={message} />}
        <div className="tw-mt-2 tw-text-end tw-text-xs tw-text-slate-400">{message.time}</div>
      </div>
    </div>
  );
}

/**
 * Fixed bot-help banner shown in the WhatsApp client chat, pinned just above
 * the composer (NOT scrolling with the message list). Replaces the old in-list
 * 'bot-help' bubble. The CTA launches the secure bot-login flow.
 */
function BotHelpBanner({
  lang,
  onOpenBotLogin,
}: {
  lang: Lang;
  onOpenBotLogin?: () => void;
}) {
  const title = pick(lang, 'צריך עזרה מהירה?', 'بحاجة لمساعدة سريعة؟', 'Need quick help?');
  const sub =
    pick(lang, 'בוט הלקוחות עונה על שאלות נפוצות 24/7. לחץ לכניסה מאובטחת.', 'بوت الموكلين يجيب على الأسئلة الشائعة 24/7. اضغط لدخول آمن.', 'The client bot answers common questions 24/7. Click for secure access.');
  const cta = pick(lang, 'כניסה לבוט ←', 'دخول إلى البوت ←', 'Open the bot →');
  return (
    <div className="tw-mx-auto tw-w-full tw-max-w-4xl tw-px-4 tw-pt-2">
      <div className="tw-flex tw-items-center tw-gap-3 tw-rounded-2xl tw-border tw-border-indigo-200 tw-bg-indigo-50/70 tw-px-4 tw-py-2.5 tw-shadow-sm">
        <div
          className="tw-grid tw-h-9 tw-w-9 tw-shrink-0 tw-place-items-center tw-rounded-xl tw-bg-indigo-500 tw-text-white"
          aria-label="Bot"
        >
          <Bot className="tw-h-5 tw-w-5" />
        </div>
        <div className="tw-min-w-0 tw-flex-1">
          <div className="tw-text-sm tw-font-bold tw-text-indigo-900">{title}</div>
          <div className="tw-truncate tw-text-xs tw-text-slate-600">{sub}</div>
        </div>
        <button
          type="button"
          onClick={onOpenBotLogin}
          disabled={!onOpenBotLogin}
          className="tw-shrink-0 tw-inline-flex tw-items-center tw-gap-2 tw-rounded-xl tw-bg-indigo-600 tw-px-4 tw-py-2 tw-text-xs tw-font-semibold tw-text-white tw-shadow-sm tw-transition hover:tw-bg-indigo-700 disabled:tw-cursor-not-allowed disabled:tw-opacity-50"
        >
          {cta}
        </button>
      </div>
    </div>
  );
}

function ChatComposer({
  bot = false,
  lang,
  readOnly = false,
  onSubmit,
  onAttach,
  onRecord,
}: {
  bot?: boolean;
  lang: Lang;
  readOnly?: boolean;
  onSubmit?: (text: string) => void;
  /** Lawyer attached a file via the paperclip button. */
  onAttach?: (file: File) => void;
  /** Lawyer finished recording a voice clip via the mic button. */
  onRecord?: (blob: Blob, durationSeconds: number) => void;
}) {
  const [text, setText] = useState('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [isRecording, setIsRecording] = useState(false);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordedChunksRef = useRef<Blob[]>([]);
  const recordStartRef = useRef<number>(0);
  const recordStreamRef = useRef<MediaStream | null>(null);

  // If the composer unmounts mid-recording (e.g. the lawyer navigates away
  // without pressing stop), MediaRecorder.onstop — which releases the mic
  // tracks — never fires, so the microphone stays live (the browser's
  // recording indicator stays on) until the tab is closed. Stop it on unmount.
  useEffect(() => {
    return () => {
      const rec = recorderRef.current;
      if (rec) {
        // Drop the handler first so a stop triggered by unmount doesn't emit a
        // blob or setState on the now-unmounted composer.
        rec.onstop = null;
        if (rec.state !== 'inactive') {
          try {
            rec.stop();
          } catch {
            /* recorder already torn down */
          }
        }
      }
      recordStreamRef.current?.getTracks().forEach((t) => t.stop());
      recordStreamRef.current = null;
    };
  }, []);

  const readOnlyPlaceholder =
    pick(lang, 'מצב קריאה בלבד — לא ניתן לשלוח הודעות', 'وضع القراءة فقط — لا يمكن إرسال رسائل', 'Read-only mode — messages cannot be sent');
  const recordingPlaceholder =
    pick(lang, '... מקליט', '... جاري التسجيل', 'Recording...');
  const placeholder = readOnly
    ? readOnlyPlaceholder
    : isRecording
      ? recordingPlaceholder
      : bot
        ? pick(lang, 'הקלד שאלה...', 'اكتب سؤال...', 'Type a question...')
        : pick(lang, 'הקלד הודעה...', 'اكتب رسالة...', 'Type a message...');

  const submit = () => {
    if (readOnly || !onSubmit) return;
    const v = text.trim();
    if (!v) return;
    onSubmit(v);
    setText('');
  };

  // Paperclip → opens the OS file picker. Hidden input behind it
  // keeps the styled button clean.
  const onPaperclipClick = () => {
    if (readOnly) return;
    fileInputRef.current?.click();
  };
  const onFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && onAttach) onAttach(file);
    // Reset the input so picking the same file twice re-fires onChange.
    e.target.value = '';
  };

  // Mic → start MediaRecorder on first click, stop + emit blob on
  // second click. Requires user permission. Gracefully falls back
  // with an alert if the browser blocks the mic or the API is
  // unavailable (older browsers / non-HTTPS contexts).
  const startRecording = async () => {
    if (
      typeof navigator === 'undefined' ||
      !navigator.mediaDevices?.getUserMedia ||
      typeof window === 'undefined' ||
      typeof window.MediaRecorder === 'undefined'
    ) {
      window.alert(
        pick(lang, 'הקלטת קול לא נתמכת בדפדפן זה', 'تسجيل الصوت غير مدعوم في هذا المتصفح', 'Voice recording is not supported in this browser'),
      );
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordStreamRef.current = stream;
      const rec = new MediaRecorder(stream);
      recordedChunksRef.current = [];
      rec.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recordedChunksRef.current.push(ev.data);
      };
      rec.onstop = () => {
        const blob = new Blob(recordedChunksRef.current, {
          type: rec.mimeType || 'audio/webm',
        });
        const duration = (Date.now() - recordStartRef.current) / 1000;
        recordStreamRef.current?.getTracks().forEach((t) => t.stop());
        recordStreamRef.current = null;
        setIsRecording(false);
        if (onRecord && blob.size > 0) onRecord(blob, duration);
      };
      recorderRef.current = rec;
      recordStartRef.current = Date.now();
      rec.start();
      setIsRecording(true);
    } catch {
      window.alert(
        pick(lang, 'אין גישה למיקרופון', 'لا يمكن الوصول إلى الميكروفون', 'No access to the microphone'),
      );
      setIsRecording(false);
    }
  };
  const stopRecording = () => {
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') rec.stop();
  };
  const onMicClick = () => {
    if (readOnly) return;
    if (isRecording) stopRecording();
    else void startRecording();
  };

  return (
    <div className="portal-chat-composer tw-border-t tw-border-slate-200 tw-bg-[#FDFBF5] tw-p-4">
      <div className="tw-flex tw-items-center tw-gap-2 tw-rounded-full tw-border tw-border-slate-200 tw-bg-[#FDFBF5] tw-p-2 tw-shadow-sm">
        {!bot && !readOnly && (
          <button
            type="button"
            onClick={onMicClick}
            title={
              isRecording
                ? pick(lang, 'עצור הקלטה', 'إيقاف التسجيل', 'Stop recording')
                : pick(lang, 'הקלט קול', 'تسجيل صوت', 'Record voice')
            }
            className={
              'tw-grid tw-h-11 tw-w-11 tw-place-items-center tw-rounded-full tw-text-white ' +
              (isRecording
                ? 'tw-bg-red-600 tw-animate-pulse'
                : 'tw-bg-slate-950')
            }
          >
            <Mic className="tw-h-5 tw-w-5" />
          </button>
        )}
        {!bot && !readOnly && (
          <button
            type="button"
            onClick={onPaperclipClick}
            title={pick(lang, 'צרף קובץ', 'إرفاق ملف', 'Attach a file')}
            className="tw-grid tw-h-11 tw-w-11 tw-place-items-center tw-rounded-full hover:tw-bg-slate-100"
          >
            <Paperclip className="tw-h-5 tw-w-5" />
          </button>
        )}
        <input
          ref={fileInputRef}
          type="file"
          onChange={onFileSelected}
          style={{ display: 'none' }}
        />
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              submit();
            }
          }}
          placeholder={placeholder}
          readOnly={readOnly || isRecording}
          disabled={readOnly}
          className="tw-h-11 tw-flex-1 tw-bg-transparent tw-px-2 tw-text-sm tw-outline-none placeholder:tw-text-slate-400 disabled:tw-cursor-not-allowed"
        />
        <button
          type="button"
          onClick={submit}
          disabled={readOnly || !onSubmit || !text.trim()}
          className="tw-grid tw-h-11 tw-w-11 tw-place-items-center tw-rounded-full tw-bg-slate-950 tw-text-white disabled:tw-cursor-not-allowed disabled:tw-bg-slate-400"
        >
          <Send className="tw-h-5 tw-w-5" />
        </button>
      </div>
    </div>
  );
}

function ActionPanel({
  lang,
  selectedCaseId,
}: {
  lang: Lang;
  selectedCaseId: string | null;
}) {
  const { state, dispatch } = useAppState();
  const modalStack = useModalStack();
  const goToDocuments = () => dispatch({ type: 'SET_TAB', tab: 'documents' });
  const T = {
    finance: pick(lang, 'מצב כספי', 'الوضع المالي', 'Financial status'),
    agreedFee: pick(lang, 'שכר טרחה', 'الأتعاب المتفق عليها', 'Fee'),
    balance: pick(lang, 'יתרת חוב', 'الرصيد المتبقي', 'Outstanding balance'),
    recentPayments:
      pick(lang, 'תשלומים אחרונים', 'آخر المدفوعات', 'Recent payments'),
    paid: pick(lang, 'שולם במלואו', 'مسدد', 'Paid in full'),
    noPayments:
      pick(lang, 'טרם נרשמו תשלומים', 'لم يتم تسجيل مدفوعات بعد', 'No payments recorded yet'),
    sharedFiles: pick(lang, 'מסמכים אחרונים בתיק', 'أحدث مستندات الملف', 'Latest documents in the case'),
    noCaseSelected:
      pick(lang, 'בחר תיק כדי להציג את מסמכיו', 'اختر ملفًا لعرض مستنداته', 'Select a case to show its documents'),
    noDocs:
      pick(lang, 'אין מסמכים בתיק', 'لا توجد مستندات في الملف', 'No documents in the case'),
  };

  // Finance summary for the currently-picked case. Falls back to "no
  // case" empty state when the lawyer hasn't picked one yet.
  const selectedCase = selectedCaseId
    ? state.casesArr.find((c) => String(c.id) === String(selectedCaseId)) ?? null
    : null;
  const agreedFee = Number(selectedCase?.agreedFee || 0);
  const balance = selectedCase ? financeCaseBalance(selectedCase, state.finances) : 0;
  const recentPayments = useMemo(() => {
    if (!selectedCaseId) return [];
    return financePaidItemsForCase(selectedCaseId, state.finances).slice(0, 3);
  }, [selectedCaseId, state.finances]);

  const fmtMoney = (n: number) => {
    try {
      return new Intl.NumberFormat(localeFor(lang), {
        style: 'currency',
        currency: 'ILS',
        maximumFractionDigits: 0,
      }).format(n);
    } catch {
      return '₪' + Math.round(n).toLocaleString('he-IL-u-nu-latn');
    }
  };
  const fmtDate = (raw: string | undefined) => {
    if (!raw) return '';
    const dt = new Date(raw);
    if (Number.isNaN(dt.getTime())) return '';
    return formatDMY(dt);
  };

  // Latest documents for the case the lawyer picked via "בחירת תיק".
  // Sorted newest-first; capped at 3 per spec so the sidebar stays
  // compact. Falls back to empty when no case is selected yet.
  const recentDocs = useMemo(() => {
    if (!selectedCaseId) return [];
    const caseDocs = state.documentsArr.filter(
      (d) => String(d.caseId || '') === String(selectedCaseId),
    );
    return [...caseDocs]
      .sort((a, b) => {
        const da = new Date(
          (a as { uploadedAt?: string }).uploadedAt || a.date || '0',
        ).getTime();
        const db = new Date(
          (b as { uploadedAt?: string }).uploadedAt || b.date || '0',
        ).getTime();
        return db - da;
      })
      .slice(0, 3);
  }, [selectedCaseId, state.documentsArr]);

  const formatDocDate = (d: { uploadedAt?: string; date?: string }) => {
    const raw = d.uploadedAt || d.date;
    if (!raw) return '';
    const dt = new Date(raw);
    if (Number.isNaN(dt.getTime())) return '';
    return formatDMY(dt);
  };

  return (
    <div className="tw-space-y-4">
      <Panel className="tw-rounded-3xl tw-p-4">
        <h3 className="tw-mb-4 tw-font-bold">{T.finance}</h3>
        {!selectedCaseId ? (
          <div className="tw-py-3 tw-text-center tw-text-xs tw-text-slate-400">
            {T.noCaseSelected}
          </div>
        ) : (
          <>
            {/* KPIs: שכר טרחה + יתרת חוב */}
            <div className="tw-mb-4 tw-grid tw-grid-cols-2 tw-gap-2">
              <div className="tw-rounded-2xl tw-bg-emerald-50 tw-px-3 tw-py-3">
                <div className="tw-text-[11px] tw-font-semibold tw-text-emerald-700">
                  {T.agreedFee}
                </div>
                <div className="tw-mt-1 tw-text-base tw-font-bold tw-text-slate-900">
                  {fmtMoney(agreedFee)}
                </div>
              </div>
              <div
                className={
                  'tw-rounded-2xl tw-px-3 tw-py-3 ' +
                  (balance > 0 ? 'tw-bg-red-50' : 'tw-bg-slate-100')
                }
              >
                <div
                  className={
                    'tw-text-[11px] tw-font-semibold ' +
                    (balance > 0 ? 'tw-text-red-700' : 'tw-text-slate-500')
                  }
                >
                  {T.balance}
                </div>
                <div className="tw-mt-1 tw-text-base tw-font-bold tw-text-slate-900">
                  {balance > 0 ? fmtMoney(balance) : T.paid}
                </div>
              </div>
            </div>

            {/* 3 last payments */}
            <div className="tw-mb-2 tw-text-xs tw-font-semibold tw-text-slate-500">
              {T.recentPayments}
            </div>
            {recentPayments.length === 0 ? (
              <div className="tw-py-2 tw-text-center tw-text-xs tw-text-slate-400">
                {T.noPayments}
              </div>
            ) : (
              recentPayments.map((p) => {
                const desc =
                  (lang === 'ar' ? p.descriptionAr || p.description : p.description) ||
                  paymentTypeLabel(p.type, lang);
                return (
                  <div
                    key={p.id}
                    className="tw-flex tw-items-center tw-justify-between tw-gap-3 tw-border-b tw-border-slate-100 tw-py-2 last:tw-border-b-0"
                  >
                    <div className="tw-min-w-0 tw-flex-1">
                      <div className="tw-truncate tw-text-sm tw-font-medium">
                        {desc}
                      </div>
                      <div className="tw-text-xs tw-text-slate-400">
                        {fmtDate(p.date)}
                      </div>
                    </div>
                    <div className="tw-shrink-0 tw-text-sm tw-font-bold tw-text-emerald-600">
                      {fmtMoney(Number(p.amount || 0))}
                    </div>
                  </div>
                );
              })
            )}
          </>
        )}
      </Panel>
      <Panel className="tw-rounded-3xl tw-p-4">
        <h3 className="tw-mb-4 tw-font-bold">{T.sharedFiles}</h3>
        {!selectedCaseId ? (
          <div className="tw-py-3 tw-text-center tw-text-xs tw-text-slate-400">
            {T.noCaseSelected}
          </div>
        ) : recentDocs.length === 0 ? (
          <div className="tw-py-3 tw-text-center tw-text-xs tw-text-slate-400">
            {T.noDocs}
          </div>
        ) : (
          recentDocs.map((doc) => {
            const fileName =
              doc.fileName || doc.title || (pick(lang, 'מסמך', 'مستند', 'Document'));
            return (
              <button
                key={doc.id}
                type="button"
                onClick={() =>
                  doc.relativePath
                    ? modalStack.open(<DocumentPreviewModal doc={doc} />)
                    : goToDocuments()
                }
                className="tw-flex tw-w-full tw-items-center tw-gap-3 tw-border-b tw-border-slate-100 tw-py-3 tw-text-start last:tw-border-b-0 hover:tw-text-indigo-700"
                title={fileName}
              >
                <div className="tw-grid tw-h-9 tw-w-9 tw-place-items-center tw-rounded-xl tw-bg-red-50 tw-text-red-600">
                  <FileText className="tw-h-4 tw-w-4" />
                </div>
                <div className="tw-min-w-0 tw-flex-1">
                  <div className="tw-truncate tw-text-sm tw-font-medium">
                    {fileName}
                  </div>
                  <div className="tw-text-xs tw-text-slate-400">
                    {formatDocDate(doc)}
                  </div>
                </div>
              </button>
            );
          })
        )}
      </Panel>
    </div>
  );
}

