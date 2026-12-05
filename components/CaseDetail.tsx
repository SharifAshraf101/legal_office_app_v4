'use client';

import { officeMarkup } from '@/lib/contentClass';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { CalendarEvent, Lang } from '@/types';
import { useAppState } from '@/hooks/useAppState';
import { useModalStack } from '@/hooks/useModalStack';
import { useAnnexPick } from '@/hooks/useAnnexPick';
import { useT } from '@/hooks/useT';
import { pick } from '@/lib/translations';
import { caseName, caseStatusView, clientName, money } from '@/lib/cases';
import { clientDisplayName } from '@/lib/clients';
import { useDeleteConfirm } from '@/hooks/useDeleteConfirm';
import { Modal } from './Modal';
import { ArabicText } from './ArabicText';
import { CaseLastHearingCard } from './CaseLastHearingCard';
import { CaseEdit } from './CaseEdit';
import { CaseStatusWarning } from './CaseStatusWarning';
import { TaskModal } from './TaskModal';
import { NewEventModal } from './NewEventModal';
import { CaseDocumentsModal } from './CaseDocumentsModal';
import { CalendarEventDetail } from './CalendarEventDetail';
import { DocumentPreviewModal } from './DocumentPreviewModal';
import { AdamPanel } from './AdamPanel';
import {
  fetchDocumentSummaryBoth,
  pickNativeSummary,
  isRtlText,
  hasHebrewText,
  translateToArabic,
  isArabicOnlyCourt,
  caseCourtTrackLabel,
  resolveDocLang,
  fetchDocumentDraft,
  fetchDraftState,
  classifyDraftDecision,
  generateDocumentSummary,
  generateDocumentDraft,
  loadGenAttempts,
  rememberGenAttempt,
  forgetGenAttempts,
  fetchDecisionInfo,
  fetchSuggestedActionDetailed,
  generateSuggestedActionDetailed,
  isDecisionOrProtocol,
  decisionDateIsFilingDeadline,
  splitDecisionSummary,
  type DecisionInfo,
  type SuggestedActionDetail,
} from '@/lib/summary';
import { buildDeadlineView, type DeadlineTone } from '@/lib/deadlines';
import { calendarDateValue, formatDMYTime, officeDateTimeToIso } from '@/lib/dates';
import { filingFileName } from '@/lib/filing';
import { caseDocumentsForCase, removeDocumentEverywhere } from '@/lib/documents';
import { aggregateCaseNotes, caseNotesContext } from '@/lib/caseNotes';
import { financeCaseBalance } from '@/lib/finance';
import {
  caseTaskItems,
  decisionTaskKey,
  loadDecisionImportKeys,
  rememberDecisionImportKey,
  removeTaskEverywhere,
  taskDueInfo,
  taskPriorityClass,
  taskPriorityLabel,
  taskStatusClass,
  taskStatusLabel,
  tasksLabel,
} from '@/lib/tasks';

/**
 * Port of showCase (source line 4195).
 *
 * The original modal accumulated nine vNNN behavior layers (v140, v141, v142,
 * v143, v210, v215, v216, v219, v220) and a flash-fix patch (this conversation,
 * Stage 1 §11). In the React port:
 *
 *   - All vNNN marker classes ("case-detail-mobile-v140",
 *     "case-detail-desktop-v215", "case-detail-mobile-fields-v220",
 *     "case-main-detail-grid-v219", etc.) are applied as static React
 *     classNames so the CSS rules in globals.css apply on first paint.
 *   - No MutationObservers, no rebuild loops, no destructive remove+reinsert
 *     of field blocks. The detail grid renders the v220 boxed-field layout
 *     directly (v141/v215 hidden blocks aren't needed since CSS only ever
 *     showed v220 once the grid had `.case-main-detail-grid-v220`).
 *   - Only one delete button (`.case-delete-btn-v143`) is rendered — no
 *     v140/v142/v215 alternates fighting over the toolbar slot.
 *
 * Panels deferred to later stages:
 *   - caseDocumentsPanelHtml → Stage 4c (Documents)
 *   - caseTasksPanelHtml → Stage 4b (Tasks)
 *   - caseTimelineSearchHtml + filters + list → Stage 4b (Timeline)
 *
 * For Stage 4a-3 they render as compact placeholders so the visible structure
 * matches and the modal is still usable to view core case data.
 */
export interface CaseDetailProps {
  caseId: string;
  /** Open with the timeline (note / call / task / document) in edit mode —
   *  the cases screen's right-click "edit entries". */
  startTimelineEdit?: boolean;
}

// Imported decision items, tracked across hook instances so the same task /
// hearing is created only once even if CaseDetail and the case-brain both
// mount the importer concurrently. Cleared on full reload; the state-dedup
// inside the hook then prevents re-creating already-saved items.
// Persisted across reloads so a deleted AI task is never resurrected.
const decisionImportKeys = loadDecisionImportKeys();

// Marker attached to any date/task the AI extracts from a court decision, so
// the user can tell an auto-imported hearing/deadline from one they entered.
// Kept bilingual (single-field task notes) or split across the he/ar event
// description fields.
const AI_IMPORT_NOTE_HE = 'הובא אוטומטית על ידי הבינה המלאכותית מתוך ההחלטה';
const AI_IMPORT_NOTE_AR = 'أُدرج تلقائياً بواسطة الذكاء الاصطناعي من القرار';
const AI_IMPORT_NOTE_BILINGUAL = `${AI_IMPORT_NOTE_HE} · ${AI_IMPORT_NOTE_AR}`;
// The app imports hearings only from court DECISIONS (a decision/protocol that
// sets the next hearing). The calendar note states the source WITHOUT the
// decision's summary (per the office's rule). The Worker adds the equivalent
// note to pipeline-created hearings (incl. "invitation to hearing" documents).
const HEARING_FROM_DECISION_HE =
  'מועד זה יובא מהחלטה שיפוטית על ידי הבינה המלאכותית (AI).';
const HEARING_FROM_DECISION_AR =
  'أُدرج هذا الموعد من قرار قضائي بواسطة الذكاء الاصطناعي (AI).';
// Marker for a procedural DEADLINE the AI derives from the case's court track
// (e.g. "כתב הגנה תוך 60 יום ממועד ההמצאה") — distinct from a decision-imported
// item; attached to the auto-created task + calendar reminder.
const PROC_DEADLINE_NOTE_HE =
  'מועד דיוני שחושב אוטומטית לפי סדרי הדין של הערכאה (AI).';
const PROC_DEADLINE_NOTE_AR =
  'موعد إجرائي احتُسب تلقائياً وفق أصول المحاكمات لدى المحكمة (AI).';
const PROC_DEADLINE_NOTE_BILINGUAL = `${PROC_DEADLINE_NOTE_HE} · ${PROC_DEADLINE_NOTE_AR}`;

// "צד מיוצג" selector options. `value` is the CANONICAL Hebrew term sent to the
// worker (its prompt is Hebrew); he/ar are the localized display labels. The
// empty value = "automatic" (let the AI infer the side).
const PARTY_OPTIONS: { value: string; he: string; ar: string; en: string }[] = [
  { value: '', he: 'אוטומטי (זיהוי AI)', ar: 'تلقائي (كشف آلي)', en: 'Automatic (AI detection)' },
  { value: 'תובע', he: 'תובע', ar: 'مدّعٍ', en: 'Plaintiff' },
  { value: 'נתבע', he: 'נתבע', ar: 'مدّعى عليه', en: 'Defendant' },
  { value: 'מבקש', he: 'מבקש', ar: 'طالب', en: 'Applicant' },
  { value: 'משיב', he: 'משיב', ar: 'مطلوب ضدّه', en: 'Respondent' },
  { value: 'עותר', he: 'עותר', ar: 'ملتمس', en: 'Petitioner' },
];

// Per-case represented-party OVERRIDE, persisted in localStorage (device-local,
// like the AI import/generation sets). '' / absent = automatic inference.
const PARTY_OVERRIDE_LS = 'law_represented_party_v1';
function loadPartyOverrides(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(PARTY_OVERRIDE_LS);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}
function savePartyOverride(caseId: string, value: string): void {
  if (typeof window === 'undefined') return;
  try {
    const all = loadPartyOverrides();
    if (value) all[caseId] = value;
    else delete all[caseId];
    localStorage.setItem(PARTY_OVERRIDE_LS, JSON.stringify(all));
  } catch {
    /* ignore quota / serialization errors */
  }
}
/** Localized label for a canonical party value ('' → the "automatic" label). */
function partyLabel(value: string, lang: Lang): string {
  const opt = PARTY_OPTIONS.find((o) => o.value === value);
  if (opt) return pick(lang, opt.he, opt.ar, opt.en);
  return value; // an AI-inferred term not in the canonical list — show as-is
}

/**
 * Fetches the case's decision from Cloudflare D1 and imports its derived
 * items into the case, deduped against existing data:
 *   - the task it imposes → a real Task (with the decision's deadline)
 *   - the hearing it sets → a calendar event (hearingMeeting)
 * Returns the decision info for display. Runs from both the main CaseDetail
 * (so it fires whenever the case is opened) and the case-brain.
 */
function useCaseDecisionImport(caseId: string): DecisionInfo | null {
  const { state, dispatch } = useAppState();
  const [info, setInfo] = useState<DecisionInfo | null>(null);
  // Mirror the latest tasks/events into refs. The import below dispatches a
  // FULL-array replacement from inside an async `.then()`; if it spread the
  // `state.tasksArr`/`state.eventsList` captured when the effect ran, any
  // task/event added during the fetch window would be silently overwritten.
  // Reading from the refs at dispatch time always spreads the current arrays.
  // (We deliberately keep these out of the effect deps so the D1 fetch doesn't
  // re-fire on every unrelated task/event change.)
  const tasksRef = useRef(state.tasksArr);
  const eventsRef = useRef(state.eventsList);
  useEffect(() => {
    tasksRef.current = state.tasksArr;
  }, [state.tasksArr]);
  useEffect(() => {
    eventsRef.current = state.eventsList;
  }, [state.eventsList]);
  useEffect(() => {
    const primary = caseDocumentsForCase(caseId, state.documentsArr)[0];
    const caseObj = state.casesArr.find((x) => String(x.id) === String(caseId));
    const cl = caseObj
      ? state.clients.find((x) => x.id === caseObj.clientId)
      : undefined;
    const original = primary?.fileName;
    const renamed = original
      ? filingFileName(cl, caseObj, original, primary?.id)
      : undefined;
    const clientId = caseObj?.clientId;
    if (!renamed && !clientId) {
      setInfo(null);
      return;
    }
    let cancelled = false;
    // caseId is what scopes the lookup: this importer files the answer onto THIS
    // case, so a client-wide match (a sibling case's decision) must not win.
    fetchDecisionInfo({ renamed, clientId, caseId }).then((d) => {
      if (cancelled || !d) return;
      setInfo(d);

      // Task → real Task with the decision's deadline.
      const desc = d.taskDescription;
      const taskKey = decisionTaskKey(caseId, desc);
      if (
        desc &&
        !decisionImportKeys.has(taskKey) &&
        !tasksRef.current.some(
          (t) => String(t.caseId) === String(caseId) && t.title === desc,
        )
      ) {
        rememberDecisionImportKey(decisionImportKeys, taskKey);
        dispatch({
          type: 'ADD_TASKS',
          tasks: [
            {
              id: 'TASK-' + String(Date.now()),
              title: desc,
              caseId,
              clientId: clientId || '',
              dueDate: d.taskDueDate || '',
              status: 'open',
              priority: 'normal',
              notes: AI_IMPORT_NOTE_BILINGUAL,
              createdAt: new Date().toISOString(),
            },
          ],
        });
      }

      // Hearing → calendar event on the decision's hearing date. Only the date
      // is filed (title "מועד דיון" — no decision content), tagged as
      // AI-imported in the description.
      if (d.hearingDate) {
        const day = d.hearingDate.slice(0, 10);
        // 09:00 is the office-local (Asia/Jerusalem) default hearing time.
        const hearingIso = officeDateTimeToIso(day, '09', '00');
        const hearingKey = 'hearing:' + caseId + ':' + day;
        const hearingExists = eventsRef.current.some(
          (e) =>
            String(e.caseId) === String(caseId) &&
            String(e.type).toLowerCase().startsWith('hearing') &&
            String(e.dateTime).slice(0, 10) === day,
        );
        if (hearingIso && !decisionImportKeys.has(hearingKey) && !hearingExists) {
          rememberDecisionImportKey(decisionImportKeys, hearingKey);
          dispatch({
            type: 'ADD_EVENTS',
            events: [
              {
                id: 'EV-' + String(Date.now() + 1),
                caseId,
                clientId: clientId || '',
                client_source_id: clientId || '',
                case_source_id: caseId,
                title: 'מועד דיון',
                titleAr: 'موعد جلسة',
                dateTime: hearingIso,
                description: HEARING_FROM_DECISION_HE,
                descriptionAr: HEARING_FROM_DECISION_AR,
                type: 'hearingMeeting',
              },
            ],
          });
        }
      }
    });
    return () => {
      cancelled = true;
    };
  }, [state.documentsArr, state.casesArr, state.clients, caseId, dispatch]);
  return info;
}

