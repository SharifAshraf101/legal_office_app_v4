'use client';

import { useAppState } from '@/hooks/useAppState';
import { useModalStack } from '@/hooks/useModalStack';
import { useT } from '@/hooks/useT';
import { pick } from '@/lib/translations';
import {
  calendarCaseParts,
  calendarContactName,
  calendarLocale,
  calendarSecondaryLine,
  eventTypeLabel,
  isHearingImportNote,
} from '@/lib/calendar';
import { formatDMYTime, localizedWeekday } from '@/lib/dates';
import { Modal } from './Modal';
import { CaseDetail } from './CaseDetail';
import { CalendarEventEdit } from './CalendarEventEdit';
import type { CalendarEvent, TimelineItem } from '@/types';

/**
 * Port of showCalendarDetail (source line 4361).
 *
 * Triggered by clicking an event row in the calendar or upcoming-agenda
 * views. Shows the canonical detail-grid plus two toolbar buttons:
 *   - "case details" → opens the linked CaseDetail
 *   - "edit" → opens CalendarEventEdit for this event/task
 */
export interface CalendarEventDetailProps {
  source: 'event' | 'task';
  id: string;
}

export function CalendarEventDetail({ source, id }: CalendarEventDetailProps) {
  const { state, dispatch } = useAppState();
  const { t, lang } = useT();
  const modalStack = useModalStack();

  const item: CalendarEvent | TimelineItem | undefined =
    source === 'task'
      ? state.timelineItems.find((x) => String(x.id) === String(id))
      : state.eventsList.find((x) => String(x.id) === String(id));
  if (!item) return null;

  const close = () => modalStack.close(modalStack.topId() ?? 0);
  const openCase = () => {
    close();
    if (item.caseId) modalStack.open(<CaseDetail caseId={item.caseId} />);
  };
  const openEdit = () => {
    close();
    modalStack.open(<CalendarEventEdit source={source} id={id} />);
  };

  // The second line: for an AI-imported hearing (or one that still carries the
  // decision's content) this is a clean "imported from a judicial decision by
  // the AI" note — never the decision content itself.
  const secondary =
    calendarSecondaryLine(item, lang) || eventTypeLabel(String(item.type ?? ''), lang, t);
  // When that line is an import note, show a generic nature (e.g. "מועד דיון")
  // as מהות המועד and the note in its own row — never the decision content.
  const isImport = isHearingImportNote(secondary);
  const natureText = isImport
    ? eventTypeLabel(String(item.type ?? ''), lang, t)
    : secondary;
  const importNote = isImport ? secondary : '';
  const parts = calendarCaseParts(
    item.caseId,
    state.casesArr,
    state.clients,
    lang,
    calendarContactName(item, lang),
  );
  const rawDate =
    source === 'task'
      ? (item as TimelineItem & { dueDateTime?: string; dueDate?: string }).dueDateTime ||
        (item as TimelineItem & { dueDate?: string }).dueDate ||
        (item as TimelineItem).date
      : (item as CalendarEvent).dateTime ||
        (item as CalendarEvent & { date?: string }).date;
  const d = rawDate ? new Date(rawDate) : new Date();
  const dateText =
    localizedWeekday(d, calendarLocale(lang), 'long') + ', ' + formatDMYTime(d);

  const title = pick(lang, 'פרטי יומן', 'تفاصيل الموعد', 'Calendar details');
  const natureLabel = pick(lang, 'מהות המועד', 'ماهية الموعد', 'Type of appointment');
  const noteLabel = pick(lang, 'הערה', 'ملاحظة', 'Note');
  const postponedLabel = pick(lang, 'דחיית הדיון', 'تأجيل الجلسة', 'Hearing postponed');
  const postponed = source === 'event' && !!(item as CalendarEvent).postponed;
  // Marking the hearing as postponed strikes its entry through in the calendar.
  const togglePostponed = () =>
    dispatch({
      type: 'SET_EVENTS',
      events: state.eventsList.map((e) =>
        String(e.id) === String(id) ? { ...e, postponed: !postponed } : e,
      ),
    });

  return (
    <Modal onClose={close} className="calendar-detail-v1" hideBackBtn={true}>
      <button
        type="button"
        className="calendar-detail-back-btn"
        aria-label={pick(lang, 'חזרה', 'رجوع', 'Back')}
        title={pick(lang, 'חזרה', 'رجوع', 'Back')}
        onClick={close}
      >
        <i className="fas fa-arrow-left" />
        <span>{pick(lang, 'חזרה', 'رجوع', 'Back')}</span>
      </button>
      <h2 className="calendar-detail-title-centered">{title}</h2>
      <div className="calendar-detail-toolbar">
        <button type="button" className="case-edit-btn" onClick={openCase}>
          <i className="fas fa-folder-open" />
          <span>{t('caseDetails')}</span>
        </button>
        <button type="button" className="case-edit-btn" onClick={openEdit}>
          <i className="fas fa-pen" />
          <span>{t('edit')}</span>
        </button>
      </div>
      <div className="detail-grid">
        <DetailRow label={natureLabel} value={natureText} />
        <DetailRow label={t('clientName')} value={parts.client} />
        <DetailRow label={t('caseType')} value={parts.caseType} />
        <DetailRow label={t('court')} value={parts.court} />
        <DetailRow label={t('caseNumber')} value={parts.caseNumber} />
        <DetailRow label={t('date')} value={dateText} postponed={postponed} />
        {source === 'event' && (
          <label className="detail-row calendar-postponed-row">
            <input type="checkbox" checked={postponed} onChange={togglePostponed} />
            <strong>{postponedLabel}</strong>
          </label>
        )}
        {importNote && <DetailRow label={noteLabel} value={importNote} />}
      </div>
    </Modal>
  );
}

function DetailRow({ label, value, postponed }: { label: string; value: string; postponed?: boolean }) {
  return (
    <div className="detail-row">
      <span>{label}</span>
      <strong data-postponed={postponed ? '1' : undefined}>{value}</strong>
    </div>
  );
}