export function CaseDetail({ caseId, startTimelineEdit = false }: CaseDetailProps) {
  const { state, dispatch } = useAppState();
  const { t, lang } = useT();
  const modalStack = useModalStack();
  const confirmDelete = useDeleteConfirm();
  // Import the case's decision task + hearing from Cloudflare whenever the
  // case detail is opened (so it doesn't depend on opening the case-brain).
  useCaseDecisionImport(caseId);

  const c = state.casesArr.find((x) => x.id === caseId);
  if (!c) return null;

  const status = caseStatusView(c.status, t);
  const close = () => modalStack.close(modalStack.topId() ?? 0);
  const openEdit = () => {
    close();
    modalStack.open(<CaseEdit caseId={caseId} />);
  };
  
  const openStatusWarning = () => {
    modalStack.open(<CaseStatusWarning caseId={caseId} />);
  };

  const onNewEvent = () => {
    modalStack.open(
      <NewEventModal preselectedCaseId={caseId} preselectedType="document" />,
    );
  };

  const onShowDocs = () => {
    modalStack.open(<CaseDocumentsModal caseId={caseId} />);
  };

  const annexPick = useAnnexPick();
  const onOpenDoc = (docId: string) => {
    const doc = state.documentsArr.find((d) => String(d.id) === String(docId));
    // Opened from the annexes screen ("הוספה מתיקי לקוח"): the double-click
    // hands the document to the annexes screen instead of previewing it.
    if (annexPick.picking) {
      if (doc) void annexPick.pick(doc);
      return;
    }
    if (!doc?.relativePath) {
      window.alert(
        pick(
          lang,
          'לא נשמר קובץ עבור מסמך זה.',
          'لم يتم حفظ ملف لهذا المستند.',
          'No file was saved for this document.',
        ),
      );
      return;
    }
    // Open the in-app preview (renders the file + offers a download). The modal
    // loads http/Dropbox/local paths itself and falls back to an "open document"
    // button if the in-app render fails.
    modalStack.open(<DocumentPreviewModal doc={doc} />);
  };
  const onDeleteDoc = async (docId: string) => {
    const ok = await confirmDelete(
      pick(
        lang,
        'למחוק את המסמך מרשימת התיק?',
        'حذف المستند من قائمة القضية؟',
        'Delete the document from the case list?',
      ),
    );
    if (!ok) return;
    deleteDocumentEverywhere(docId, state, dispatch);
  };
  const onNewTask = () => {
    modalStack.open(<TaskModal preselectedCaseId={caseId} />);
  };
  const editTask = (taskId: string) => {
    modalStack.open(<TaskModal editTaskId={taskId} />);
  };
  const markTaskDone = (taskId: string) => {
    dispatch({
      type: 'SET_TASKS',
      tasks: state.tasksArr.map((x) =>
        String(x.id) === String(taskId)
          ? { ...x, status: 'done', doneAt: new Date().toISOString() }
          : x,
      ),
    });
  };
  const removeTask = async (taskId: string) => {
    const ok = await confirmDelete(
      pick(lang, 'למחוק את המשימה מהרשימה?', 'حذف المهمة من القائمة؟', 'Delete the task from the list?'),
    );
    if (!ok) return;
    // Remove every copy (tasksArr + timeline twin + duplicates) so the task
    // disappears from all screens at once.
    const next = removeTaskEverywhere(taskId, state.tasksArr, state.timelineItems);
    dispatch({ type: 'SET_TASKS', tasks: next.tasks });
    dispatch({ type: 'SET_TIMELINE', timeline: next.timeline });
  };
  const openTasksScreen = () => {
    close();
    dispatch({ type: 'SET_TAB', tab: 'tasks' });
  };
  const onDeleteCase = async () => {
    const ok = await confirmDelete(
      pick(
        lang,
        'האם למחוק את התיק לחלוטין?',
        'هل تريد حذف هذه القضية نهائياً؟',
        'Delete this case permanently?',
      ),
    );
    if (!ok) return;
    dispatch({
      type: 'SET_CASES',
      cases: state.casesArr.filter((x) => x.id !== caseId),
    });
    dispatch({
      type: 'SET_EVENTS',
      events: state.eventsList.filter((e) => e.caseId !== caseId),
    });
    dispatch({
      type: 'SET_TASKS',
      tasks: state.tasksArr.filter((tk) => tk.caseId !== caseId),
    });
    dispatch({
      type: 'SET_FINANCES',
      finances: state.finances.filter((f) => f.caseId !== caseId),
    });
    dispatch({
      type: 'SET_DOCUMENTS',
      documents: state.documentsArr.filter((d) => d.caseId !== caseId),
    });
    dispatch({
      type: 'SET_TIMELINE',
      timeline: state.timelineItems.filter((ti) => ti.caseId !== caseId),
    });
    close();
  };

  // vNNN class set applied directly — the CSS rules in globals.css use these
  // selectors. Mirrors what v140/v215/v219/v220 scripts used to add at runtime.
  const modalClass =
    'case-detail-mobile-v140 case-detail-desktop-v215 case-detail-open-v210';
  const boxClass = 'case-detail-modal-box';

  const docsLabel = pick(lang, 'מסמכי התיק', 'مستندات القضية', 'Case documents');
  const deleteLabel = pick(lang, 'מחק תיק', 'حذف الملف', 'Delete case');

  const court = lang === 'ar' ? c.courtAr || c.court : c.court || c.courtAr;
  const titleStr = caseName(c, lang);
  const clientLabel = clientName(c.clientId, state.clients, lang);
  // Use the canonical financeCaseBalance from lib/finance so the
  // case-detail "יתרת חוב" matches the Finance screen. The previous
  // local computeBalance counted draft/unpaid records too, which
  // caused the wrong total (e.g. agreedFee 5,000 with no actual
  // payments wrongly showed 2,000 owed when a pending 3,000 draft
  // existed in finances).
  const balance = financeCaseBalance(c, state.finances);

  /**
   * Wrapper-level drag-and-drop: catch file drops ANYWHERE inside the
   * case detail modal (not just on the recent-documents panel) so the
   * browser never gets to navigate-to-file as its default drop action.
   * The inner CaseRecentDocumentsPanel keeps its own onDrop handler
   * (with stopPropagation) so its hover-highlight still works when
   * the user aims at the documents area; drops outside that panel
   * fall through to the wrapper-level handler below.
   */
  const onWrapperDragOver = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
  };
  const onWrapperDrop = (e: React.DragEvent<HTMLDivElement>) => {
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    modalStack.open(
      <NewEventModal
        preselectedCaseId={caseId}
        preselectedType="document"
        preselectedFile={file}
      />,
    );
  };

  // Floating "brain" button → opens a placeholder screen the user
  // will design later. Lives only on this screen (rendered inside
  // CaseDetail's Modal) and uses position: fixed so it stays
  // anchored mid-right of the viewport while the rest of the page
  // scrolls.
  const openBrainScreen = () => {
    modalStack.open(<CaseBrainScreen caseId={caseId} />);
  };

  return (
    <Modal
      onClose={close}
      className={modalClass + (officeMarkup(state.homeStyle) ? ' ck-classic' : '')}
      boxClassName={boxClass}
      hideBackBtn={true}
      hideCloseX={true}
      fillWorkArea
    >
      {/* Floating action button — appears ONLY on the Case Detail
       *  screen. The icon is the supplied 3D "AI brain" image
       *  (public/case-brain.jpg — blue left hemisphere, teal right).
       *  Click opens the placeholder CaseBrainScreen modal
       *  (to be designed). */}
      <button
        type="button"
        className="case-detail-floating-brain-btn"
        onClick={openBrainScreen}
        aria-label={pick(lang, 'פתח מסך מוח התיק', 'فتح شاشة الذكاء', 'Open the case brain screen')}
        title={pick(lang, 'פתח מסך מוח התיק', 'فتح شاشة الذكاء', 'Open the case brain screen')}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/case-brain.jpg"
          alt=""
          aria-hidden="true"
          draggable={false}
        />
      </button>
      {/* Sticky header: back + X + title + action buttons.
       *
       * It lives as a DIRECT child of the modal-box (NOT nested
       * inside dark-wrapper) so it spans the full modal-box
       * width without being clipped by dark-wrapper's
       * `overflow-x: hidden`. That clipping was making the X
       * close button appear cut off near the right edge on
       * mobile. Now sticky-top is a sibling of dark-wrapper:
       *   modal-box (flex col)
       *     ├── sticky-top  (flex-shrink:0, doesn't scroll)
       *     └── dark-wrapper (flex:1, scrolls)
       */}
      <div className="case-detail-sticky-top">
        <button
          type="button"
          className="case-detail-back-btn"
          aria-label={pick(lang, 'חזרה', 'رجوع', 'Back')}
          title={pick(lang, 'חזרה', 'رجوع', 'Back')}
          onClick={close}
        >
          <i className="fas fa-arrow-left" />
          <span>{pick(lang, 'חזרה', 'رجوع', 'Back')}</span>
        </button>
        <button
          type="button"
          className="modal-close-x"
          aria-label={pick(lang, 'סגור', 'إغلاق', 'Close')}
          onClick={close}
        >
          ×
        </button>
        {/* Title h2 — visible on both viewports. */}
        {officeMarkup(state.homeStyle) ? (
          // "Classic Design": the office design's heading + artwork.
          <div className="case-detail-title ck-hero">
            <img src="/classic/tasks-art-2.jpg" alt="" className="ck-art" aria-hidden />
            <i className="far fa-folder-open ck-hero-fa" aria-hidden />
            <div className="ck-hero-text">
              <h2>{t('caseDetails')}</h2>
              <span className="ck-rule" aria-hidden />
              <p className="ck-sub">
                {pick(lang, 'צפייה ועדכון פרטי התיק, המסמכים והמשימות הקשורים אליו', 'عرض وتحديث بيانات الملف وملفاته ومهامه المرتبطة', 'View and update the case details and its related documents and tasks')}
              </p>
            </div>
          </div>
        ) : (
          <div className="case-detail-title">
            <h2>{t('caseDetails')}</h2>
          </div>
        )}

        {/* DESKTOP-ONLY block (`display: none` on mobile via CSS).
         *  Original two-toolbar structure: title-actions (3 btns)
         *  + edit-toolbar (2 btns). Preserves all legacy CSS that
         *  depends on these parent class names. */}
        <div className="case-detail-actions-desktop-only">
          <div className="case-detail-title-actions case-extra-actions-v140 case-extra-actions-v215">
            <button
              type="button"
              className="btn btn-primary case-new-event-btn"
              onClick={onNewEvent}
              aria-label={t('newEvent')}
            >
              <span className="quick-plus">
                <i className="fas fa-plus" />
              </span>
              <span className="quick-label">{t('newEvent')}</span>
            </button>
            <button
              type="button"
              className="btn case-docs-btn"
              onClick={onShowDocs}
              aria-label={docsLabel}
            >
              <span className="quick-plus">
                <i className="fas fa-folder-open" />
              </span>
              <span className="quick-label">{docsLabel}</span>
            </button>
            <button
              type="button"
              className={'case-status-btn ' + status.cls}
              onClick={openStatusWarning}
            >
              {status.label}
            </button>
          </div>

          <div className="case-edit-toolbar">
            <button type="button" className="case-edit-btn" onClick={openEdit}>
              <i className="fas fa-pen" />
              <span>{t('edit')}</span>
            </button>
            <button
              type="button"
              className="case-delete-btn-v143 case-delete-btn-v215"
              data-case-delete-v143="1"
              onClick={onDeleteCase}
            >
              <i className="fas fa-trash" />
              <span>{deleteLabel}</span>
            </button>
          </div>
        </div>

        {/* MOBILE-ONLY block (`display: none` on desktop via CSS).
         *  Flat row of 5 equal-width buttons — no nested toolbars,
         *  no legacy parent-class CSS interference. Each <button>
         *  here uses `.case-action-mobile-cell` to receive the
         *  flex-grow + flat-styling rules. The legacy button
         *  classes (.case-new-event-btn, .case-edit-btn, etc.)
         *  stay on each button so handlers stay the same. */}
        <div className="case-detail-actions-mobile-only">
          <button
            type="button"
            className="case-action-mobile-cell case-new-event-btn"
            onClick={onNewEvent}
            aria-label={t('newEvent')}
          >
            {/* Mirror the home-screen quick-action icon stack
             *  (see components/Topbar.tsx) — emerald calendar with a
             *  small blue "+" badge in the corner. */}
            <span className="qa-icon-stack">
              <i className="fas fa-calendar nav-icon-home qa-base-icon" />
              <span aria-hidden="true" className="qa-plus-badge">+</span>
            </span>
          </button>
          <button
            type="button"
            className="case-action-mobile-cell case-docs-btn"
            onClick={onShowDocs}
            aria-label={docsLabel}
          >
            <i className="fas fa-folder-open" />
          </button>
          <button
            type="button"
            className={'case-action-mobile-cell case-status-btn ' + status.cls}
            onClick={openStatusWarning}
          >
            {status.label}
          </button>
          <button
            type="button"
            className="case-action-mobile-cell case-edit-btn"
            onClick={openEdit}
            aria-label={t('edit')}
          >
            <i className="fas fa-pen" />
          </button>
          <button
            type="button"
            className="case-action-mobile-cell case-delete-btn-v143"
            data-case-delete-v143="1"
            onClick={onDeleteCase}
            aria-label={deleteLabel}
          >
            <i className="fas fa-trash" />
          </button>
        </div>
      </div>
      {/* /case-detail-sticky-top */}

      <div
        className="case-detail-dark-wrapper"
        onDragOver={onWrapperDragOver}
        onDrop={onWrapperDrop}
      >
        <CaseLastHearingCard caseId={caseId} />

        {/* Two-column body: fields on the right (in RTL), documents + tasks
         *  stacked on the left. The new wrapper is laid out by the CSS rule
         *  .case-detail-main-row in globals.css; collapses to a single
         *  column on narrow viewports. */}
        <div className="case-detail-main-row">
          <div className="case-detail-fields-col">
            {/* Main detail grid. The grid carries all three case-main-detail-grid-vNNN
             *  classes so the chained CSS rules from globals.css apply (v141 → v215
             *  → v219 → v220). Inside, we render only the v220 boxed-field block —
             *  v141 and v215 blocks are intentionally omitted (CSS hid them when
             *  v220 was present anyway). */}
            <div className="detail-grid case-main-detail-grid-v141 case-main-detail-grid-v215 case-main-detail-grid-v219 case-main-detail-grid-v220">
              <div
                className="case-detail-mobile-fields-v220 case-detail-mobile-fields-v215"
                data-v220="1"
              >
                <BoxedField label={pick(lang, 'שם לקוח', 'اسم الموكل', 'Client name')} value={clientLabel} />
                <BoxedField label={pick(lang, 'מספר תיק', 'رقم الملف', 'Case number')} value={c.caseNumber || ''} />
                <BoxedField label={pick(lang, 'מהות התביעה', 'نوع الدعوى', 'Nature of the claim')} value={titleStr} full />
                <BoxedField label={pick(lang, 'בית משפט', 'المحكمة', 'Court')} value={court || ''} />
                <BoxedField
                  label={pick(lang, 'יתרת חוב', 'الدين', 'Balance due')}
                  value={money(balance)}
                  balance
                />
              </div>
            </div>
          </div>

          <div className="case-detail-side-col">
            <CaseRecentDocumentsPanel
              caseId={caseId}
              onShowAll={onShowDocs}
              onDelete={onDeleteDoc}
              onDropFile={(file) => {
                // Drag-and-drop into the case's documents panel: open the
                // new-event modal pre-locked to this case + document type
                // + the dropped file. Lawyer types description then saves.
                modalStack.open(
                  <NewEventModal
                    preselectedCaseId={caseId}
                    preselectedType="document"
                    preselectedFile={file}
                  />,
                );
              }}
            />

            <CaseTasksPanel
              caseId={caseId}
              onNewTask={onNewTask}
              onEditTask={editTask}
              onMarkDone={markTaskDone}
              onDeleteTask={removeTask}
              onShowAll={openTasksScreen}
            />
          </div>
        </div>


        <CaseTimelineSection caseId={caseId} onOpenDoc={onOpenDoc} startEdit={startTimelineEdit} />
      </div>
    </Modal>
  );
}

function BoxedField({
  label,
  value,
  full,
  balance,
}: {
  label: string;
  value: string;
  full?: boolean;
  balance?: boolean;
}) {
  return (
    <div
      className={
        'case-field-v220 case-field-v215' +
        (full ? ' case-field-full-v220 case-field-full-v215' : '') +
        (balance ? ' case-field-balance-v220 case-field-balance-v215' : '')
      }
    >
      <span className="case-field-label-v220 case-field-label-v215">{label}</span>
      <span className="case-field-value-v220 case-field-value-v215">{value || '-'}</span>
    </div>
  );
}

/** Port of caseDocumentsPanelHtml (source line 3657). */
function CaseRecentDocumentsPanel({
  caseId,
  onShowAll,
  onDelete,
  onDropFile,
}: {
  caseId: string;
  onShowAll: () => void;
  onDelete: (id: string) => void;
  onDropFile?: (file: File) => void;
}) {
  const { state } = useAppState();
  const { lang } = useT();
  const [isDragging, setIsDragging] = useState(false);

  const onDragOver = (e: React.DragEvent<HTMLElement>) => {
    if (!onDropFile) return;
    // Only react to file drags — ignore text/element drags.
    if (!e.dataTransfer.types.includes('Files')) return;
    e.preventDefault();
    e.stopPropagation();
    e.dataTransfer.dropEffect = 'copy';
    setIsDragging(true);
  };
  const onDragLeave = (e: React.DragEvent<HTMLElement>) => {
    if (!onDropFile) return;
    // Only flip the visual state when we leave the section itself, not
    // when we move between its inner children.
    if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
    setIsDragging(false);
  };
  const onDrop = (e: React.DragEvent<HTMLElement>) => {
    if (!onDropFile) return;
    e.preventDefault();
    e.stopPropagation();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) onDropFile(file);
  };
  const docs = caseDocumentsForCase(caseId, state.documentsArr, state.tasksArr);
  const recent = docs.slice(0, 2);
  const title = pick(lang, 'מסמכים אחרונים בתיק', 'آخر مستندات القضية', 'Recent case documents');
  const countLabel = pick(lang, `${docs.length} מסמכים`, `${docs.length} مستندات`, `${docs.length} documents`);
  const showAllLabel = pick(lang, 'הצג את כל המסמכים', 'عرض كل المستندات', 'Show all documents');
  const emptyText =
    pick(
      lang,
      'אין מסמכים שמורים לתיק זה. לחץ מסמכי התיק כדי להעלות מסמך או לבצע סנכרון תיק.',
      'لا توجد مستندات محفوظة لهذه القضية. اضغط مستندات القضية لرفع مستند أو مزامنة القضية.',
      'No documents are saved for this case. Click Case documents to upload a document or sync the case.',
    );

  const moreCount = Math.max(0, docs.length - recent.length);
  const moreLabel =
    moreCount > 0
      ? pick(
        lang,
        `הצג ${moreCount} מסמכים נוספים`,
        `عرض ${moreCount} مستندات إضافية`,
        `Show ${moreCount} more documents`,
      )
      : '';

  return (
    <section
      id={'caseRecentDocumentsPanel_' + caseId}
      data-case-id={caseId}
      className={
        'case-documents-panel case-recent-documents-panel' +
        (isDragging ? ' is-drop-target' : '')
      }
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onDrop={onDrop}
    >
      <div className="case-documents-head">
        <h3>
          <i className="fas fa-file-lines" />
          {title}
        </h3>
        <div className="case-documents-head-actions">
          <span className="case-documents-count">{countLabel}</span>
          <button type="button" className="case-document-btn open" onClick={onShowAll}>
            <i className="fas fa-folder-open" />
            {showAllLabel}
          </button>
        </div>
      </div>
      {recent.length === 0 ? (
        <div className="case-documents-empty">{emptyText}</div>
      ) : (
        <div className="case-documents-list">
          {recent.map((doc) => {
            const fileName =
              doc.fileName ||
              (doc as { storedFileName?: string }).storedFileName ||
              '';
            return (
              <div key={doc.id} className="case-document-row" data-doc-id={doc.id}>
                <div className="case-document-main">
                  <div className="case-document-title">
                    <i className="fas fa-file-lines" />
                    <span title={fileName}>{fileName}</span>
                  </div>
                </div>
                <div className="case-document-actions">
                  {!doc.isTask && (
                    <button
                      type="button"
                      className="case-document-btn delete"
                      onClick={() => onDelete(doc.id)}
                    >
                      <i className="fas fa-trash" />
                      {pick(lang, 'מחק', 'حذف', 'Delete')}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          {moreCount > 0 && (
            <div className="case-documents-more">
              <button type="button" className="case-document-btn open" onClick={onShowAll}>
                <i className="fas fa-layer-group" />
                {moreLabel}
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}

/** Port of caseTasksPanelHtml (source line 5056). */
function CaseTasksPanel({
  caseId,
  onNewTask,
  onEditTask,
  onMarkDone,
  onDeleteTask,
  onShowAll,
}: {
  caseId: string;
  onNewTask: () => void;
  onEditTask: (id: string) => void;
  onMarkDone: (id: string) => void;
  onDeleteTask: (id: string) => void;
  onShowAll: () => void;
}) {
  const { state } = useAppState();
  const { t, lang } = useT();
  const items = caseTaskItems(caseId, state.tasksArr);
  // Sharia / Church / Druze court → every task in this case reads in Arabic.
  const caseObjForLang = state.casesArr.find(
    (x) => String(x.id) === String(caseId),
  );
  const taskArabicOnly = isArabicOnlyCourt(
    caseObjForLang?.court || caseObjForLang?.courtAr,
  );

  // Show exactly ONE task at a time inside .case-tasks-list; the rest are
  // reached by scrolling. The list's height is set to a single task's natural
  // height and the panel shrinks to it. This is done IMPERATIVELY with
  // setProperty(..., 'important') because the stylesheet pins this panel with
  // a high-specificity ID rule (#caseTasksPanel_<id> { height:258px } and the
  // list to flex:1 1 auto) that a normal inline style / class rule can't beat.
  //
  // The task height is measured from each row's inner columns (text + actions),
  // NOT the row's own offsetHeight — the row carries min-height:100%, so its
  // own height is inflated to the list and would feed back on itself. The inner
  // columns are never stretched, so they report the true content height.
  const multi = items.length > 1;
  const listRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = listRef.current;
    if (!el) return;
    const panel = el.closest('.case-tasks-panel') as HTMLElement | null;
    const clear = () => {
      ['flex', 'height', 'overflow-y', 'scroll-snap-type', 'scrollbar-gutter'].forEach(
        (p) => el.style.removeProperty(p),
      );
      (Array.from(el.children) as HTMLElement[]).forEach((row) => {
        row.style.removeProperty('min-height');
        row.style.removeProperty('scroll-snap-align');
      });
      if (panel)
        ['height', 'max-height', 'flex'].forEach((p) => panel.style.removeProperty(p));
    };
    if (!multi) {
      clear();
      return;
    }
    let lastPageH = -1;
    const apply = () => {
      const rows = Array.from(el.children) as HTMLElement[];
      if (rows.length === 0) return;
      let maxRow = 0;
      for (const row of rows) {
        const cs = getComputedStyle(row);
        const padV =
          (parseFloat(cs.paddingTop) || 0) + (parseFloat(cs.paddingBottom) || 0);
        const borderV =
          (parseFloat(cs.borderTopWidth) || 0) +
          (parseFloat(cs.borderBottomWidth) || 0);
        let inner = 0;
        for (const child of Array.from(row.children) as HTMLElement[]) {
          inner = Math.max(inner, child.offsetHeight);
        }
        maxRow = Math.max(maxRow, inner + padV + borderV);
      }
      if (maxRow <= 0) return;
      const csl = getComputedStyle(el);
      const lpad =
        (parseFloat(csl.paddingTop) || 0) + (parseFloat(csl.paddingBottom) || 0);
      const pageH = Math.ceil(maxRow + lpad);
      if (pageH === lastPageH) return; // already applied — avoid an RO loop
      lastPageH = pageH;
      // Beat the ID rule's !important by setting our own !important inline.
      el.style.setProperty('flex', '0 0 auto', 'important');
      el.style.setProperty('height', pageH + 'px', 'important');
      el.style.setProperty('overflow-y', 'auto', 'important');
      el.style.setProperty('scroll-snap-type', 'y mandatory', 'important');
      el.style.setProperty('scrollbar-gutter', 'stable', 'important');
      if (panel) {
        // Shrink the panel to one task (it was pinned to 258px) so there's no
        // empty gap below the single visible task.
        panel.style.setProperty('height', 'auto', 'important');
        panel.style.setProperty('max-height', 'none', 'important');
        panel.style.setProperty('flex', '0 0 auto', 'important');
      }
      // Make EACH row fill exactly one task height (so the next task can't peek
      // in below the current one) and snap. Done imperatively too, so it works
      // even if the CSS min-height:100% / scroll-snap rules don't match.
      for (const row of rows) {
        row.style.setProperty('min-height', maxRow + 'px', 'important');
        row.style.setProperty('scroll-snap-align', 'start', 'important');
      }
    };
    const raf = requestAnimationFrame(() => requestAnimationFrame(apply));
    const ro = new ResizeObserver(apply);
    Array.from(el.children).forEach((c) => ro.observe(c));
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      clear();
    };
  }, [items, lang, multi]);

  return (
    <section className="case-tasks-panel" id={'caseTasksPanel_' + caseId}>
      <div className="case-tasks-head">
        <h3>
          <i className="fas fa-list-check" />
          {pick(lang, 'משימות פתוחות בתיק', 'مهام مفتوحة في القضية', 'Open tasks in the case')}
        </h3>
        <div className="tasks-head-row-tight">
          <span className="tasks-head-cell tasks-head-cell-count">
            {items.length} {tasksLabel(lang)}
          </span>
          <button
            type="button"
            className="tasks-head-cell tasks-head-cell-btn"
            onClick={onShowAll}
          >
            <i className="fas fa-list" />
            <span>{pick(lang, 'כל המשימות', 'كل المهام', 'All tasks')}</span>
          </button>
          <button
            type="button"
            className="tasks-head-cell tasks-head-cell-btn"
            onClick={onNewTask}
          >
            <i className="fas fa-plus" />
            <span>{pick(lang, 'משימה חדשה', 'مهمة جديدة', 'New task')}</span>
          </button>
        </div>
      </div>
      {items.length === 0 ? (
        <div className="case-tasks-empty">
          {pick(
            lang,
            'אין משימות פתוחות לתיק זה.',
            'لا توجد مهام مفتوحة لهذه القضية.',
            'No open tasks for this case.',
          )}
        </div>
      ) : (
        <div className="case-tasks-list" ref={listRef}>
          {items.map((task) => {
            const due = taskDueInfo(task, lang);
            return (
              <div key={task.id} className={'case-task-row ' + due.cls}>
                <div>
                  <div className="case-task-title">
                    <ArabicText
                      text={task.title || ''}
                      toArabic={taskArabicOnly}
                    />
                  </div>
                  <div className="case-task-meta">
                    <span>{due.text}</span>
                    <span className={'task-status-badge ' + taskStatusClass(task.status)}>
                      {taskStatusLabel(task.status, lang)}
                    </span>
                    <span className={'task-priority-badge ' + taskPriorityClass(task.priority)}>
                      {taskPriorityLabel(task.priority, lang)}
                    </span>
                  </div>
                  {task.notes && <div className="sub">{task.notes}</div>}
                </div>
                <div className="case-task-actions">
                  {task.status !== 'done' && (
                    <button
                      type="button"
                      className="task-mini-action done"
                      onClick={() => onMarkDone(task.id)}
                    >
                      <i className="fas fa-check" />
                      {pick(lang, 'בוצע', 'تم', 'Done')}
                    </button>
                  )}
                  <button
                    type="button"
                    className="task-mini-action edit"
                    onClick={() => onEditTask(task.id)}
                  >
                    <i className="fas fa-pen" />
                    {t('edit')}
                  </button>
                  <button
                    type="button"
                    className="task-mini-action delete"
                    onClick={() => onDeleteTask(task.id)}
                  >
                    <i className="fas fa-trash" />
                    {pick(lang, 'מחק', 'حذف', 'Delete')}
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}

type TimelineFilterType = 'note' | 'call' | 'task' | 'document';

interface TimelineEntry {
  id: string;
  /** The record's own id in its store (timelineItems or documentsArr). */
  sourceId: string;
  type: TimelineFilterType;
  title: string;
  description: string;
  date: string;
  docId?: string;
  /** Source file name (with extension) for document entries — drives the
   *  file-type icon. Empty for non-document rows or documents with no file. */
  fileName?: string;
}

/** Lower-cased extension of a file name ('' when there is none). */
function fileExt(fileName?: string): string {
  const name = fileName || '';
  if (!name.includes('.')) return '';
  return name.split('.').pop()?.toLowerCase() || '';
}

/** Extra class for the timeline icon wrapper so PDFs read red while Word
 *  files (and everything else) keep the standard blue document color. */
function documentToneClass(fileName?: string): string {
  return fileExt(fileName) === 'pdf' ? ' timeline-icon-pdf' : '';
}

/** The colour a file type is known by — Adobe's red for a PDF, Word's blue,
 *  Excel's green, PowerPoint's orange. Unknown types stay neutral grey. */
function documentTypeColor(fileName?: string): string {
  switch (documentTypeIcon(fileName)) {
    case 'fa-file-pdf':
      return '#e2231a';
    case 'fa-file-word':
      return '#2b579a';
    case 'fa-file-excel':
      return '#217346';
    case 'fa-file-powerpoint':
      return '#d24726';
    case 'fa-file-image':
      return '#0e9f6e';
    case 'fa-file-audio':
    case 'fa-file-video':
      return '#7c3aed';
    default:
      return '#94a3b8';
  }
}

/** Pick a file-type FontAwesome 6 (`fas`) icon from a document's file name.
 *  Falls back to the generic file icon when the extension is unknown or the
 *  name is missing (e.g. timeline-sourced rows that carry no actual file). */
function documentTypeIcon(fileName?: string): string {
  const ext = fileExt(fileName);
  switch (ext) {
    case 'pdf':
      return 'fa-file-pdf';
    case 'doc':
    case 'docx':
    case 'rtf':
    case 'odt':
      return 'fa-file-word';
    case 'xls':
    case 'xlsx':
    case 'csv':
    case 'ods':
      return 'fa-file-excel';
    case 'ppt':
    case 'pptx':
    case 'odp':
      return 'fa-file-powerpoint';
    case 'jpg':
    case 'jpeg':
    case 'png':
    case 'gif':
    case 'webp':
    case 'bmp':
    case 'svg':
    case 'heic':
    case 'tif':
    case 'tiff':
      return 'fa-file-image';
    case 'mp3':
    case 'wav':
    case 'm4a':
    case 'ogg':
    case 'aac':
      return 'fa-file-audio';
    case 'mp4':
    case 'mov':
    case 'avi':
    case 'mkv':
    case 'webm':
      return 'fa-file-video';
    case 'zip':
    case 'rar':
    case '7z':
    case 'gz':
      return 'fa-file-zipper';
    case 'txt':
    case 'md':
      return 'fa-file-lines';
    default:
      return 'fa-file';
  }
}

/** Extract a millisecond timestamp from an app-generated ID like
 *  "NOTE-1778933686481" or "DOC-1778933715086". Used as a stable sort key
 *  so notes, calls, tasks and documents interleave correctly when they
 *  share the same calendar date. */
function idTimestamp(id: string | undefined): number {
  if (!id) return 0;
  const m = String(id).match(/(\d{10,})/);
  return m ? Number(m[1]) : 0;
}

function caseTimelineEntries(
  caseId: string,
  state: ReturnType<typeof useAppState>['state'],
  lang: Lang,
): Array<TimelineEntry & { sortKey: number }> {
  const items: Array<TimelineEntry & { sortKey: number }> = [];

  state.timelineItems
    .filter((t) => String(t.caseId) === String(caseId))
    .forEach((t) => {
      const rawType = String(t.type || 'note').toLowerCase();
      const type: TimelineFilterType =
        rawType === 'document'
          ? 'document'
          : rawType === 'task'
            ? 'task'
            : rawType === 'call'
              ? 'call'
              : 'note';
      const idTs = idTimestamp(t.id);
      const dateTs = t.date ? Date.parse(t.date) || 0 : 0;
      items.push({
        id: 't_' + t.id,
        sourceId: String(t.id),
        type,
        title: (lang === 'ar' ? t.titleAr || t.title : t.title || t.titleAr) || '',
        description:
          (lang === 'ar'
            ? t.descriptionAr || t.description
            : t.description || t.descriptionAr) || '',
        date: t.date || '',
        fileName: (t as { fileName?: string }).fileName || '',
        sortKey: idTs || dateTs,
      });
    });

  state.documentsArr
    .filter((d) => String(d.caseId || '') === String(caseId))
    .forEach((d) => {
      const uploadedAt = (d as { uploadedAt?: string }).uploadedAt;
      const upTs = uploadedAt ? Date.parse(uploadedAt) || 0 : 0;
      const idTs = idTimestamp(d.id);
      const dateTs = d.date ? Date.parse(d.date) || 0 : 0;
      items.push({
        id: 'd_' + d.id,
        sourceId: String(d.id),
        type: 'document',
        title: (lang === 'ar' ? d.titleAr || d.title : d.title || d.titleAr) || d.fileName || '-',
        description:
          (lang === 'ar'
            ? d.descriptionAr || d.description
            : d.description || d.descriptionAr) || '',
        date: d.date || '',
        docId: d.id,
        // The icon (and its color) is derived from the extension, so prefer a
        // candidate that actually carries one — `fileName` sometimes falls
        // back to the plain title, which has none.
        fileName:
          [
            d.fileName,
            (d as { storedFileName?: string }).storedFileName,
            d.relativePath,
          ].find((n) => n && n.includes('.')) ||
          d.fileName ||
          '',
        sortKey: upTs || idTs || dateTs,
      });
    });

  // Newest first across all types, with millisecond resolution.
  return items.sort((a, b) => b.sortKey - a.sortKey);
}

/** Delete a document from every screen: the documents list (and with it its
 *  upload note and summary in the brain "הערות" tab), the hearings auto-filed
 *  from it, and this browser's generation markers. The save's deletion of the
 *  documents row makes the Worker drop its summary, draft and suggested action. */
function deleteDocumentEverywhere(
  docId: string,
  state: ReturnType<typeof useAppState>['state'],
  dispatch: ReturnType<typeof useAppState>['dispatch'],
): void {
  const next = removeDocumentEverywhere(docId, state.documentsArr, state.eventsList);
  dispatch({ type: 'SET_DOCUMENTS', documents: next.documents });
  if (next.eventsChanged) dispatch({ type: 'SET_EVENTS', events: next.events });
  forgetGenAttempts(docId);
}

function CaseTimelineSection({
  caseId,
  onOpenDoc,
  startEdit = false,
}: {
  caseId: string;
  onOpenDoc: (docId: string) => void;
  startEdit?: boolean;
}) {
  const { state, dispatch } = useAppState();
  const { lang } = useT();
  const confirmDelete = useDeleteConfirm();
  const [selected, setSelected] = useState<Set<TimelineFilterType>>(new Set());
  const [searchQuery, setSearchQuery] = useState('');
  // "עריכה" mode: each row shows a delete button, for removing an entry that was
  // added to the wrong case.
  const [editMode, setEditMode] = useState(startEdit);
  // Edit mode also lets a document's displayed name be changed (the stored
  // file keeps its own name, so its summary and draft stay attached).
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renameValue, setRenameValue] = useState('');

  const saveRename = () => {
    const name = renameValue.trim();
    const id = renamingId;
    setRenamingId(null);
    if (!id || !name) return;
    const doc = state.documentsArr.find((d) => String(d.id) === String(id));
    if (!doc) return;
    const shown = (lang === 'ar' ? doc.titleAr || doc.title : doc.title || doc.titleAr) || doc.fileName || '';
    if (name === shown) return;
    // The other language's name follows when it was empty or the same name.
    const follows = (v: string | undefined) => !v || v === shown;
    dispatch({
      type: 'SET_DOCUMENTS',
      documents: state.documentsArr.map((d) =>
        String(d.id) === String(id)
          ? {
              ...d,
              title: lang !== 'ar' || follows(d.title) ? name : d.title,
              titleAr: lang === 'ar' || follows(d.titleAr) ? name : d.titleAr,
            }
          : d,
      ),
    });
  };

  const removeEntry = async (e: TimelineEntry) => {
    const name = e.title ? ' "' + e.title + '"' : '';
    const message =
      e.type === 'document'
        ? pick(
          lang,
          `למחוק את המסמך${name} מהתיק? הוא יימחק מכל המסכים, יחד עם התקציר, טיוטת התגובה והדיון שנוסף ממנו. הקובץ עצמו יישאר ב-Dropbox.`,
          `حذف المستند${name} من القضية؟ سيُحذف من كل الشاشات مع ملخصه ومسودة الرد والجلسة التي أُضيفت منه. الملف نفسه يبقى في Dropbox.`,
          `Delete the document${name} from the case? It will be removed from every screen, together with its summary, the response draft and the hearing added from it. The file itself stays in Dropbox.`,
        )
        : e.type === 'task'
          ? pick(
            lang,
            `למחוק את המשימה${name}? היא תימחק מרשימת המשימות ומציר הזמן.`,
            `حذف المهمة${name}؟ ستُحذف من قائمة المهام ومن الجدول الزمني.`,
            `Delete the task${name}? It will be removed from the task list and the timeline.`,
          )
          : e.type === 'call'
            ? pick(
              lang,
              `למחוק את השיחה${name}?`,
              `حذف المكالمة${name}؟`,
              `Delete the call${name}?`,
            )
            : pick(
              lang,
              `למחוק את ההערה${name}? היא תימחק גם מהערות התיק שמשמשות להכנת טיוטות.`,
              `حذف الملاحظة${name}؟ ستُحذف أيضاً من ملاحظات القضية التي تُستخدم في صياغة الردود.`,
              `Delete the note${name}? It will also be removed from the case notes used to prepare drafts.`,
            );
    if (!(await confirmDelete(message))) return;
    if (e.docId) {
      deleteDocumentEverywhere(e.docId, state, dispatch);
    } else if (e.type === 'task') {
      const next = removeTaskEverywhere(e.sourceId, state.tasksArr, state.timelineItems);
      dispatch({ type: 'SET_TASKS', tasks: next.tasks });
      dispatch({ type: 'SET_TIMELINE', timeline: next.timeline });
    } else {
      dispatch({
        type: 'SET_TIMELINE',
        timeline: state.timelineItems.filter((t) => String(t.id) !== e.sourceId),
      });
    }
  };

  const entries = caseTimelineEntries(caseId, state, lang);
  const q = searchQuery.trim().toLowerCase();
  const filtered = entries.filter((e) => {
    if (selected.size > 0 && !selected.has(e.type)) return false;
    if (q) {
      const hay = (e.title + ' ' + e.description).toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });

  const toggle = (t: TimelineFilterType) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(t)) next.delete(t);
      else next.add(t);
      return next;
    });
  };
  const clear = () => setSelected(new Set());

  const labels =
    lang === 'ar'
      ? { clear: 'إلغاء التحديد', note: 'ملاحظة', call: 'مكالمة', task: 'مهمة', document: 'مستند', open: 'فتح المستند', empty: 'لا توجد إدخالات في الجدول الزمني.', edit: 'تحرير', done: 'إنهاء', remove: 'حذف', rename: 'تغيير اسم المستند', save: 'حفظ الاسم' }
      : lang === 'en'
        ? { clear: 'Clear selection', note: 'Note', call: 'Call', task: 'Task', document: 'Document', open: 'Open document', empty: 'No entries in the timeline.', edit: 'Edit', done: 'Done', remove: 'Delete', rename: 'Rename document', save: 'Save name' }
      : { clear: 'ניקוי בחירה', note: 'הערה', call: 'שיחה', task: 'משימה', document: 'מסמך', open: 'פתח מסמך', empty: 'אין רשומות בציר הזמן.', edit: 'עריכה', done: 'סיום', remove: 'מחיקה', rename: 'שינוי שם המסמך', save: 'שמירת השם' };

  const FILTERS: { key: TimelineFilterType; cls: string; icon: string }[] = [
    { key: 'note', cls: 'filter-note', icon: 'fa-note-sticky' },
    { key: 'call', cls: 'filter-call', icon: 'fa-phone-volume' },
    { key: 'task', cls: 'filter-task', icon: 'fa-circle-check' },
    { key: 'document', cls: 'filter-document', icon: 'fa-file' },
  ];

  return (
    <>
      <div className="case-timeline-sticky">
      <div className="case-timeline-search-row">
        <input
          className="case-timeline-search"
          type="search"
          placeholder={
            pick(
              lang,
              'חיפוש במסמכים, משימות, שיחות והערות',
              'بحث في المستندات، المهام، المكالمات والملاحظات',
              'Search documents, tasks, calls and notes',
            )
          }
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
      </div>
      <div id="caseTimelineFilters" className="case-timeline-filter-bar">
        {FILTERS.map((f) => (
          <button
            key={f.key}
            type="button"
            className={
              'case-timeline-filter-btn ' + f.cls + (selected.has(f.key) ? ' active' : '')
            }
            onClick={() => toggle(f.key)}
          >
            <i className={'fas ' + f.icon} />
            <span>{labels[f.key]}</span>
          </button>
        ))}
        <button
          type="button"
          className={'case-timeline-filter-btn filter-edit' + (editMode ? ' active' : '')}
          onClick={() => setEditMode((v) => !v)}
          aria-pressed={editMode}
        >
          <i className={'fas ' + (editMode ? 'fa-check' : 'fa-pen')} />
          <span>{editMode ? labels.done : labels.edit}</span>
        </button>
      </div>
      </div>
      <div
        id="caseTimelineList"
        className={'detail-grid' + (editMode ? ' timeline-edit-mode' : '')}
      >
        {filtered.length === 0 ? (
          <div className="case-timeline-empty">{labels.empty}</div>
        ) : (
          filtered.map((e) => (
            <div key={e.id} className="detail-row">
              <span style={{ flex: 1, display: 'flex', flexDirection: 'column', gap: 4 }}>
                <span className="timeline-title-line" style={{ fontWeight: 850 }}>
                  <span className="timeline-leading-meta">
                    <span
                      className={
                        'timeline-icon timeline-icon-' +
                        e.type +
                        (e.type === 'document' ? documentToneClass(e.fileName) : '')
                      }
                    >
                      <i
                        className={
                          'fas ' +
                          (e.type === 'document'
                            ? documentTypeIcon(e.fileName)
                            : e.type === 'task'
                              ? 'fa-circle-check'
                              : e.type === 'call'
                                ? 'fa-phone-volume'
                                : 'fa-note-sticky')
                        }
                      />
                    </span>
                    <span className="timeline-date-small timeline-date-near-icon">{e.date || ''}</span>
                  </span>
                  {e.type === 'document' && e.docId && renamingId === e.docId ? (
                    <input
                      autoFocus
                      type="text"
                      value={renameValue}
                      onChange={(ev) => setRenameValue(ev.target.value)}
                      onKeyDown={(ev) => {
                        if (ev.key === 'Enter') saveRename();
                        else if (ev.key === 'Escape') setRenamingId(null);
                      }}
                      aria-label={labels.rename}
                      style={{
                        flex: '1 1 220px',
                        minWidth: 0,
                        height: 36,
                        padding: '0 10px',
                        border: '1.5px solid var(--primary)',
                        borderRadius: 10,
                        font: 'inherit',
                        fontWeight: 700,
                      }}
                    />
                  ) : e.type === 'document' && e.docId ? (
                    <span
                      className="timeline-doc-link"
                      onDoubleClick={() => onOpenDoc(e.docId as string)}
                      title={labels.open}
                      style={{
                        cursor: 'pointer',
                        color: 'var(--primary)',
                      }}
                    >
                      {e.title}
                    </span>
                  ) : (
                    <span>{e.title}</span>
                  )}
                  {e.description && <em className="sub timeline-inline-description">{e.description}</em>}
                </span>
              </span>
              {editMode && e.type === 'document' && e.docId && (
                <button
                  type="button"
                  className="timeline-entry-delete-btn"
                  style={{ borderColor: '#bfdbfe', background: '#eff6ff', color: '#1d4ed8' }}
                  onClick={() => {
                    if (renamingId === e.docId) saveRename();
                    else {
                      setRenameValue(e.title === '-' ? '' : e.title);
                      setRenamingId(e.docId as string);
                    }
                  }}
                  aria-label={(renamingId === e.docId ? labels.save : labels.rename) + (e.title ? ' ' + e.title : '')}
                  title={renamingId === e.docId ? labels.save : labels.rename}
                >
                  <i className={'fas ' + (renamingId === e.docId ? 'fa-check' : 'fa-pen')} />
                </button>
              )}
              {editMode && (
                <button
                  type="button"
                  className="timeline-entry-delete-btn"
                  onClick={() => void removeEntry(e)}
                  aria-label={labels.remove + (e.title ? ' ' + e.title : '')}
                  title={labels.remove}
                >
                  <i className="fas fa-trash" />
                </button>
              )}
            </div>
          ))
        )}
      </div>
    </>
  );
}

/**
 * AI brain screen for a case — opened by the floating brain button
 * on the Case Detail screen. Layout matches the user's mockup:
 * header (back / title+subtitle / AI status pill), 2×2 case-info
 * grid, tab row (notes / tasks / documents), the active tab's
 * content, and a per-document AI analysis section with 2×2
 * action cards (reply draft, doc parse, action suggestion,
 * task created). AI summaries / drafts are placeholder text for
 * now; real model output can be wired in later without touching
 * the layout.
 */

/** Open the reply draft as a new Word document: build a Word-openable .doc
 *  (HTML-based, RTL for Hebrew/Arabic, line breaks preserved) and download it.
 *  Double-clicking the downloaded file opens Word with the draft text. */
export function openDraftInWord(text: string, title: string): void {
  const esc = (s: string) =>
    s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/\n/g, '<br/>');
  const html =
    '<html xmlns:o="urn:schemas-microsoft-com:office:office" ' +
    'xmlns:w="urn:schemas-microsoft-com:office:word" ' +
    'xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="utf-8"/>' +
    '<title>' +
    esc(title) +
    '</title></head><body dir="rtl" ' +
    "style=\"font-family:'David','Times New Roman',Arial,sans-serif;" +
    'font-size:12pt;line-height:1.5;text-align:right;">' +
    esc(text) +
    '</body></html>';
  const blob = new Blob(['﻿', html], { type: 'application/msword' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download =
    (title || 'draft').replace(/[\\/:*?"<>|]+/g, '_').slice(0, 80) + '.doc';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function CaseBrainScreen({ caseId }: { caseId: string }) {
  const brainAnnexPick = useAnnexPick();
  const { state, dispatch } = useAppState();
  const { lang } = useT();
  const modalStack = useModalStack();
  // Mirror the latest tasks/events into refs. The decision-split effect below
  // dispatches FULL-array replacements from inside an async callback (after the
  // AI split resolves), so it must spread the CURRENT arrays — not the snapshot
  // captured when the effect ran — or a task/event added during that window
  // would be silently overwritten.
  const tasksRef = useRef(state.tasksArr);
  const eventsRef = useRef(state.eventsList);
  useEffect(() => {
    tasksRef.current = state.tasksArr;
  }, [state.tasksArr]);
  useEffect(() => {
    eventsRef.current = state.eventsList;
  }, [state.eventsList]);
  const close = () => modalStack.close(modalStack.topId() ?? 0);
  const [tab, setTab] = useState<'notes' | 'tasks' | 'documents'>('documents');
  // Which document the "פענוח" + "טיוטת תגובה" boxes focus on. null = default
  // (the newest filed document). Clicking a row in "מסמכים נוספים בתיק" sets it.
  const [selectedDocId, setSelectedDocId] = useState<string | null>(null);
  // A different case is opened → forget any previous selection so the boxes fall
  // back to that case's newest document.
  useEffect(() => {
    setSelectedDocId(null);
  }, [caseId]);

  // Document summary for the "פענוח המסמך" card — fetched from Cloudflare by
  // the primary document's file name, in the active language. Falls back to
  // the static placeholder text when unavailable (see lib/summary.ts).
  const [docSummary, setDocSummary] = useState<string | null>(null);
  const [summaryLoaded, setSummaryLoaded] = useState(false);
  // The text actually shown in the "פענוח המסמך" box. For most documents it's
  // the plain summary; for a court DECISION/PROTOCOL it's the split form —
  // the operative decision first, then a separator, then the rest.
  const [decodeText, setDecodeText] = useState<string | null>(null);
  // Per-document cache of the composed decision split ('' = checked, no split),
  // so re-renders / language toggles restore it without re-calling the AI.
  const splitCacheRef = useRef<Map<string, string>>(new Map());
  // For Sharia / Christian / Druze courts (forceArabicCourt) the "משימה שנוצרה"
  // box must read in Arabic ONLY. The decision split runs in Arabic for these
  // courts, so we capture its Arabic task title here (cached per document) and
  // prefer it over the stored task / D1 description, which may be Hebrew.
  const taskArCacheRef = useRef<Map<string, string>>(new Map());
  const [decisionTaskAr, setDecisionTaskAr] = useState<string | null>(null);
  // The final Arabic text for the "משימה שנוצרה" box in Arabic-only courts. When
  // the resolved task text is Hebrew (a stored task / D1 description) it's
  // translated to Arabic; null while translating. Only used when forceArabicCourt.
  const [taskArText, setTaskArText] = useState<string | null>(null);
  // The language the "פענוח המסמך" box renders in — the DOCUMENT's own
  // language. The reply-draft card must match it (Arabic doc → Arabic draft).
  const [docLang, setDocLang] = useState<'ar' | 'he' | null>(null);
  // Documents we've already TRIED to generate a summary / draft for, so a slow
  // (and costly) Claude generation runs at most once per document — PERSISTED
  // in localStorage so it isn't re-fired every time the brain modal re-opens.
  const genAttemptRef = useRef<Set<string> | null>(null);
  if (genAttemptRef.current === null) genAttemptRef.current = loadGenAttempts();
  const genAttempts = genAttemptRef.current;

  // The party WE represent — the case's client, both spellings joined — passed
  // to every AI call (suggested action + draft classification) so the model can
  // tell which side is ours and never propose the opposing party's move or a
  // reply to a document our own side authored.
  const representedClientName = useMemo(() => {
    const co = state.casesArr.find((x) => String(x.id) === String(caseId));
    const cl = co ? state.clients.find((x) => x.id === co.clientId) : undefined;
    return cl
      ? [cl.name, cl.nameAr]
          .map((s) => (s || '').trim())
          .filter(Boolean)
          .join(' / ')
      : '';
  }, [caseId, state.casesArr, state.clients]);

  // The lawyer's authoritative "צד מיוצג" override for THIS case ('' = automatic
  // AI inference). Loaded from localStorage per case; fed to /api/suggest-action
  // so the model treats it as fact instead of inferring.
  const [partyOverride, setPartyOverride] = useState<string>('');
  useEffect(() => {
    setPartyOverride(loadPartyOverrides()[caseId] || '');
  }, [caseId]);
  const onChangePartyOverride = (value: string) => {
    setPartyOverride(value);
    savePartyOverride(caseId, value);
    // The generation effect below depends on partyOverride and regenerates the
    // suggestion (with the override as ground truth) on this change.
  };

  // The document the header + "פענוח" + "טיוטת תגובה" boxes focus on: the one
  // picked from "מסמכים נוספים בתיק", or — by default — the LAST filed document
  // (newest first). If it hasn't been analyzed yet, the boxes try to GENERATE
  // its summary/draft on demand (see the effects below) so they aren't empty.
  const primaryDoc = useMemo(() => {
    const all = caseDocumentsForCase(caseId, state.documentsArr);
    if (selectedDocId) {
      const picked = all.find((d) => String(d.id) === String(selectedDocId));
      if (picked) return picked;
    }
    return all[0];
  }, [caseId, state.documentsArr, selectedDocId]);

  // Sharia / Druze / Christian ecclesiastical case → every box (decode, draft,
  // suggested action, task) must render in Arabic only, regardless of the app
  // language or an individual document's own language.
  const forceArabicCourt = useMemo(() => {
    const co = state.casesArr.find((x) => String(x.id) === String(caseId));
    return isArabicOnlyCourt(co?.court || co?.courtAr);
  }, [caseId, state.casesArr]);

  useEffect(() => {
    const primary = primaryDoc;
    const caseObj = state.casesArr.find((x) => String(x.id) === String(caseId));
    const client = caseObj
      ? state.clients.find((x) => x.id === caseObj.clientId)
      : undefined;
    const original = primary?.fileName;
    // D1 keys app uploads by the renamed saved name, so reconstruct it.
    const renamed = original
      ? filingFileName(client, caseObj, original, primary?.id)
      : undefined;
    if (!original && !caseId) {
      setDocSummary(null);
      setDocLang(null);
      setSummaryLoaded(true);
      return;
    }
    let cancelled = false;
    setSummaryLoaded(false);
    (async () => {
      // No `caseId` fallback — the box must show THIS document's own summary
      // (matched by its renamed name / DOC-NNN id), never another document's.
      let data = await fetchDocumentSummaryBoth({ renamed, original });
      // The last document has no summary yet → GENERATE one on demand (PDF
      // only, once per document). Needs ANTHROPIC_API_KEY on the Next server.
      if (
        !data &&
        primary &&
        /\.pdf$/i.test(original || '') &&
        !genAttempts.has('summary:' + primary.id)
      ) {
        rememberGenAttempt(genAttempts, 'summary:' + primary.id);
        const gen = await generateDocumentSummary({
          relativePath: primary.relativePath,
          fileName: renamed || original || '',
          clientId: primary.clientId,
          caseId,
        });
        if (gen) data = gen;
      }
      if (cancelled) return;
      if (!data) {
        setDocSummary(null);
        setDocLang(null);
        setSummaryLoaded(true);
        return;
      }
      // Effective render language of the box: the document's own language
      // (normalized, tolerant of variant/empty `language` values), falling
      // back to the app language only when it's genuinely undetectable. The
      // "טיוטת תגובה" card reuses this via `docLang` so an Arabic document
      // gets an Arabic draft too.
      // Sharia / Druze / Christian court → force Arabic (use the ar summary,
      // which is always populated); otherwise the document's own language.
      const dl = forceArabicCourt ? 'ar' : resolveDocLang(data, lang);
      setDocLang(dl);
      setDocSummary(
        forceArabicCourt
          ? (data.ar || data.orig || data.he || '').trim() || null
          : pickNativeSummary(data, lang),
      );
      setSummaryLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [primaryDoc, state.casesArr, state.clients, caseId, lang]);

  // For a court DECISION / PROTOCOL document (detected by type/title/file name
  // OR by decision markers in the summary — a decision is often written ON a
  // defense, so the file is named "כתב הגנה" but the summary says "החלטה…"),
  // split the summary so the decode box shows the operative DECISION first, a
  // separator, then the rest. Also create the TASK the decision imposes
  // (action + deadline) in the tasks table, deduped so it's added once.
  useEffect(() => {
    const primary = primaryDoc;
    if (docSummary == null) {
      setDecodeText(null);
      setDecisionTaskAr(null);
      return;
    }
    if (!primary) {
      setDecodeText(docSummary);
      setDecisionTaskAr(null);
      return;
    }
    // Restore the cached Arabic task title (if any) for this document.
    setDecisionTaskAr(taskArCacheRef.current.get(primary.id) || null);
    const cached = splitCacheRef.current.get(primary.id);
    if (cached) {
      setDecodeText(cached); // restore composed split (no re-call)
      return;
    }
    setDecodeText(docSummary); // plain summary by default
    // The decision split (operative-decision header + Hebrew/Arabic labels) is
    // meaningful only for Hebrew/Arabic documents. For any other language
    // (English, French, …) show the plain native summary as-is.
    if (!isRtlText(docSummary)) {
      splitCacheRef.current.set(primary.id, '');
      return;
    }
    if (cached === '') return; // already checked: this document has no decision
    if (!isDecisionOrProtocol(primary, docSummary)) {
      splitCacheRef.current.set(primary.id, '');
      return;
    }
    let cancelled = false;
    // The party WE represent (the case's client) — pass both spellings so the
    // model can tell which side (plaintiff/defendant) is ours and create the
    // task only for the obligation imposed on OUR client, not the other side.
    const caseForClient = state.casesArr.find(
      (x) => String(x.id) === String(caseId),
    );
    const clientForSplit = caseForClient
      ? state.clients.find((x) => x.id === caseForClient.clientId)
      : undefined;
    const clientNameForSplit = clientForSplit
      ? [clientForSplit.name, clientForSplit.nameAr]
          .map((s) => (s || '').trim())
          .filter(Boolean)
          .join(' / ')
      : '';
    (async () => {
      const split = await splitDecisionSummary(
        docSummary,
        docLang || (lang === 'ar' ? 'ar' : 'he'),
        state.officeName || undefined,
        clientNameForSplit || undefined,
      );
      if (cancelled) return;
      if (!split || !split.decision) {
        splitCacheRef.current.set(primary.id, '');
        return;
      }
      // 1. Decode box: decision on top, separator, then the rest.
      const hl = docLang || lang;
      const dHead = hl === 'ar' ? '🔷 القرار:' : '🔷 ההחלטה:';
      const rHead = hl === 'ar' ? '📄 مضمون المستند:' : '📄 תוכן המסמך:';
      const composed = [dHead + '\n' + split.decision]
        .concat(split.rest ? [rHead + '\n' + split.rest] : [])
        .join('\n\n──────────\n\n');
      splitCacheRef.current.set(primary.id, composed);
      setDecodeText(composed);
      // 2. Create the decision's task (e.g. "respond within 20 days"), deduped
      //    against existing tasks + the persisted import-keys (so a deleted
      //    task isn't resurrected and it's never duplicated).
      const caseObj = state.casesArr.find(
        (x) => String(x.id) === String(caseId),
      );
      const clientId = caseObj?.clientId || '';

      // 2a. The decision's TASK (e.g. "respond within 20 days") → a real Task
      //     with its deadline, tagged as AI-imported in the notes (so the
      //     imported deadline is marked as coming from the AI).
      const title = split.taskTitle.trim();
      // For Arabic-only courts the split ran in Arabic, so `title` is Arabic —
      // remember it (cached per document) as the text the "משימה שנוצרה" box
      // must show, overriding any Hebrew stored task / D1 description.
      if (forceArabicCourt) {
        taskArCacheRef.current.set(primary.id, title);
        setDecisionTaskAr(title || null);
      }
      if (title) {
        const taskKey = decisionTaskKey(caseId, title);
        const exists = tasksRef.current.some(
          (t) => String(t.caseId) === String(caseId) && t.title === title,
        );
        if (!decisionImportKeys.has(taskKey) && !exists) {
          rememberDecisionImportKey(decisionImportKeys, taskKey);
          dispatch({
            type: 'ADD_TASKS',
            tasks: [
              {
                // Stable id per case + DECISION DOCUMENT so it's idempotent with
                // the server-side batch (same source_id → upsert, never
                // duplicated) — keyed on the document, not just the case, so a
                // SECOND decision in the same case gets its own id instead of
                // colliding with the first (which produced a duplicate-id task).
                id: 'TASK-DEC-' + caseId + '-' + primary.id,
                title,
                caseId,
                clientId,
                dueDate: split.taskDueDate || '',
                status: 'open',
                priority: 'normal',
                notes: AI_IMPORT_NOTE_BILINGUAL,
                createdAt: new Date().toISOString(),
              },
            ],
          });
        }
      }

      // 2b. The decision's HEARING DATE → a calendar event carrying ONLY the
      //     date (title "מועד דיון" — no decision content), tagged as
      //     AI-imported. Deduped by day against existing hearings + the
      //     persisted import keys (shared with the /api/decision importer so
      //     the two paths never double-file the same hearing).
      //
      //     BUT a decision that only sets a DEADLINE to file a response is a
      //     TASK deadline, NOT a hearing — never file it as "מועד דיון". When the
      //     summary is such a filing deadline we (a) don't create a hearing, and
      //     (b) HEAL the case: remove any hearing a previous run (or the
      //     /api/decision importer) wrongly filed from this decision.
      const filingDeadline = decisionDateIsFilingDeadline(docSummary);
      const hearingDay = (split.hearingDate || '').slice(0, 10);
      if (filingDeadline) {
        const evDecId = 'EV-DEC-' + caseId;
        const dupDays = new Set(
          [hearingDay, (split.taskDueDate || '').slice(0, 10)].filter((d) =>
            /^\d{4}-\d{2}-\d{2}$/.test(d),
          ),
        );
        const isMisfiledHearing = (e: CalendarEvent) =>
          String(e.caseId) === String(caseId) &&
          String(e.type).toLowerCase().startsWith('hearing') &&
          // This path's own event is always from THIS (latest) decision, so it's
          // safe to drop; the importer's is matched by its decision-import note
          // on the deadline day only, so unrelated hearings are never touched.
          (String(e.id) === evDecId ||
            (dupDays.has(String(e.dateTime).slice(0, 10)) &&
              (e.description === HEARING_FROM_DECISION_HE ||
                e.descriptionAr === HEARING_FROM_DECISION_AR)));
        if (eventsRef.current.some(isMisfiledHearing)) {
          dispatch({
            type: 'SET_EVENTS',
            events: eventsRef.current.filter((e) => !isMisfiledHearing(e)),
          });
        }
      } else if (/^\d{4}-\d{2}-\d{2}$/.test(hearingDay)) {
        const time = /^\d{2}:\d{2}$/.test(split.hearingTime)
          ? split.hearingTime
          : '09:00';
        const hearingIso = officeDateTimeToIso(hearingDay, time.slice(0, 2), time.slice(3, 5));
        const hearingKey = 'hearing:' + caseId + ':' + hearingDay;
        const hearingExists = eventsRef.current.some(
          (e) =>
            String(e.caseId) === String(caseId) &&
            String(e.type).toLowerCase().startsWith('hearing') &&
            String(e.dateTime).slice(0, 10) === hearingDay,
        );
        if (hearingIso && !decisionImportKeys.has(hearingKey) && !hearingExists) {
          rememberDecisionImportKey(decisionImportKeys, hearingKey);
          dispatch({
            type: 'ADD_EVENTS',
            events: [
              {
                id: 'EV-DEC-' + caseId + '-' + primary.id,
                caseId,
                clientId,
                client_source_id: clientId,
                case_source_id: caseId,
                title: 'מועד דיון',
                titleAr: 'موعد جلسة',
                dateTime: hearingIso,
                description: HEARING_FROM_DECISION_HE,
                descriptionAr: HEARING_FROM_DECISION_AR,
                type: 'hearingMeeting',
              },
            ],
          });
        }
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docSummary, primaryDoc, docLang, lang]);

  // Reply draft for the "טיוטת תגובה" card — the draft prepared (by the Make
  // pipeline, stored in D1 `drafts`) for the SAME document the "פענוח המסמך"
  // box decodes (primaryDoc).
  const [replyDraft, setReplyDraft] = useState<string | null>(null);
  const [draftLoaded, setDraftLoaded] = useState(false);
  // Gate: a reply draft is only shown when it's actually needed. Who filed the
  // document is read off the SIGNATURE at its END — signed by our registered
  // lawyer (Settings) / עו"ד אשרף שריף, or filed for the client we represent →
  // it's our own filing, no draft. Signed by the OPPOSING party's counsel →
  // draft. A judge's decision, or any document containing one, ALWAYS gets a
  // draft. `draftNeeded` drives whether the "טיוטת תגובה" card renders.
  const [draftNeeded, setDraftNeeded] = useState(true);
  // True while the "עדכן טיוטה" button is re-running Claude (skill + notes) for
  // the focused document — disables the button and swaps its label to a busy one.
  const [regenBusy, setRegenBusy] = useState(false);
  useEffect(() => {
    const primary = primaryDoc;
    if (!primary && !caseId) {
      setReplyDraft(null);
      setDraftNeeded(true);
      setDraftLoaded(true);
      return;
    }
    let cancelled = false;
    setDraftLoaded(false);
    (async () => {
      const caseObj = state.casesArr.find((x) => String(x.id) === String(caseId));
      const client = caseObj
        ? state.clients.find((x) => x.id === caseObj.clientId)
        : undefined;
      const renamed =
        primary && primary.fileName
          ? filingFileName(client, caseObj, primary.fileName, primary.id)
          : primary?.fileName;
      const isPdf = /\.pdf$/i.test(primary?.fileName || '');

      // preferLang = the "פענוח" box language, so the draft is copied verbatim
      // from the matching column (draft_ar for Arabic doc, draft_he for Hebrew).
      const state0 = await fetchDraftState(
        {
          caseId,
          documentId: primary?.id,
          preferLang: docLang,
          forceArabic: forceArabicCourt,
        },
        lang,
      );

      const apply = (text: string | null, needed: boolean) => {
        if (cancelled) return;
        setDraftNeeded(needed);
        setReplyDraft(needed ? text : null);
        setDraftLoaded(true);
      };

      // 1. Already classified as "no draft needed". Rows classified BEFORE the
      //    current rule (a decision INSIDE a document also gets a reply draft)
      //    may be stale, so re-check each such document ONCE with the cheap
      //    classifier. If it now needs a draft the row has no text, so generate
      //    it right after.
      if (state0.status === 'not_needed') {
        if (!primary || !isPdf || genAttempts.has('draftdecisionrule:' + primary.id))
          return apply(null, false);
        rememberGenAttempt(genAttempts, 'draftdecisionrule:' + primary.id);
        const { draftNeeded: neededNow } = await classifyDraftDecision({
          relativePath: primary.relativePath,
          fileName: renamed || primary.fileName || '',
          clientId: primary.clientId,
          caseId,
          documentId: primary.id,
          lawyerName: state.officeName || undefined,
          clientName: representedClientName || undefined,
        });
        if (!neededNow) return apply(null, false);
        const notesContext = caseNotesContext(
          aggregateCaseNotes({
            caseId,
            clients: state.clients,
            cases: state.casesArr,
            documents: state.documentsArr,
            timeline: state.timelineItems,
            lang,
          }),
        );
        const { draftNeeded: needed } = await generateDocumentDraft({
          relativePath: primary.relativePath,
          fileName: renamed || primary.fileName || '',
          clientId: primary.clientId,
          caseId,
          documentId: primary.id,
          lawyerName: state.officeName || undefined,
          clientName: representedClientName || undefined,
          notesContext,
        });
        if (!needed) return apply(null, false);
        const re = await fetchDraftState(
          {
            caseId,
            documentId: primary.id,
            preferLang: docLang,
            forceArabic: forceArabicCourt,
          },
          lang,
        );
        return apply(re.text, true);
      }
      // Approved WITH text → show it. Approved but EMPTY (e.g. an older
      // generation that produced no draft) falls through to (3) to regenerate,
      // so an opposing document always ends up with a counter-draft.
      if (state0.status === 'approved' && state0.text) {
        // Drafts written BEFORE the office's rule (no draft for our own filing;
        // a judge's decision only when it orders our side to respond) are
        // re-checked ONCE with the cheap classifier. The text is kept in the
        // database either way — only the card is hidden.
        if (primary && isPdf && !genAttempts.has('draftresponserule:' + primary.id)) {
          rememberGenAttempt(genAttempts, 'draftresponserule:' + primary.id);
          const { draftNeeded: stillNeeded } = await classifyDraftDecision({
            relativePath: primary.relativePath,
            fileName: renamed || primary.fileName || '',
            clientId: primary.clientId,
            caseId,
            documentId: primary.id,
            lawyerName: state.officeName || undefined,
            clientName: representedClientName || undefined,
          });
          if (!stillNeeded) return apply(null, false);
        }
        return apply(state0.text, true);
      }

      // 2. Unclassified Make draft (status='draft', has text) → classify ONCE
      //    (cheap, no regeneration). Keep the existing text when still needed.
      if (state0.status === 'draft' && state0.text) {
        if (!isPdf) return apply(state0.text, true); // can't classify → show
        if (genAttempts.has('draftcheck:' + primary!.id)) {
          return apply(state0.text, true);
        }
        rememberGenAttempt(genAttempts, 'draftcheck:' + primary!.id);
        const { draftNeeded: needed } = await classifyDraftDecision({
          relativePath: primary!.relativePath,
          fileName: renamed || primary!.fileName || '',
          clientId: primary!.clientId,
          caseId,
          documentId: primary!.id,
          // Our office/lawyer name from Settings → the worker treats documents
          // NOT authored by us as the opposing side (→ counter-draft required).
          lawyerName: state.officeName || undefined,
          // The client we represent — a document filed on their behalf is also
          // "ours", so no counter-draft is produced against our own side.
          clientName: representedClientName || undefined,
        });
        if (!needed) return apply(null, false);
        const re = await fetchDraftState(
          {
            caseId,
            documentId: primary!.id,
            preferLang: docLang,
            forceArabic: forceArabicCourt,
          },
          lang,
        );
        return apply(re.text ?? state0.text, true);
      }

      // 3. No usable draft text yet (no row, or an approved/draft row that came
      //    back empty) → GENERATE on demand (PDF only, once per document). The
      //    worker now MUST return a full counter-draft for any opposing /
      //    court-ordered document, so an opposing-party document is never left
      //    without a draft. `draftv2` key so documents attempted before this
      //    mandate get one fresh regeneration.
      if (primary && isPdf && !genAttempts.has('draftv3notes:' + primary.id)) {
        rememberGenAttempt(genAttempts, 'draftv3notes:' + primary.id);
        // All notes on the case (client note + document-upload notes + brain
        // quick-action notes) → fed to the draft AI as guiding context.
        const notesContext = caseNotesContext(
          aggregateCaseNotes({
            caseId,
            clients: state.clients,
            cases: state.casesArr,
            documents: state.documentsArr,
            timeline: state.timelineItems,
            lang,
          }),
        );
        const { draftNeeded: needed } = await generateDocumentDraft({
          relativePath: primary.relativePath,
          fileName: renamed || primary.fileName || '',
          clientId: primary.clientId,
          caseId,
          documentId: primary.id,
          // Our office/lawyer name from Settings → a document NOT authored by us
          // is the opposing side, so a counter-draft is generated.
          lawyerName: state.officeName || undefined,
          clientName: representedClientName || undefined,
          notesContext,
        });
        if (!needed) return apply(null, false);
        const re = await fetchDraftState(
          {
            caseId,
            documentId: primary.id,
            preferLang: docLang,
            forceArabic: forceArabicCourt,
          },
          lang,
        );
        return apply(re.text, true);
      }

      // 4. Nothing to classify (non-PDF, or already attempted) → show whatever
      //    we have without hiding.
      return apply(state0.text, true);
    })();
    return () => {
      cancelled = true;
    };
  }, [primaryDoc, caseId, lang, docLang, state.casesArr, state.clients]);

  // "עדכן טיוטה" button handler — regenerate the reply draft ON DEMAND. Hands the
  // focused PDF to the Worker's /api/draft, which reads the active drafting skill
  // (skills table) as the governing template + this case's notes (case_notes AND
  // the brain "הערות" tab, passed as notesContext) and writes a fresh draft that
  // keeps the skill's structure. The freshly-saved draft is read back and shown.
  const regenerateDraft = useCallback(async () => {
    const primary = primaryDoc;
    // Only PDFs can be read by Claude; nothing to regenerate otherwise.
    if (!primary || regenBusy || !/\.pdf$/i.test(primary.fileName || '')) return;
    setRegenBusy(true);
    try {
      const caseObj = state.casesArr.find((x) => String(x.id) === String(caseId));
      const client = caseObj
        ? state.clients.find((x) => x.id === caseObj.clientId)
        : undefined;
      const renamed =
        primary.fileName
          ? filingFileName(client, caseObj, primary.fileName, primary.id)
          : primary.fileName;
      // Every note shown in the "הערות" tab (client note + document-upload notes
      // + brain quick-action notes) → guiding context for the draft AI.
      const notesContext = caseNotesContext(
        aggregateCaseNotes({
          caseId,
          clients: state.clients,
          cases: state.casesArr,
          documents: state.documentsArr,
          timeline: state.timelineItems,
          lang,
        }),
      );
      const { draftNeeded: needed } = await generateDocumentDraft({
        relativePath: primary.relativePath,
        fileName: renamed || primary.fileName || '',
        clientId: primary.clientId,
        caseId,
        documentId: primary.id,
        // Our office/lawyer name → a document NOT authored by us is the opposing
        // side, so a counter-draft is generated.
        lawyerName: state.officeName || undefined,
        clientName: representedClientName || undefined,
        notesContext,
      });
      setDraftNeeded(needed);
      if (!needed) {
        setReplyDraft(null);
      } else {
        const re = await fetchDraftState(
          {
            caseId,
            documentId: primary.id,
            preferLang: docLang,
            forceArabic: forceArabicCourt,
          },
          lang,
        );
        setReplyDraft(re.text);
      }
      setDraftLoaded(true);
    } finally {
      setRegenBusy(false);
    }
  }, [
    primaryDoc,
    regenBusy,
    caseId,
    docLang,
    lang,
    forceArabicCourt,
    state.casesArr,
    state.clients,
    state.documentsArr,
    state.timelineItems,
    state.officeName,
  ]);

  // "הצעה לפעולה" card content — the latest AI suggested action for this case,
  // pulled from D1 `case_suggested_actions.suggested_action` (written by the
  // Make pipeline) via the Worker. Falls back to the static placeholder text
  // when the case has no suggested action yet.
  const [suggestedDetail, setSuggestedDetail] =
    useState<SuggestedActionDetail | null>(null);
  // The date the procedural deadline is counted FROM — defaults to the
  // triggering (primary) document's date, and is editable in the box. Reset
  // whenever the focused document changes (see the effect keyed on primaryDoc).
  const [anchorDate, setAnchorDate] = useState<string>('');
  useEffect(() => {
    if (!caseId) {
      setSuggestedDetail(null);
      return;
    }
    let cancelled = false;
    (async () => {
      // Show any existing suggestion immediately — preferring the saved one for
      // the currently-selected represented party.
      const existing = await fetchSuggestedActionDetailed(caseId, partyOverride);
      if (!cancelled && existing) setSuggestedDetail(existing);
      // Once the document summary is ready, generate a COURT-MATCHED suggestion
      // (once per case): the worker maps the case's court to the right
      // legal_actions track ("שלום/מחוזי"→אזרחי, "משפחה"→משפחה+אזרחי,
      // "עבודה/ביטוח לאומי"→עבודה, "שרעי"→שרעי, "עליון/בג״ץ"→בג״ץ) and picks the
      // next step from THAT list — replacing a possibly court-mismatched one.
      // Key by the LATEST document too, so a newly-filed document (e.g. a
      // defense just added) regenerates the suggestion for the new stage.
      const caseObj = state.casesArr.find(
        (x) => String(x.id) === String(caseId),
      );
      const court = caseObj
        ? (lang === 'ar'
            ? caseObj.courtAr || caseObj.court
            : caseObj.court || caseObj.courtAr) || ''
        : '';
      // Sharia / Druze / Christian court → the suggestion text must be Arabic.
      const suggestLang: 'he' | 'ar' = forceArabicCourt
        ? 'ar'
        : lang === 'ar'
          ? 'ar'
          : 'he';
      // Number of documents in the case → part of the key so ADDING or REMOVING
      // any document regenerates the suggestion against the new document chain.
      const caseDocCount = caseDocumentsForCase(
        caseId,
        state.documentsArr,
      ).length;
      // Include the court, target language AND the document count in the key so
      // that changing the court/language, or the set of filed documents,
      // regenerates a stage-appropriate suggestion instead of a stale one.
      // The suggestion is chosen AGAINST / IN LIGHT OF the decoded content of
      // the last document (the "פענוח המסמך האחרון" box) — for a decision that's
      // the split form (operative decision first). Fall back to the plain
      // summary when the decode text isn't ready.
      const decisionContent = (decodeText || docSummary || '').trim();
      const suggestKey =
        'suggest:' +
        caseId +
        ':' +
        (primaryDoc?.id || 'none') +
        ':' +
        court.trim().toLowerCase() +
        ':' +
        suggestLang +
        ':n' +
        caseDocCount +
        // Regenerate once the decode box switches from the plain summary to the
        // operative-decision split, so the suggestion reflects the decision.
        ':d' +
        decisionContent.length +
        // Prompt version — bump to force a one-time regeneration so cached
        // suggestions pick up the improved (professional legal Arabic, no
        // transliteration) prompt.
        ':v3ar' +
        // Represented-party override → regenerate for the newly-chosen side
        // (the worker treats it as ground truth).
        ':party' +
        (partyOverride || 'auto');
      if (summaryLoaded && !genAttempts.has(suggestKey)) {
        rememberGenAttempt(genAttempts, suggestKey);
        const gen = await generateSuggestedActionDetailed({
          caseId,
          clientId: caseObj?.clientId,
          court,
          docSummary: decisionContent,
          documentName: primaryDoc?.fileName,
          lang: suggestLang,
          lawyerName: state.officeName || undefined,
          clientName: representedClientName || undefined,
          representedParty: partyOverride || undefined,
        });
        if (!cancelled && gen) setSuggestedDetail(gen);
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    caseId,
    lang,
    summaryLoaded,
    docSummary,
    decodeText,
    primaryDoc,
    partyOverride,
    state.casesArr,
    state.documentsArr,
  ]);

  // Default the deadline anchor to the triggering (primary) document's date
  // whenever the focused document changes; manual edits persist until then.
  useEffect(() => {
    const d =
      (primaryDoc?.date && String(primaryDoc.date).slice(0, 10)) ||
      (primaryDoc?.uploadedAt && String(primaryDoc.uploadedAt).slice(0, 10)) ||
      '';
    setAnchorDate(d);
  }, [primaryDoc?.id, primaryDoc?.date, primaryDoc?.uploadedAt]);

  // Live procedural-deadline view (due date + days remaining + urgency tone) for
  // the current suggestion, counted from the (editable) anchor date. Null when
  // the suggestion has no day-based deadline (e.g. a "wait for the court" reply).
  const deadlineView = useMemo(() => {
    if (!suggestedDetail) return null;
    return buildDeadlineView({
      anchorDate,
      deadlineDays: suggestedDetail.deadlineDays,
      deadlineText: suggestedDetail.deadline,
      lang,
    });
  }, [suggestedDetail, anchorDate, lang]);

  // Auto-import the computed procedural deadline as a Task (+ a calendar
  // reminder on today/future dates), deduped once per browser — mirroring
  // useCaseDecisionImport. Only when we have a concrete, day-based deadline.
  useEffect(() => {
    if (!caseId || !suggestedDetail || !deadlineView) return;
    const caseObj = state.casesArr.find((x) => String(x.id) === String(caseId));
    const clientId = caseObj?.clientId || '';
    const dueYmd = calendarDateValue(deadlineView.dueDate);
    const title = suggestedDetail.text.slice(0, 200);
    const docKey = primaryDoc?.id || 'none';

    // Task — priority scaled by urgency (overdue/critical → critical). Keyed by
    // (case + triggering document) WITHOUT the due date, so later anchor-date
    // edits (which only change the live display) never spawn a duplicate.
    const taskKey = 'procdl:task:' + caseId + ':' + docKey;
    // An open task of this case due the same day IS this step: the suggestion is
    // reworded on every regeneration, so comparing titles let duplicates in.
    const taskExists = tasksRef.current.some(
      (t) =>
        String(t.caseId) === String(caseId) &&
        (t.title === title ||
          (t.status !== 'done' && !!dueYmd && String(t.dueDate || '').slice(0, 10) === dueYmd)),
    );
    if (!decisionImportKeys.has(taskKey) && !taskExists) {
      rememberDecisionImportKey(decisionImportKeys, taskKey);
      const priority: 'critical' | 'urgent' | 'normal' =
        deadlineView.urgency === 'overdue' || deadlineView.urgency === 'critical'
          ? 'critical'
          : deadlineView.urgency === 'warning'
            ? 'urgent'
            : 'normal';
      dispatch({
        type: 'ADD_TASKS',
        tasks: [
          {
            id: 'TASK-' + String(Date.now()),
            title,
            caseId,
            clientId,
            dueDate: dueYmd,
            status: 'open',
            priority,
            notes: PROC_DEADLINE_NOTE_BILINGUAL,
            createdAt: new Date().toISOString(),
          },
        ],
      });
    }

    // Calendar reminder on the due date — only when it's today or in the future
    // (don't backfill past-dated events for old documents). Type 'reminder', not
    // a hearing, so it never feeds caseHearingCandidates.
    if (deadlineView.daysRemaining >= 0) {
      const evKey = 'procdl:ev:' + caseId + ':' + docKey;
      const evExists = eventsRef.current.some(
        (e) =>
          String(e.caseId) === String(caseId) &&
          String(e.type) === 'reminder' &&
          String(e.dateTime).slice(0, 10) === dueYmd,
      );
      const iso = officeDateTimeToIso(dueYmd, '09', '00');
      if (iso && !decisionImportKeys.has(evKey) && !evExists) {
        rememberDecisionImportKey(decisionImportKeys, evKey);
        dispatch({
          type: 'ADD_EVENTS',
          events: [
            {
              id: 'EV-' + String(Date.now() + 1),
              caseId,
              clientId,
              client_source_id: clientId,
              case_source_id: caseId,
              title: 'תזכורת: ' + title,
              titleAr: 'تذكير: ' + title,
              dateTime: iso,
              description: PROC_DEADLINE_NOTE_HE,
              descriptionAr: PROC_DEADLINE_NOTE_AR,
              type: 'reminder',
            },
          ],
        });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [caseId, suggestedDetail, deadlineView, primaryDoc, dispatch]);

  // Decision-derived task + hearing for the latest (decision) document,
  // imported from Cloudflare and shown in the "משימה שנוצרה" card. The
  // import (creating the Task + hearing event) is shared with the main
  // CaseDetail via useCaseDecisionImport.
  const decisionInfo = useCaseDecisionImport(caseId);

  // Sharia / Christian / Druze courts → the "משימה שנוצרה" box must read in
  // Arabic ONLY. Resolve the task text (Arabic decision-split title first, then
  // the stored task / D1 description) and, if it still contains Hebrew, translate
  // it to Arabic. Computed here — before the early return below — so this hook
  // always runs (stable hook order). Cached per source string in translateToArabic.
  const firstOpenTaskTitleForCase = (() => {
    const open = state.tasksArr.filter(
      (tk) => String(tk.caseId) === String(caseId) && tk.status !== 'done',
    );
    const pick =
      open.find((tk) => tk.priority === 'critical') ||
      open.find((tk) => tk.priority === 'urgent') ||
      open[0];
    return pick?.title || '';
  })();
  const taskBaseForArabic = forceArabicCourt
    ? (
        decisionTaskAr ||
        decisionInfo?.taskDescription ||
        firstOpenTaskTitleForCase ||
        ''
      ).trim()
    : '';
  useEffect(() => {
    if (!forceArabicCourt) {
      setTaskArText(null);
      return;
    }
    if (!taskBaseForArabic) {
      setTaskArText('');
      return;
    }
    if (!hasHebrewText(taskBaseForArabic)) {
      setTaskArText(taskBaseForArabic);
      return;
    }
    let cancelled = false;
    translateToArabic(taskBaseForArabic).then((ar) => {
      if (!cancelled) setTaskArText(ar || taskBaseForArabic);
    });
    return () => {
      cancelled = true;
    };
  }, [forceArabicCourt, taskBaseForArabic]);

  const c = state.casesArr.find((x) => String(x.id) === String(caseId));
  if (!c) return null;
  const client = state.clients.find((x) => x.id === c.clientId);
  const clientLabel = client ? clientDisplayName(client, lang) : '-';
  const courtLabel =
    (lang === 'ar' ? c.courtAr || c.court : c.court || c.courtAr) || '-';
  // Court track the "הצעה לפעולה" suggestion is drawn from (e.g. "שרעי"/"משפחה"),
  // shown as a small pill on the card — only when there IS a real suggestion.
  const courtTrackBadge = suggestedDetail
    ? caseCourtTrackLabel(c.court || c.courtAr, lang)
    : '';

  // "צד מיוצג" selector — defaults to automatic AI inference; picking a side
  // overrides it (fed to the worker as ground truth). Shown whenever there IS a
  // suggestion. When on automatic, the AI-detected side is shown alongside.
  const partySelectorNode = suggestedDetail ? (
    <label className="tw-flex tw-items-center tw-gap-1.5 tw-flex-wrap tw-text-[11px] tw-text-slate-500">
      <span className="tw-whitespace-nowrap tw-font-bold">
        {pick(lang, 'צד מיוצג:', 'الطرف الذي نمثّله:', 'Represented party:')}
      </span>
      <select
        value={partyOverride}
        onChange={(e) => onChangePartyOverride(e.target.value)}
        className="tw-rounded tw-border tw-border-slate-300 tw-bg-white tw-px-1.5 tw-py-0.5 tw-text-[11px] tw-text-slate-700"
      >
        {PARTY_OPTIONS.map((o) => (
          <option key={o.value || 'auto'} value={o.value}>
            {pick(lang, o.he, o.ar, o.en)}
          </option>
        ))}
      </select>
      {!partyOverride && suggestedDetail.representedParty ? (
        <span className="tw-whitespace-nowrap tw-text-slate-400">
          {(pick(lang, 'זוהה: ', 'المُكتشَف: ', 'Detected: ')) +
            partyLabel(suggestedDetail.representedParty, lang)}
        </span>
      ) : null}
    </label>
  ) : null;

  // The anchor-date editor — shown only when the suggestion has a day-based
  // deadline. Editing the date recomputes the countdown live.
  const anchorEditorNode =
    suggestedDetail && deadlineView ? (
      <label className="tw-flex tw-items-center tw-gap-1.5 tw-text-[11px] tw-text-slate-500">
        <span className="tw-whitespace-nowrap">
          {pick(lang, 'נספר מתאריך:', 'يُحتسب من تاريخ:', 'Counted from:')}
        </span>
        <input
          type="date"
          value={anchorDate}
          onChange={(e) => setAnchorDate(e.target.value)}
          className="tw-rounded tw-border tw-border-slate-300 tw-bg-white tw-px-1.5 tw-py-0.5 tw-text-[11px] tw-text-slate-700"
        />
      </label>
    ) : null;

  // Combined foot of the "הצעה לפעולה" card (party selector + anchor editor),
  // passed to both the mobile and desktop instances.
  const cardFooterNode =
    partySelectorNode || anchorEditorNode ? (
      <div className="tw-flex tw-flex-col tw-gap-1.5">
        {partySelectorNode}
        {anchorEditorNode}
      </div>
    ) : null;
  const deadlineChip = deadlineView
    ? { label: deadlineView.chipLabel, tone: deadlineView.tone }
    : undefined;

  // "פתח משימה" on the decision card: ensure the decision's task exists as a
  // real Task under this case/client (so it appears in the tasks screen and
  // the case-detail tasks), then open it. Dedupes by title within the case.
  const onOpenDecisionTask = () => {
    const desc = decisionInfo?.taskDescription;
    if (!desc) return;
    const existing = state.tasksArr.find(
      (t) => String(t.caseId) === String(caseId) && t.title === desc,
    );
    let taskId = existing?.id;
    if (!existing) {
      taskId = 'TASK-' + String(Date.now());
      dispatch({
        type: 'SET_TASKS',
        tasks: [
          ...state.tasksArr,
          {
            id: taskId,
            title: desc,
            caseId,
            clientId: c.clientId,
            dueDate: decisionInfo?.taskDueDate || '',
            status: 'open',
            priority: 'normal',
            createdAt: new Date().toISOString(),
          },
        ],
      });
    }
    close();
    modalStack.open(<TaskModal editTaskId={taskId ?? ''} />);
  };
  // Newest-first, so the primary document (docs[0]) is the last one filed —
  // its summary is what the "פענוח המסמך" box shows.
  const docs = caseDocumentsForCase(caseId, state.documentsArr);
  const tasksList = state.tasksArr.filter(
    (tk) => String(tk.caseId) === String(caseId),
  );
  // All notes recorded on this case (timeline items of type "note"),
  // newest first — shown in the case-brain "הערות" tab.
  // Every note attached to the case, from all sources: the brain quick-action
  // notes, the client's own note (client-details screen), and the notes typed
  // when a document was uploaded. Shown in the "הערות" tab and fed to the draft.
  const notesList = aggregateCaseNotes({
    caseId,
    clients: state.clients,
    cases: state.casesArr,
    documents: state.documentsArr,
    timeline: state.timelineItems,
    lang,
  });
  // Pick the next upcoming event for this case for the "מועד הדיון הבא"
  // card; fall back to the case's lastHearing field if none scheduled.
  const upcoming = state.eventsList
    .filter(
      (e) => e.caseId === c.id && new Date(e.dateTime).getTime() >= Date.now(),
    )
    .sort(
      (a, b) =>
        new Date(a.dateTime).getTime() - new Date(b.dateTime).getTime(),
    )[0];
  const hearingLabel = upcoming
    ? formatDMYTime(new Date(upcoming.dateTime))
    : c.lastHearing || '-';

  // Most recent PAST event for this case for the "מועד הדיון האחרון"
  // (last hearing) card; fall back to the case's lastHearing field.
  const lastPast = state.eventsList
    .filter(
      (e) => e.caseId === c.id && new Date(e.dateTime).getTime() < Date.now(),
    )
    .sort(
      (a, b) =>
        new Date(b.dateTime).getTime() - new Date(a.dateTime).getTime(),
    )[0];
  const lastHearingLabel = lastPast
    ? formatDMYTime(new Date(lastPast.dateTime))
    : c.lastHearing || '-';

  const T = {
    title:
      pick(
        lang,
        'התיק בסיוע הבינה המלאכותית',
        'القضية بمساعدة الذكاء الاصطناعي',
        'AI-assisted case',
      ),
    subtitle:
      pick(
        lang,
        'ניתוח מסמכים, החלטות, משימות וטיוטות תגובה באופן אוטומטי',
        'تحليل المستندات، القرارات، المهام ومسودات الردود تلقائياً',
        'Automatic analysis of documents, decisions, tasks and response drafts',
      ),
    aiActive: pick(lang, 'פעיל AI', 'AI نشط', 'AI active'),
    aiOn: pick(lang, 'פעיל', 'فعّال', 'Active'),
    back: pick(lang, 'חזרה', 'رجوع', 'Back'),
    backToCase: pick(lang, 'חזרה לפרטי תיק', 'العودة لتفاصيل القضية', 'Back to case details'),
    lastHearing: pick(lang, 'מועד הדיון האחרון', 'الموعد الأخير', 'Last hearing date'),
    client: pick(lang, 'לקוח', 'الموكل', 'Client'),
    caseNumber: pick(lang, 'מספר תיק', 'رقم الملف', 'Case number'),
    court: pick(lang, 'בית משפט', 'المحكمة', 'Court'),
    notes: pick(lang, 'הערות', 'ملاحظات', 'Notes'),
    tasks: pick(lang, 'משימות', 'مهام', 'Tasks'),
    documents: pick(lang, 'מסמכים', 'مستندات', 'Documents'),
    fileName: pick(lang, 'שם הקובץ', 'اسم الملف', 'File name'),
    summary: pick(lang, 'קיצור שנוצר על ידי AI', 'ملخص بواسطة AI', 'AI-generated summary'),
    status: pick(lang, 'סטטוס', 'الحالة', 'Status'),
    action: pick(lang, 'פעולה', 'إجراء', 'Action'),
    open: pick(lang, 'פתח', 'افتح', 'Open'),
    aiAnalyzed: pick(lang, 'נותח על ידי AI', 'تم التحليل بواسطة AI', 'Analysed by AI'),
    lastDocReceived:
      pick(
        lang,
        'המסמך האחרון שהתקבל בתיק זה הוא:',
        'المستند الأخير الذي تم استلامه في هذا الملف هو:',
        'The last document received in this case is:',
      ),
    replyDraft: pick(lang, 'טיוטת תגובה', 'مسودة الرد', 'Response draft'),
    replyDraftDesc:
      pick(
        lang,
        'הוכנה טיוטת כתב הגנה הכוללת הכחשות וטענות הגנה רלוונטיות.',
        'إعداد مسودة رد تشمل الإنكار والادعاءات ذات الصلة.',
        'A draft statement of defence was prepared, including denials and relevant defence arguments.',
      ),
    openDraft: pick(lang, 'פתח טיוטה', 'افتح المسودة', 'Open draft'),
    updateDraft: pick(lang, 'עדכן טיוטה', 'تحديث المسودة', 'Update draft'),
    updatingDraft: pick(lang, 'מעדכן…', 'جارٍ التحديث…', 'Updating…'),
    docParse: pick(lang, 'פענוח המסמך', 'تحليل المستند', 'Document analysis'),
    docParseDesc:
      pick(
        lang,
        'תביעה כספית על סך 250,000 ₪ בטענת הפרת חוזה.',
        'مطالبة مالية بمبلغ 250,000 شيكل بسبب خرق العقد.',
        'A monetary claim of ₪250,000 alleging breach of contract.',
      ),
    actionSuggestion: pick(lang, 'הצעה לפעולה', 'اقتراح إجراء', 'Suggested action'),
    actionSuggestionDesc:
      pick(
        lang,
        'לשקול הגשת דרישה לגילוי מסמכים והגשת בקשה לסילוק רכיבים לא מבוססים.',
        'يُنصح بتقديم طلب لاكتشاف مستندات من الطرف المقابل.',
        'Consider filing a demand for document discovery and a motion to strike unfounded components.',
      ),
    viewSuggestion: pick(lang, 'צפה בהצעה', 'عرض الاقتراح', 'View suggestion'),
    taskCreated: pick(lang, 'משימה שנוצרה', 'مهمة تم إنشاؤها', 'Task created'),
    taskCreatedDesc:
      pick(
        lang,
        'לאסוף הסכם, קבלות, תכתובות והוכחות וביצוע.',
        'لجمع المستندات والكشوفات والإثباتات وتنفيذها.',
        'Collect the agreement, receipts, correspondence and evidence, and carry out.',
      ),
    openTask: pick(lang, 'פתח משימה', 'افتح المهمة', 'Open task'),
    additionalDocs:
      pick(lang, 'מסמכים נוספים בתיק', 'مستندات إضافية في الملف', 'More documents in the case'),
    showMoreDocs: (n: number) =>
      pick(lang, `הצג עוד מסמכים (${n})`, `عرض ${n} مستندات إضافية`, `Show more documents (${n})`),
    noTasks: pick(lang, 'אין משימות', 'لا توجد مهام', 'No tasks'),
    noTaskToDo: pick(lang, 'אין משימה לביצוע', 'لا توجد مهمة للتنفيذ', 'No task to carry out'),
    noNotes: pick(lang, 'אין הערות', 'لا توجد ملاحظات', 'No notes'),
    noDocs: pick(lang, 'אין מסמכים', 'لا توجد مستندات', 'No documents'),
    // Sidebar cards
    createdTasksTitle: pick(lang, 'משימות שנוצרו', 'مهام تم إنشاؤها', 'Tasks created'),
    until: pick(lang, 'עד', 'حتى', 'Until'),
    urgent: pick(lang, 'דחוף', 'عاجل', 'Urgent'),
    viewAllTasks: pick(lang, 'צפייה בכל המשימות', 'عرض كل المهام', 'View all tasks'),
    upcomingHearingTitle: pick(lang, 'מועד דיון קרוב', 'موعد جلسة قريب', 'Upcoming hearing'),
    openCalendar: pick(lang, 'פתח ביומן', 'افتح في التقويم', 'Open in calendar'),
    quickActionsTitle: pick(lang, 'פעולות מהירות', 'إجراءات سريعة', 'Quick actions'),
    newDraft: pick(lang, 'תוסיף שיחה חדשה עם הלקוח', 'أضف مكالمة جديدة مع الموكل', 'Add a new call with the client'),
    newCallTitle: pick(lang, 'שיחה חדשה', 'مكالمة جديدة', 'New call'),
    newTask: pick(lang, 'צור משימה חדשה', 'إنشاء مهمة جديدة', 'Create a new task'),
    addNote:
      pick(
        lang,
        'הוספת הערות רלוונטיות לשימוש הבינה המלאכותית',
        'إضافة ملاحظات ذات صلة لاستخدام الذكاء الاصطناعي',
        'Add relevant notes for the AI to use',
      ),
    addNoteTitle: pick(lang, 'הוספת הערה לתיק', 'إضافة ملاحظة للملف', 'Add a note to the case'),
    newTaskTitle: pick(lang, 'משימה חדשה', 'مهمة جديدة', 'New task'),
  };

  const infoCards: Array<{
    icon: string;
    label: string;
    value: string;
    valueClass?: string;
    postponed?: boolean;
  }> = [
    {
      icon: 'fa-calendar-alt',
      label: T.lastHearing,
      value: lastHearingLabel,
      postponed: !!lastPast?.postponed,
      valueClass: 'tw-text-blue-600',
    },
    { icon: 'fa-user', label: T.client, value: clientLabel },
    {
      icon: 'fa-gavel',
      label: pick(lang, 'סוג התביעה', 'نوع الدعوى', 'Type of claim'),
      value: caseName(c, lang) || '-',
    },
    { icon: 'fa-folder', label: T.caseNumber, value: c.caseNumber || '-' },
    { icon: 'fa-landmark', label: T.court, value: courtLabel },
  ];

  const tabsData: Array<{
    key: typeof tab;
    label: string;
    icon: string;
  }> = [
    // RTL reading order: the first item renders on the right.
    // Requested order — documents first, then tasks, notes last.
    { key: 'documents', label: T.documents, icon: 'fa-file-alt' },
    { key: 'tasks', label: T.tasks, icon: 'fa-check-square' },
    { key: 'notes', label: T.notes, icon: 'fa-comment-alt' },
  ];

  // primaryDoc (the newest ANALYZED document) is defined above and drives the
  // expanded AI panel header + the summary/draft boxes. Remaining documents
  // land in the "מסמכים נוספים בתיק" table below.
  // The "משימות שנוצרו" preview card shows only OPEN (not-done) tasks, so a
  // task disappears from it once it's marked done. (The Tasks tab still
  // lists all tasks incl. done — reached via "צפייה בכל המשימות".)
  const openTasksList = tasksList.filter((tk) => tk.status !== 'done');
  const firstUrgentTask = openTasksList.find((tk) => tk.priority === 'critical') ||
    openTasksList.find((tk) => tk.priority === 'urgent') ||
    openTasksList[0];

  return (
    // `modern-portal-root` opts this Modal in to the Tailwind
    // utilities that are scoped via `important: '.modern-portal-root'`
    // in tailwind.config.ts. Without that class on an ancestor, the
    // `tw-*` classes used below would render unstyled.
    // `hideCloseX` so we don't double up with the absolute back
    // button at top-left.
    <Modal
      onClose={close}
      className="case-brain-modal modern-portal-root"
      hideCloseX={true}
      hideBackBtn={true}
    >
      <div className="case-brain-screen tw-flex tw-flex-col">
        {/* HEADER — "חזרה לפרטי תיק" pill on left, centered
         *  title+subtitle, "פעיל AI" pill on right. Same layout
         *  on mobile + desktop; padding scales up on lg.
         *  `case-brain-header` pins it to the top while the rest scrolls. */}
        <div className="case-brain-header tw-relative tw-pt-1">
          <button
            type="button"
            onClick={close}
            className="case-detail-back-btn tw-absolute tw-top-0 tw-left-0"
            aria-label={T.backToCase}
            title={T.backToCase}
            style={{ position: 'absolute' }}
          >
            <i className="fas fa-arrow-left" />
            <span className="tw-hidden sm:tw-inline">{T.backToCase}</span>
            <span className="sm:tw-hidden">{T.back}</span>
          </button>
          {/* Title sits on the buttons' row, centered on the SCREEN, BETWEEN
           *  "חזרה" (left) and "פעיל AI" (right). The padding is SYMMETRIC
           *  (px-20 = 80px each side) for two reasons: symmetry keeps the
           *  centre at the screen centre, and 80px is wide enough to fully
           *  clear BOTH absolute buttons so the two-line title can never slip
           *  under either one. Desktop keeps its own px-40 centering. */}
          <div className="case-brain-title-wrap tw-px-20 lg:tw-px-40 tw-text-center">
            <h2 className={`case-brain-title tw-m-0 ${lang === 'ar' ? 'tw-text-[9px]' : 'tw-text-[11px]'} lg:tw-text-2xl tw-font-extrabold tw-text-slate-900 tw-leading-tight lg:tw-leading-snug lg:tw-whitespace-nowrap`}>
              {/* Mobile: forced TWO lines (split the title in half at a word
               *  boundary) so each line fits between the buttons without
               *  spilling under them. Desktop: the full title, unchanged. */}
              {(() => {
                const w = T.title.trim().split(/\s+/);
                const mid = Math.ceil(w.length / 2);
                return (
                  <>
                    {/* nowrap on each half so neither line wraps further —
                     *  guarantees EXACTLY two lines, not three. */}
                    <span className="lg:tw-hidden tw-whitespace-nowrap">
                      {w.slice(0, mid).join(' ')}
                      <br />
                      {w.slice(mid).join(' ')}
                    </span>
                    <span className="tw-hidden lg:tw-inline">{T.title}</span>
                  </>
                );
              })()}
            </h2>
            <p className="tw-mt-1 tw-hidden lg:tw-block tw-text-[11px] lg:tw-text-sm tw-text-slate-500 tw-leading-snug">
              {T.subtitle}
            </p>
          </div>
          {/* "פעיל AI" pill — compact on mobile (single line, smaller padding)
           *  so it doesn't crowd the screen-centered title; full on desktop. */}
          <div
            className="tw-absolute tw-top-0 tw-right-0 tw-flex tw-items-center tw-gap-1 lg:tw-gap-2 tw-rounded-2xl tw-px-2 tw-py-1.5 lg:tw-px-4 lg:tw-py-3 tw-text-white"
            style={{
              background:
                'linear-gradient(135deg, #4338ca 0%, #1e3a8a 100%)',
            }}
          >
            <i className="fas fa-brain tw-text-sm lg:tw-text-xl" aria-hidden="true" />
            <div className="tw-flex tw-flex-col tw-text-[9px] lg:tw-text-xs tw-leading-tight">
              <span className="tw-font-extrabold">{T.aiActive}</span>
              <span className="tw-hidden lg:tw-flex tw-items-center tw-gap-1">
                <span className="tw-h-1.5 tw-w-1.5 tw-rounded-full tw-bg-emerald-400" />
                <span className="tw-opacity-90">{T.aiOn}</span>
              </span>
            </div>
          </div>
        </div>

        {/* SCROLL BODY — everything below the fixed header scrolls here, so
         *  no content can ever show through the pinned header. */}
        <div className="case-brain-body tw-flex tw-flex-col tw-gap-4">
        {/* Info cards — desktop: 5 in one row. Mobile: a 6-col grid where the
         *  first two cards span 3 (row 1) and the last three — סוג התביעה,
         *  מספר תיק, בית משפט — span 2 each, so they sit together in ONE row.
         *  Font is small and the value WRAPS (no mobile truncation) so all
         *  text stays inside the box yet fully readable. */}
        <div className="tw-grid tw-grid-cols-6 lg:tw-grid-cols-5 tw-gap-2 lg:tw-gap-3">
          {infoCards.map((card, i) => (
            <div
              key={i}
              className={
                'tw-flex tw-items-center tw-gap-1.5 lg:tw-gap-3 tw-rounded-2xl tw-border tw-border-slate-200 tw-bg-slate-50 tw-p-2 lg:tw-p-4 lg:tw-col-span-1 ' +
                (i < 2 ? 'tw-col-span-3' : 'tw-col-span-2')
              }
            >
              <i
                className={
                  'fas ' +
                  card.icon +
                  ' tw-text-slate-400 tw-text-xs lg:tw-text-2xl tw-flex-shrink-0'
                }
                aria-hidden="true"
              />
              <div className="tw-flex tw-flex-col tw-min-w-0">
                <div className="tw-text-[9px] lg:tw-text-xs tw-text-slate-500 tw-leading-tight">
                  {card.label}
                </div>
                <div
                  className={
                    'tw-text-[11px] lg:tw-text-base lg:tw-truncate tw-font-extrabold tw-leading-tight tw-break-words ' +
                    (card.valueClass || 'tw-text-slate-900')
                  }
                  data-postponed={card.postponed ? '1' : undefined}
                >
                  {card.value}
                </div>
              </div>
            </div>
          ))}
        </div>

        {/* One container holds the tab row + sidebar + main, so the tab row
         *  can be ORDERED after the sidebar on mobile (under "פעולות מהירות")
         *  while staying a full-width top row above the two columns on
         *  desktop (tw-col-span-2). */}
        <div
          className="tw-flex tw-flex-col tw-gap-5 lg:tw-grid"
          style={{ gridTemplateColumns: '1fr 300px' }}
        >
        {/* MOBILE-ONLY "הצעה לפעולה" — moved ABOVE the tab row on mobile. The
         *  same card also lives inside the 2×2 grid below, shown only on
         *  desktop (lg). */}
        <div className="tw-order-2 lg:tw-hidden">
          <AIActionCard
            color="emerald"
            icon="fa-bullseye"
            title={T.actionSuggestion}
            badge={courtTrackBadge || undefined}
            desc={suggestedDetail?.text || T.actionSuggestionDesc}
            deadlineChip={deadlineChip}
            footer={cardFooterNode}
            btn={T.viewSuggestion}
          />
        </div>
        {/* Tab row — mobile: order-3 (after sidebar + הצעה לפעולה). Desktop:
         *  order-1, full width. */}
        <div className="tw-flex tw-justify-around tw-border-b tw-border-slate-200 tw-order-3 lg:tw-order-1 lg:tw-col-span-2">
          {tabsData.map((tabItem) => {
            const isActive = tab === tabItem.key;
            return (
              <button
                key={tabItem.key}
                type="button"
                onClick={() => setTab(tabItem.key)}
                className={
                  'tw-flex tw-items-center tw-gap-2 tw-px-4 tw-py-3 tw-text-sm lg:tw-text-base tw-font-semibold tw-transition tw-border-b-2 ' +
                  (isActive
                    ? 'tw-border-blue-500 tw-text-blue-600'
                    : 'tw-border-transparent tw-text-slate-500 hover:tw-text-slate-700')
                }
              >
                <i className={'fas ' + tabItem.icon} aria-hidden="true" />
                <span>{tabItem.label}</span>
              </button>
            );
          })}
        </div>

          {/* SIDEBAR — visible on both mobile and desktop.
           *  `tw-order-2` on this aside + `tw-order-1` on the
           *  main column below means:
           *   - mobile (flex column): main renders first, sidebar
           *     stacks below it.
           *   - desktop (RTL grid with `1fr 300px`): grid items
           *     are placed by order index, so the 1fr main lands
           *     in col 1 (visual RIGHT in RTL) and the 300px
           *     sidebar lands in col 2 (visual LEFT). */}
          <aside className="tw-flex tw-flex-col tw-gap-3 tw-order-1 lg:tw-order-3">
            {/* Created tasks card */}
            <div className="tw-rounded-2xl tw-border tw-border-slate-200 tw-bg-white tw-p-3">
              <h3 className="tw-flex tw-items-center tw-justify-between tw-text-sm tw-font-extrabold tw-text-slate-700 tw-mb-3">
                <span>{T.createdTasksTitle}</span>
                <i
                  className="fas fa-clipboard-check tw-text-blue-500"
                  aria-hidden="true"
                />
              </h3>
              {firstUrgentTask ? (
                <div className="tw-rounded-xl tw-border tw-border-orange-200 tw-bg-orange-50/60 tw-p-3">
                  <div className="tw-flex tw-items-start tw-gap-2">
                    <i
                      className="fas fa-times-circle tw-text-red-500 tw-mt-0.5"
                      aria-hidden="true"
                    />
                    <span className="tw-text-sm tw-font-bold tw-text-orange-700">
                      <ArabicText
                        text={firstUrgentTask.title || '-'}
                        toArabic={forceArabicCourt}
                      />
                    </span>
                  </div>
                  {firstUrgentTask.dueDate && (
                    <div className="tw-mt-1 tw-text-xs tw-text-slate-500">
                      {T.until} {firstUrgentTask.dueDate}
                    </div>
                  )}
                  <div className="tw-mt-2 tw-flex tw-items-center tw-gap-2">
                    <span className="tw-inline-flex tw-items-center tw-gap-1 tw-rounded-full tw-bg-red-100 tw-px-2 tw-py-0.5 tw-text-[10px] tw-font-bold tw-text-red-700">
                      <i className="fas fa-exclamation" aria-hidden="true" />
                      {T.urgent}
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        modalStack.open(
                          <TaskModal editTaskId={firstUrgentTask.id} />,
                        )
                      }
                      className="tw-mr-auto tw-rounded-full tw-border tw-border-orange-300 tw-bg-white tw-px-3 tw-py-1 tw-text-[11px] tw-font-bold tw-text-orange-600 hover:tw-bg-orange-50"
                    >
                      {T.openTask}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="tw-text-center tw-text-xs tw-text-slate-400 tw-py-2">
                  {T.noTasks}
                </div>
              )}
              {tasksList.length > 0 && (
                <div className="tw-mt-3 tw-text-center">
                  <button
                    type="button"
                    onClick={() => setTab('tasks')}
                    className="tw-text-xs tw-font-bold tw-text-blue-600 hover:tw-underline"
                  >
                    {T.viewAllTasks}
                  </button>
                </div>
              )}
            </div>

            {/* Upcoming hearing card */}
            <div className="tw-rounded-2xl tw-border tw-border-slate-200 tw-bg-white tw-p-3">
              <h3 className="tw-flex tw-items-center tw-justify-between tw-text-sm tw-font-extrabold tw-text-slate-700 tw-mb-3">
                <span>{T.upcomingHearingTitle}</span>
                <i
                  className="fas fa-calendar-alt tw-text-blue-500"
                  aria-hidden="true"
                />
              </h3>
              <div
                className="tw-text-center tw-text-base tw-font-extrabold tw-text-slate-900"
                data-postponed={upcoming?.postponed ? '1' : undefined}
              >
                {hearingLabel}
              </div>
              <div className="tw-mt-1 tw-text-center tw-text-xs tw-text-slate-500">
                {courtLabel}
              </div>
              <div className="tw-mt-3 tw-text-center">
                <button
                  type="button"
                  className="tw-rounded-full tw-border tw-border-blue-300 tw-bg-white tw-px-4 tw-py-1.5 tw-text-xs tw-font-bold tw-text-blue-600 hover:tw-bg-blue-50"
                  onClick={() => {
                    // Open the linked hearing's detail screen ("פרטי יומן")
                    // for the registered upcoming hearing of this case.
                    if (upcoming) {
                      close();
                      modalStack.open(
                        <CalendarEventDetail source="event" id={upcoming.id} />,
                      );
                      return;
                    }
                    // No registered upcoming hearing — fall back to opening
                    // the calendar focused on the last recorded hearing.
                    const focusDate = c.lastHearing || new Date().toISOString();
                    dispatch({ type: 'SET_CALENDAR_FOCUS', date: focusDate });
                    dispatch({ type: 'SET_CALENDAR_VIEW', view: 'day' });
                    dispatch({ type: 'SET_TAB', tab: 'calendar' });
                    close();
                  }}
                >
                  {T.openCalendar}
                </button>
              </div>
            </div>

            {/* Quick actions card */}
            <div className="tw-rounded-2xl tw-border tw-border-slate-200 tw-bg-white tw-p-3">
              <h3 className="tw-flex tw-items-center tw-justify-between tw-text-sm tw-font-extrabold tw-text-slate-700 tw-mb-3">
                <span>{T.quickActionsTitle}</span>
                <i
                  className="fas fa-bolt tw-text-blue-500"
                  aria-hidden="true"
                />
              </h3>
              <div className="tw-flex tw-flex-col tw-gap-2">
                <button
                  type="button"
                  onClick={() =>
                    modalStack.open(
                      <NewEventModal
                        preselectedCaseId={caseId}
                        noteOnly
                        titleOverride={T.addNoteTitle}
                      />,
                    )
                  }
                  className="tw-flex tw-items-center tw-justify-between tw-gap-2 tw-rounded-xl tw-border tw-border-blue-200 tw-bg-blue-50 tw-px-3 tw-py-2 tw-text-sm tw-font-bold tw-text-blue-700 hover:tw-bg-blue-100"
                >
                  <span>{T.addNote}</span>
                  <i className="fas fa-comment-alt" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    modalStack.open(
                      <NewEventModal
                        preselectedCaseId={caseId}
                        callOnly
                        titleOverride={T.newCallTitle}
                      />,
                    )
                  }
                  className="tw-flex tw-items-center tw-justify-between tw-gap-2 tw-rounded-xl tw-border tw-border-blue-200 tw-bg-blue-50 tw-px-3 tw-py-2 tw-text-sm tw-font-bold tw-text-blue-700 hover:tw-bg-blue-100"
                >
                  <span>{T.newDraft}</span>
                  <i className="fas fa-pen" aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    modalStack.open(
                      <NewEventModal
                        preselectedCaseId={caseId}
                        taskOnly
                        titleOverride={T.newTaskTitle}
                      />,
                    )
                  }
                  className="tw-flex tw-items-center tw-justify-between tw-gap-2 tw-rounded-xl tw-border tw-border-blue-200 tw-bg-blue-50 tw-px-3 tw-py-2 tw-text-sm tw-font-bold tw-text-blue-700 hover:tw-bg-blue-100"
                >
                  <span>{T.newTask}</span>
                  <i className="fas fa-check-square" aria-hidden="true" />
                </button>
              </div>
            </div>
          </aside>

          {/* MAIN COLUMN — mobile: order-4 (after sidebar + הצעה לפעולה + tabs).
           *  Desktop: order-2 → col 1 (visual RIGHT in RTL grid). */}
          <div className="tw-flex tw-flex-col tw-gap-4 tw-order-4 lg:tw-order-2">
            {/* Tab content */}
            {tab === 'documents' && (
              <>
                {/* Primary document AI panel — expanded by default. */}
                {primaryDoc ? (
                  <div className="tw-rounded-2xl tw-border tw-border-slate-200 tw-bg-white tw-overflow-hidden">
                    {/* Header row, JSX order matches RTL visual order
                     *  (1st child = visual right): file name + icon,
                     *  submitted-by text, "נותח על ידי AI" badge,
                     *  expand chevron (visual left). */}
                    <div className="tw-flex tw-items-center tw-justify-between tw-gap-2 tw-flex-wrap tw-bg-slate-50 tw-px-4 tw-py-3 tw-text-xs lg:tw-text-sm">
                      <div className="tw-flex tw-items-center tw-gap-2 tw-font-semibold tw-text-slate-900">
                        <span>
                          <span className="tw-font-normal tw-text-slate-500">
                            {T.lastDocReceived}{' '}
                          </span>
                          {primaryDoc.title || primaryDoc.fileName || '-'}
                        </span>
                        <i
                          className={'fas ' + documentTypeIcon(primaryDoc.fileName)}
                          style={{ color: documentTypeColor(primaryDoc.fileName), fontSize: '1.15em' }}
                          aria-hidden="true"
                        />
                      </div>
                      <span className="tw-rounded-full tw-bg-emerald-100 tw-px-2.5 tw-py-1 tw-font-semibold tw-text-emerald-700">
                        {T.aiAnalyzed}
                      </span>
                      <i className="fas fa-chevron-up tw-text-slate-400" aria-hidden="true" />
                    </div>
                    {/* 2×2 action card grid — JSX order matches RTL
                     *  grid placement: purple top-right, blue top-left,
                     *  orange bottom-right, emerald bottom-left. */}
                    <div className="tw-grid tw-grid-cols-1 sm:tw-grid-cols-2 tw-gap-3 tw-p-3 lg:tw-p-4">
                      <AIActionCard
                        // Desktop: this box sits BELOW "משימה שנוצרה" in its
                        // column (order 3). Mobile keeps its DOM order.
                        className="lg:tw-order-3"
                        color="purple"
                        icon="fa-file-alt"
                        title={
                          T.docParse +
                          ': ' +
                          (primaryDoc.title || primaryDoc.fileName || '-')
                        }
                        scrollBody
                        desc={
                          decodeText ||
                          (summaryLoaded
                            ? forceArabicCourt || lang === 'ar'
                              ? 'لا يوجد ملخص لهذا المستند بعد.'
                              : lang === 'en' ? 'No summary is available for this document yet.' : 'אין סיכום זמין למסמך זה עדיין.'
                            : forceArabicCourt || lang === 'ar'
                              ? 'جارٍ تحميل الملخص…'
                              : lang === 'en' ? 'Loading summary…' : 'טוען סיכום…')
                        }
                      />
                      {/* "טיוטת תגובה" — only when a reply is actually needed
                       *  (the other side authored the document, or the court
                       *  ordered a reply). Otherwise the "הצעה לפעולה" card
                       *  covers the next step instead. */}
                      {draftNeeded && (
                      <AIActionCard
                        // Desktop: this box sits BELOW "הצעה לפעולה" in its
                        // column (order 4). Mobile keeps its DOM order.
                        className="lg:tw-order-4"
                        color="blue"
                        icon="fa-pen"
                        title={T.replyDraft}
                        scrollBody
                        // The actual draft prepared for the decoded document
                        // (D1 `drafts`); falls back while loading / when none.
                        desc={
                          replyDraft ||
                          (draftLoaded
                            ? forceArabicCourt || lang === 'ar'
                              ? 'لا توجد مسودة لهذا المستند بعد.'
                              : lang === 'en' ? 'No draft is available for this document yet.' : 'אין טיוטה זמינה למסמך זה עדיין.'
                            : forceArabicCourt || lang === 'ar'
                              ? 'جارٍ تحميل المسودة…'
                              : lang === 'en' ? 'Loading draft…' : 'טוען טיוטה…')
                        }
                        btn={T.openDraft}
                        // "פתח טיוטה" → open the draft text as a new Word
                        // document (downloads a .doc that Word opens).
                        onBtnClick={
                          replyDraft
                            ? () =>
                                openDraftInWord(
                                  replyDraft,
                                  primaryDoc?.title ||
                                    primaryDoc?.fileName ||
                                    T.replyDraft,
                                )
                            : undefined
                        }
                        // "עדכן טיוטה" → re-run Claude with the drafting skill +
                        // the current notes tab and refresh the box. PDF only
                        // (Claude can't read other formats).
                        btn2={
                          primaryDoc &&
                          /\.pdf$/i.test(primaryDoc.fileName || '')
                            ? regenBusy
                              ? T.updatingDraft
                              : T.updateDraft
                            : undefined
                        }
                        onBtn2Click={regenerateDraft}
                        btn2Disabled={regenBusy}
                      />
                      )}
                      {/* "טיוטת אדם" — the Adam bridge (lib/adam.ts): Adam, on
                       *  the lawyer's computer, consults Yosef + Saeed with the
                       *  identifying details removed and returns a merged draft. */}
                      <AdamPanel
                        className="sm:tw-col-span-2 lg:tw-order-5"
                        caseId={caseId}
                        documentId={primaryDoc.id}
                        lang={(docLang || (forceArabicCourt ? 'ar' : lang)) === 'ar' ? 'ar' : 'he'}
                        onShowDocument={(id) => {
                          const hit = caseDocumentsForCase(caseId, state.documentsArr).find(
                            (d) => String(d.id).toUpperCase() === String(id).toUpperCase(),
                          );
                          if (hit) setSelectedDocId(String(hit.id));
                        }}
                        onOpenWord={(text) =>
                          openDraftInWord(text, (primaryDoc.title || primaryDoc.fileName || 'draft') + ' - Adam')
                        }
                        onApplied={(text) => {
                          setDraftNeeded(true);
                          setReplyDraft(text);
                          setDraftLoaded(true);
                        }}
                        buildPackage={(request) => {
                          const caseObj = state.casesArr.find((x) => String(x.id) === String(caseId));
                          return {
                            caseId,
                            documentId: primaryDoc.id,
                            docTitle: primaryDoc.title || primaryDoc.fileName || '',
                            docFileName: primaryDoc.fileName || '',
                            docLink: primaryDoc.relativePath || '',
                            language: (docLang || (forceArabicCourt ? 'ar' : lang)) === 'ar' ? 'ar' : 'he',
                            court: caseObj ? (forceArabicCourt ? caseObj.courtAr || caseObj.court : caseObj.court || caseObj.courtAr) || '' : '',
                            caseTitle: caseObj ? caseName(caseObj, lang) : '',
                            caseNumber: caseObj?.caseNumber || '',
                            clientName: representedClientName || '',
                            officeName: state.officeName || '',
                            decode: decodeText || '',
                            currentDraft: replyDraft || '',
                            notes: caseNotesContext(
                              aggregateCaseNotes({
                                caseId,
                                clients: state.clients,
                                cases: state.casesArr,
                                documents: state.documentsArr,
                                timeline: state.timelineItems,
                                lang,
                              }),
                            ),
                            request,
                            requestedAt: new Date().toISOString(),
                          };
                        }}
                      />
                      {/* "משימה שנוצרה" — hidden on mobile, kept in the grid on
                       *  desktop (lg:contents lets the card be a direct grid
                       *  item). */}
                      <div className="tw-hidden lg:tw-contents">
                        {(() => {
                          // Show the case's own relevant (most urgent / open)
                          // task, falling back to the AI-imported decision task.
                          // When the case has NEITHER a real open task NOR an
                          // AI-pulled one, say so explicitly ("אין משימה לביצוע")
                          // and hide the "פתח משימה" button — there's nothing to
                          // open.
                          // Sharia / Christian / Druze courts → the box reads in
                          // Arabic ONLY. taskArText is the resolved task text
                          // translated to Arabic when needed (null = translating).
                          const taskText = forceArabicCourt
                            ? taskArText ?? ''
                            : firstUrgentTask?.title ||
                              decisionInfo?.taskDescription ||
                              '';
                          // While the Arabic translation is in flight, treat the
                          // box as "has a task" so it doesn't flash "no task".
                          const hasTask = forceArabicCourt
                            ? taskArText == null
                              ? !!taskBaseForArabic
                              : !!taskArText
                            : !!taskText;
                          return (
                            <AIActionCard
                              // Desktop: moved ABOVE "פענוח המסמך" in its column
                              // (order 1). Hidden on mobile (wrapper above).
                              className="lg:tw-order-1"
                              color="orange"
                              icon="fa-check-square"
                              title={T.taskCreated}
                              desc={
                                taskText ||
                                (forceArabicCourt
                                  ? taskArText == null && taskBaseForArabic
                                    ? 'جارٍ التحميل…'
                                    : 'لا توجد مهمة للتنفيذ'
                                  : T.noTaskToDo)
                              }
                              btn={hasTask ? T.openTask : undefined}
                              onBtnClick={
                                firstUrgentTask
                                  ? () =>
                                      modalStack.open(
                                        <TaskModal
                                          editTaskId={firstUrgentTask.id}
                                        />,
                                      )
                                  : hasTask
                                    ? onOpenDecisionTask
                                    : undefined
                              }
                            />
                          );
                        })()}
                      </div>
                      {/* "הצעה לפעולה" — on mobile it's rendered above the tab
                       *  row instead; here it shows only on desktop. */}
                      <div className="tw-hidden lg:tw-contents">
                        <AIActionCard
                          // Desktop: moved ABOVE "טיוטת תגובה" in its column
                          // (order 2). Hidden on mobile (wrapper above).
                          className="lg:tw-order-2"
                          color="emerald"
                          icon="fa-bullseye"
                          title={T.actionSuggestion}
                          badge={courtTrackBadge || undefined}
                          desc={suggestedDetail?.text || T.actionSuggestionDesc}
                          deadlineChip={deadlineChip}
                          footer={cardFooterNode}
                          btn={T.viewSuggestion}
                        />
                      </div>
                    </div>
                  </div>
                ) : (
                  <div className="tw-rounded-2xl tw-border tw-border-slate-200 tw-bg-slate-50 tw-p-6 tw-text-center tw-text-sm tw-text-slate-400">
                    {T.noDocs}
                  </div>
                )}

                {/* Additional documents table */}
                {docs.length > 0 && (
                  <div className="tw-rounded-2xl tw-border tw-border-slate-200 tw-overflow-hidden">
                    <div className="tw-flex tw-items-center tw-justify-between tw-gap-2 tw-flex-wrap tw-bg-slate-50 tw-px-4 tw-py-3">
                      <h3 className="tw-text-sm lg:tw-text-base tw-font-extrabold tw-text-slate-700">
                        {T.additionalDocs}
                      </h3>
                      <span className="tw-text-[11px] tw-text-slate-500">
                        {pick(
                          lang,
                          'לחץ על מסמך כדי להציג את הפענוח והטיוטה שלו',
                          'اضغط على مستند لعرض تحليله ومسودته',
                          'Click a document to show its analysis and draft',
                        )}
                      </span>
                    </div>
                    <div
                      className="tw-hidden lg:tw-grid tw-gap-3 tw-bg-slate-50 tw-px-4 tw-py-2 tw-text-xs tw-font-bold tw-text-slate-500"
                      style={{
                        gridTemplateColumns: '1fr 1.6fr auto auto auto',
                      }}
                    >
                      <div>{T.fileName}</div>
                      <div>{T.summary}</div>
                      <div>{T.status}</div>
                      <div>{T.action}</div>
                      <div />
                    </div>
                    {docs.map((doc) => {
                      const isActive =
                        !!primaryDoc &&
                        String(doc.id) === String(primaryDoc.id);
                      return (
                      <div
                        key={doc.id}
                        role="button"
                        tabIndex={0}
                        aria-pressed={isActive}
                        onClick={() => setSelectedDocId(doc.id)}
                        // Double-click shows the file itself, as in the case's
                        // documents list. Not from the row's own buttons.
                        onDoubleClick={(e) => {
                          if ((e.target as HTMLElement).closest('button')) return;
                          const file = state.documentsArr.find((d) => String(d.id) === String(doc.id));
                          // Picking for the annexes screen — see onOpenDoc above
                          if (brainAnnexPick.picking) {
                            if (file) void brainAnnexPick.pick(file);
                            return;
                          }
                          if (!file?.relativePath) {
                            window.alert(
                              pick(
                                lang,
                                'לא נשמר קובץ עבור מסמך זה.',
                                'لم يتم حفظ ملف لهذا المستند.',
                                'No file was saved for this document.',
                              ),
                            );
                            return;
                          }
                          modalStack.open(<DocumentPreviewModal doc={file} />);
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            setSelectedDocId(doc.id);
                          }
                        }}
                        title={
                          pick(
                            lang,
                            'הצג את הפענוח של מסמך זה',
                            'اعرض تحليل هذا المستند',
                            'Show the analysis of this document',
                          )
                        }
                        className={
                          'tw-grid tw-items-center tw-gap-3 tw-border-t tw-border-slate-100 tw-px-4 tw-py-3 tw-text-sm tw-cursor-pointer hover:tw-bg-slate-50' +
                          (isActive ? ' tw-bg-blue-50' : '')
                        }
                        style={{
                          gridTemplateColumns: '1fr 1.6fr auto auto auto',
                        }}
                      >
                        <div className="tw-flex tw-items-center tw-gap-2 tw-min-w-0">
                          <i
                            className={'fas ' + documentTypeIcon(doc.fileName) + ' tw-flex-shrink-0'}
                            style={{ color: documentTypeColor(doc.fileName), fontSize: '1.15em' }}
                            aria-hidden="true"
                          />
                          <span className="tw-truncate tw-font-medium tw-text-slate-900">
                            {doc.title || doc.fileName || '-'}
                          </span>
                          {isActive && (
                            <span className="tw-flex-shrink-0 tw-rounded-full tw-bg-blue-100 tw-px-2 tw-py-0.5 tw-text-[10px] tw-font-bold tw-text-blue-700 tw-whitespace-nowrap">
                              {pick(lang, 'מוצג כעת', 'معروض الآن', 'Showing now')}
                            </span>
                          )}
                        </div>
                        {(() => {
                          // Same language as the decode box and the draft: a
                          // case at a court that works in Arabic (Sharia /
                          // Druze / Christian) shows the Arabic summary.
                          const sum =
                            (lang === 'ar' || forceArabicCourt
                              ? doc.summaryAr || doc.summaryHe
                              : doc.summaryHe || doc.summaryAr) || '';
                          return (
                            <div
                              className="tw-text-xs tw-text-slate-600 tw-leading-snug"
                              title={sum || undefined}
                              style={{
                                display: '-webkit-box',
                                WebkitLineClamp: 2,
                                WebkitBoxOrient: 'vertical',
                                overflow: 'hidden',
                              }}
                            >
                              {sum ||
                                (pick(
                                  lang,
                                  'אין סיכום עדיין.',
                                  'لا يوجد ملخص بعد.',
                                  'No summary yet.',
                                ))}
                            </div>
                          );
                        })()}
                        <span className="tw-rounded-full tw-bg-emerald-100 tw-px-2 tw-py-1 tw-text-[11px] tw-font-semibold tw-text-emerald-700 tw-whitespace-nowrap">
                          {T.aiAnalyzed}
                        </span>
                        <button
                          type="button"
                          className="tw-rounded-full tw-border tw-border-blue-300 tw-bg-white tw-px-4 tw-py-1.5 tw-text-xs tw-font-bold tw-text-blue-600 hover:tw-bg-blue-50"
                          // Open THIS document's reply draft as a new Word doc.
                          // stopPropagation so opening the draft doesn't also
                          // select the row.
                          onClick={async (e) => {
                            e.stopPropagation();
                            const d = await fetchDocumentDraft(
                              { caseId, documentId: doc.id },
                              lang,
                            );
                            if (d) {
                              openDraftInWord(
                                d,
                                doc.title ||
                                  doc.fileName ||
                                  (pick(lang, 'טיוטה', 'مسودة', 'Draft')),
                              );
                            } else {
                              window.alert(
                                pick(
                                  lang,
                                  'אין טיוטה למסמך זה.',
                                  'لا توجد مسودة لهذا المستند.',
                                  'There is no draft for this document.',
                                ),
                              );
                            }
                          }}
                        >
                          {T.open}
                        </button>
                        <i
                          className="fas fa-chevron-down tw-text-slate-400"
                          aria-hidden="true"
                        />
                      </div>
                      );
                    })}
                  </div>
                )}
              </>
            )}

            {tab === 'tasks' && (
              <div className="tw-rounded-2xl tw-border tw-border-slate-200 tw-bg-slate-50 tw-p-4">
                {tasksList.length === 0 ? (
                  <div className="tw-text-center tw-text-sm tw-text-slate-400">
                    {T.noTasks}
                  </div>
                ) : (
                  <ul className="tw-flex tw-flex-col tw-gap-2">
                    {tasksList.map((tk) => {
                      // Show every task for the case — done AND not done.
                      // Status-aware icon so the two are distinguishable:
                      //   done  → filled green check + strikethrough title
                      //   open  → empty gray circle
                      const done = tk.status === 'done';
                      return (
                        <li
                          key={tk.id}
                          className="tw-flex tw-items-center tw-gap-2 tw-text-sm tw-text-slate-700"
                        >
                          <i
                            className={
                              done
                                ? 'fas fa-check-circle tw-text-emerald-500'
                                : 'far fa-circle tw-text-slate-400'
                            }
                            aria-hidden="true"
                          />
                          <span
                            className={
                              done ? 'tw-line-through tw-text-slate-400' : ''
                            }
                          >
                            <ArabicText
                              text={tk.title || '-'}
                              toArabic={forceArabicCourt}
                            />
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}

            {tab === 'notes' && (
              <div className="tw-rounded-2xl tw-border tw-border-slate-200 tw-bg-slate-50 tw-p-4">
                {notesList.length === 0 ? (
                  <div className="tw-text-center tw-text-sm tw-text-slate-400">
                    {T.noNotes}
                  </div>
                ) : (
                  <ul className="tw-flex tw-flex-col tw-gap-3">
                    {notesList.map((n) => {
                      const icon =
                        n.source === 'client'
                          ? 'fa-user tw-text-emerald-500'
                          : n.source === 'document'
                            ? 'fa-file-lines tw-text-purple-500'
                            : n.source === 'summary'
                              ? 'fa-align-left tw-text-teal-500'
                              : 'fa-comment-alt tw-text-blue-500';
                      return (
                        <li
                          key={n.id}
                          className="tw-flex tw-flex-col tw-gap-1 tw-rounded-xl tw-border tw-border-slate-200 tw-bg-white tw-p-3 tw-text-slate-700"
                        >
                          <div className="tw-flex tw-items-center tw-gap-2">
                            <i className={'fas ' + icon} aria-hidden="true" />
                            <span className="tw-text-sm tw-font-semibold">
                              {n.label || '-'}
                            </span>
                          </div>
                          {n.body ? (
                            <p className="tw-m-0 tw-text-sm tw-text-slate-600">
                              {n.body}
                            </p>
                          ) : null}
                          {n.date ? (
                            <span className="tw-text-xs tw-text-slate-400">
                              {n.date}
                            </span>
                          ) : null}
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}
          </div>
        </div>
        </div>
      </div>
    </Modal>
  );
}

/** Colored mini-card used inside the AI analysis section. Each
 *  card has a tinted background, an icon, a bold title, a one-line
 *  description, and an optional bottom action button. */
function AIActionCard({
  color,
  icon,
  title,
  desc,
  btn,
  onBtnClick,
  btn2,
  onBtn2Click,
  btn2Disabled = false,
  className,
  badge,
  scrollBody = false,
  deadlineChip,
  footer,
}: {
  color: 'blue' | 'purple' | 'emerald' | 'orange';
  icon: string;
  title: string;
  desc: string;
  btn?: string;
  onBtnClick?: () => void;
  /** Optional SECOND action button, shown below `btn` (e.g. "עדכן טיוטה" next to
   *  "פתח טיוטה"). */
  btn2?: string;
  onBtn2Click?: () => void;
  /** Disable the second button (e.g. while it's busy regenerating). */
  btn2Disabled?: boolean;
  /** Extra classes for the card's root (e.g. responsive grid `order`). */
  className?: string;
  /** Small pill shown next to the title (e.g. the court track "שרעי"). */
  badge?: string;
  /** Cap the body height and scroll long content instead of growing the card
   *  (used for the "פענוח המסמך" + "טיוטת תגובה" boxes so they never overflow
   *  their column). Text structure (line breaks) is preserved. */
  scrollBody?: boolean;
  /** Prominent colored countdown pill (procedural-deadline "days remaining"),
   *  shown under the title. Tone reflects urgency (red/orange/emerald). */
  deadlineChip?: { label: string; tone: DeadlineTone };
  /** Optional node rendered at the card's foot (e.g. the anchor-date editor). */
  footer?: ReactNode;
}) {
  const deadlineToneCls: Record<DeadlineTone, string> = {
    red: 'tw-bg-red-100 tw-text-red-700 tw-border-red-200',
    orange: 'tw-bg-amber-100 tw-text-amber-800 tw-border-amber-200',
    emerald: 'tw-bg-emerald-100 tw-text-emerald-800 tw-border-emerald-200',
  };
  const c = {
    blue: {
      bg: 'tw-bg-blue-50',
      iconC: 'tw-text-blue-600',
      titleC: 'tw-text-blue-700',
      btnC: 'tw-border-blue-300 tw-text-blue-600',
    },
    purple: {
      bg: 'tw-bg-purple-50',
      iconC: 'tw-text-purple-600',
      titleC: 'tw-text-purple-700',
      btnC: 'tw-border-purple-300 tw-text-purple-600',
    },
    emerald: {
      bg: 'tw-bg-emerald-50',
      iconC: 'tw-text-emerald-600',
      titleC: 'tw-text-emerald-700',
      btnC: 'tw-border-emerald-300 tw-text-emerald-600',
    },
    orange: {
      bg: 'tw-bg-orange-50',
      iconC: 'tw-text-orange-600',
      titleC: 'tw-text-orange-700',
      btnC: 'tw-border-orange-300 tw-text-orange-600',
    },
  }[color];

  // Direction follows the CONTENT: an English (or any Latin/Cyrillic) summary
  // or draft renders left-to-right; Hebrew/Arabic renders right-to-left. The
  // card title stays in the app language, only the body flips.
  const descDir: 'rtl' | 'ltr' = isRtlText(desc) ? 'rtl' : 'ltr';

  return (
    <div className={'tw-flex tw-flex-col tw-gap-2 tw-rounded-2xl tw-p-3 ' + c.bg + (className ? ' ' + className : '')}>
      <div className="tw-flex tw-items-center tw-justify-between tw-gap-2">
        <div className="tw-flex tw-items-center tw-gap-1.5 tw-min-w-0">
          <h4 className={'tw-text-sm tw-font-extrabold ' + c.titleC}>{title}</h4>
          {badge && (
            <span
              className={
                'tw-flex-shrink-0 tw-rounded-full tw-border tw-bg-white tw-px-2 tw-py-0.5 tw-text-[10px] tw-font-bold tw-whitespace-nowrap ' +
                c.btnC
              }
            >
              {badge}
            </span>
          )}
        </div>
        <i className={'fas ' + icon + ' ' + c.iconC} aria-hidden="true" />
      </div>
      {deadlineChip && (
        <div
          dir={isRtlText(deadlineChip.label) ? 'rtl' : 'ltr'}
          className={
            'tw-flex tw-items-center tw-gap-1.5 tw-rounded-lg tw-border tw-px-2 tw-py-1 tw-text-[11px] tw-font-extrabold ' +
            deadlineToneCls[deadlineChip.tone]
          }
        >
          <i className="fas fa-hourglass-half" aria-hidden="true" />
          <span>{deadlineChip.label}</span>
        </div>
      )}
      <p
        dir={descDir}
        className={
          'tw-whitespace-pre-line tw-text-[11px] tw-text-slate-600 tw-leading-snug ' +
          (descDir === 'ltr' ? 'tw-text-left' : 'tw-text-right') +
          (scrollBody
            ? ' tw-max-h-[260px] tw-overflow-y-auto tw-pl-1 tw-pr-1'
            : '')
        }
      >
        {desc}
      </p>
      {btn && (
        <button
          type="button"
          onClick={onBtnClick}
          className={
            'tw-mt-auto tw-rounded-full tw-border tw-bg-white tw-px-3 tw-py-1 tw-text-[11px] tw-font-bold ' +
            c.btnC
          }
        >
          {btn}
        </button>
      )}
      {btn2 && (
        <button
          type="button"
          onClick={onBtn2Click}
          disabled={btn2Disabled}
          className={
            (btn ? '' : 'tw-mt-auto ') +
            'tw-rounded-full tw-border tw-bg-white tw-px-3 tw-py-1 tw-text-[11px] tw-font-bold ' +
            c.btnC +
            (btn2Disabled ? ' tw-opacity-60 tw-cursor-not-allowed' : '')
          }
        >
          {btn2}
        </button>
      )}
      {footer && <div className="tw-mt-1">{footer}</div>}
    </div>
  );
}

