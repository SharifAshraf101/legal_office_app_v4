'use client';

import { officeMarkup } from '@/lib/contentClass';
import { useMemo, useState, type FormEvent } from 'react';
import { useAppState } from '@/hooks/useAppState';
import { useModalStack } from '@/hooks/useModalStack';
import { useT } from '@/hooks/useT';
import { pick } from '@/lib/translations';
import { useWorkAreaFill } from '@/hooks/useWorkAreaFill';
import { caseName } from '@/lib/cases';
import { findConflictingEvent } from '@/lib/calendar';
import { useConflictConfirm } from '@/hooks/useConflictConfirm';
import { clientDisplayName } from '@/lib/clients';
import { composeDateTime, localDateParts, limitedHourOptions, minuteOptions, officeDateTimeToIso } from '@/lib/dates';
import { pad } from '@/lib/utils';
import type { CalendarEvent } from '@/types';

/**
 * Port of showNewCalendarAppointmentModal (source line 4419).
 *
 * Calendar tab quick-action. Constrained to "court-day hours" 07-20.
 * Inline client search dropdown; once a client is chosen the case dropdown
 * populates with only that client's cases.
 */

const NATURE_AR_MAP: Record<string, string> = {
  'דיון מקדמי': 'جلسة تمهيدية',
  'דיון הוכחות': 'جلسة إثباتات',
  'סיכומים בעל פה': 'تلخيصات شفوية',
  'פגישה עם הלקוח': 'اجتماع مع الموكل',
  'תזכורת': 'تذكير',
};

function nextEventId(events: CalendarEvent[]): string {
  let max = 0;
  for (const e of events) {
    const n = parseInt(String(e.id || '').replace(/\D/g, ''), 10);
    if (!isNaN(n) && n > max) max = n;
  }
  return 'EV-' + (max + 1);
}

export function NewCalendarAppointmentModal() {
  const { state, dispatch } = useAppState();
  const { t, lang } = useT();
  const modalStack = useModalStack();
  // On a desktop the window fills the work area, like the clients screen.
  const { overlayRef, boxRef } = useWorkAreaFill(true);
  const confirmConflict = useConflictConfirm();

  const nowParts = localDateParts();
  const currentHour = Number(nowParts.hour);
  const selectedHourInitial =
    currentHour >= 7 && currentHour <= 20 ? nowParts.hour : '07';

  const [dateStr, setDateStr] = useState(nowParts.date);
  const [hour, setHour] = useState(selectedHourInitial);
  const [minute, setMinute] = useState(nowParts.minute);
  const [nature, setNature] = useState('דיון מקדמי');
  const [clientQuery, setClientQuery] = useState('');
  const [showResults, setShowResults] = useState(false);
  const [selectedClientId, setSelectedClientId] = useState('');
  const [selectedCaseId, setSelectedCaseId] = useState('');

  const close = () => modalStack.close(modalStack.topId() ?? 0);

  const clientResults = useMemo(() => {
    const q = clientQuery.trim().toLowerCase();
    const list = q
      ? state.clients.filter((c) =>
          [c.name, c.nameAr, c.idNumber, c.phone]
            .filter(Boolean)
            .join(' · ')
            .toLowerCase()
            .includes(q),
        )
      : state.clients;
    return list.slice(0, 12);
  }, [state.clients, clientQuery]);

  const clientCases = useMemo(
    () => state.casesArr.filter((c) => c.clientId === selectedClientId),
    [state.casesArr, selectedClientId],
  );

  const onChooseClient = (id: string) => {
    const c = state.clients.find((x) => x.id === id);
    if (!c) return;
    setSelectedClientId(c.id);
    setClientQuery(clientDisplayName(c, lang));
    setShowResults(false);
    // Default-select first case of this client, mirroring source.
    const first = state.casesArr.find((cs) => cs.clientId === c.id);
    setSelectedCaseId(first?.id ?? '');
  };

  // A reminder or a client-meeting may be for a NEW potential client — so the
  // client needn't be chosen from the list and no case is required. Hearings
  // stay strict (an existing client + a linked case).
  const allowFreeClient = nature === 'תזכורת' || nature === 'פגישה עם הלקוח';

  const onSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const typedName = clientQuery.trim();
    const selectedClient = state.clients.find((c) => c.id === selectedClientId);
    // Who the appointment is for: the chosen client's name PER LANGUAGE, or the
    // free-typed name (a potential client not yet in the system — identical in
    // both languages). Stored on the event so Hebrew and Arabic both show it.
    const contactHe = selectedClient ? clientDisplayName(selectedClient, 'he') : typedName;
    const contactAr = selectedClient ? clientDisplayName(selectedClient, 'ar') : typedName;
    if (!allowFreeClient) {
      if (!selectedClientId) {
        window.alert(
          pick(lang, 'יש לבחור לקוח מהרשימה', 'يجب اختيار موكل من القائمة', 'Choose a client from the list'),
        );
        return;
      }
      if (!selectedCaseId) {
        window.alert(
          pick(
            lang,
            'יש לבחור את סוג התביעה הקשורה ללקוח',
            'يجب اختيار نوع الدعوى المرتبطة',
            'Choose the type of claim related to the client',
          ),
        );
        return;
      }
    } else if (!selectedClientId && !typedName) {
      // Reminder / meeting still needs SOMEONE — but a free-typed name is fine.
      window.alert(pick(lang, 'יש להזין שם לקוח', 'أدخل اسم الموكل', 'Enter a client name'));
      return;
    }
    const dtStr = composeDateTime(dateStr, hour, minute);
    if (!dtStr) {
      window.alert(
        pick(lang, 'יש להזין תאריך ושעת דיון', 'أدخل تاريخ ووقت الجلسة', 'Enter a hearing date and time'),
      );
      return;
    }
    // Interpret the picked wall-clock as OFFICE time (Asia/Jerusalem), so the
    // stored instant is correct even when this device isn't on Israel time.
    const newIso = officeDateTimeToIso(dateStr, hour, minute);
    const composed = new Date(newIso);
    const conflict = findConflictingEvent(
      newIso,
      state.eventsList,
      30,
      undefined,
      selectedClientId,
      state.casesArr,
    );
    if (conflict) {
      const proceed = await confirmConflict(conflict);
      if (!proceed) return;
    }
    const natureAr = NATURE_AR_MAP[nature] || nature;
    const type =
      nature === 'תזכורת'
        ? 'reminder'
        : nature === 'פגישה עם הלקוח'
          ? 'meeting'
          : 'hearingMeeting';
    // With no linked case the calendar can't derive a client line from a case,
    // so carry the person's name on the event's description — calendarCaseParts
    // renders it as the client line (see its fallbackClient parameter).
    const noCase = !selectedCaseId;
    const ev: CalendarEvent = {
      id: nextEventId(state.eventsList),
      caseId: selectedCaseId,
      clientId: selectedClientId,
      client_source_id: selectedClientId,
      case_source_id: selectedCaseId,
      title: nature,
      titleAr: natureAr,
      dateTime: newIso,
      description: noCase ? contactHe || nature : nature,
      descriptionAr: noCase ? contactAr || natureAr : natureAr,
      type,
    };
    dispatch({ type: 'SET_EVENTS', events: [...state.eventsList, ev] });
    dispatch({ type: 'SET_TAB', tab: 'calendar' });
    dispatch({ type: 'SET_CALENDAR_VIEW', view: 'list' });
    dispatch({ type: 'SET_CALENDAR_FOCUS', date: composed });
    close();
  };

  const dateLabel = pick(lang, 'תאריך ושעת דיון', 'تاريخ ووقت الجلسة', 'Hearing date and time');
  const hourLabel = pick(lang, 'שעה', 'الساعة', 'Hour');
  const minuteLabel = pick(lang, 'דקות', 'الدقائق', 'Minutes');
  const natureLabel =
    pick(lang, 'מהות המועד החדש', 'ماهية الموعد الجديد', 'Type of the new appointment');
  const clientSearchLabel =
    pick(lang, 'חיפוש שם הלקוח', 'بحث عن الموكل', 'Search for the client');
  const caseTypeLabel =
    pick(
      lang,
      'סוג התביעה הקשורה לאותו לקוח',
      'نوع الدعوى المرتبطة بالموكل',
      'Type of claim related to this client',
    );
  const formTitle = pick(lang, 'הוספת מועד חדש', 'إضافة موعد جديد', 'Add a new appointment');
  const clientPlaceholder =
    pick(
      lang,
      'הקלד שם לקוח, תעודת זהות או טלפון',
      'اكتب اسم الموكل، رقم الهوية أو الهاتف',
      'Type a client name, ID number or phone',
    );

  // Hour options dangerously SetInnerHTML-style → we expand for React clarity.
  const hourOptionsHtml = limitedHourOptions(selectedHourInitial, 7, 20);
  const minuteOptionsHtml = minuteOptions(nowParts.minute);

  return (
    <div
      ref={overlayRef}
      className="new-appointment-popup-overlay"
      // No backdrop-click close: this form closes ONLY via the X / cancel /
      // save buttons, so an accidental outside click never discards input.
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 700,
        display: 'grid',
        placeItems: 'center',
        padding: 18,
        pointerEvents: 'auto',
        background: 'transparent',
        backdropFilter: 'none',
      }}
    >
      <div
        ref={boxRef}
        className={'new-appointment-popup-box modal-box' + (officeMarkup(state.homeStyle) ? ' ne-classic nc-classic na-classic' : '')}
        style={{
          position: 'relative',
          width: officeMarkup(state.homeStyle) ? 'min(780px, 94vw)' : 'min(520px, 92vw)',
          maxHeight: 'min(88vh, 820px)',
          overflowY: 'auto',
          background: officeMarkup(state.homeStyle) ? undefined : '#FDFBF5',
          borderRadius: 22,
          padding: officeMarkup(state.homeStyle) ? undefined : 22,
          boxShadow:
            '0 28px 70px rgba(15,23,42,.55), 0 0 0 1px rgba(15,23,42,.08)',
        }}
      >
        <button
          type="button"
          aria-label={pick(lang, 'סגור', 'إغلاق', 'Close')}
          onClick={close}
          className="modal-close-x"
          style={{
            position: 'absolute',
            top: 14,
            left: '0.25cm',
            width: 38,
            height: 38,
            display: 'inline-grid',
            placeItems: 'center',
            border: '1px solid #e2ebf6',
            borderRadius: 0,
            background: '#FFFBF2',
            color: '#0f172a',
            cursor: 'pointer',
            fontWeight: 900,
            fontSize: 18,
            zIndex: 70,
          }}
        >
          ×
        </button>
        {officeMarkup(state.homeStyle) ? (
          // "Classic Design": the office's banner (the new-event window's look).
          <div className="ne-banner">
            <img src="/classic/event-art.jpg" alt="" className="ne-banner-art" aria-hidden />
            <i className="far fa-calendar-plus ne-banner-fa" aria-hidden />
            <div className="ne-banner-text">
              <h2 className="ne-h">{formTitle}</h2>
              <span className="ne-sub">{pick(lang, 'הוספת פגישה חדשה ליומן', 'إضافة موعد جديد إلى جدول المواعيد', 'Add a new meeting to the calendar')}</span>
            </div>
          </div>
        ) : (
          <h2 style={{ margin: 0, textAlign: 'center', padding: '0 48px' }}>
            {formTitle}
          </h2>
        )}
      <form id="newCalendarAppointmentForm" className="form-grid" onSubmit={onSubmit}>
        <div className="form-field">
          <label>{dateLabel}</label>
          <div className="time-row">
            <div>
              <label>{t('date')}</label>
              <input
                id="appointmentDateInput"
                type="date"
                // en-IL locale makes the browser's built-in calendar start the
                // week on Sunday (Israeli convention) while keeping the
                // DD/MM/YYYY display format. Week-start can't be set via CSS/JS.
                lang="en-IL"
                value={dateStr}
                onChange={(e) => setDateStr(e.target.value)}
                required
              />
            </div>
            <div>
              <label>{hourLabel}</label>
              <select
                id="appointmentHourInput"
                value={hour}
                onChange={(e) => setHour(e.target.value)}
                dangerouslySetInnerHTML={{ __html: hourOptionsHtml }}
              />
            </div>
            <div>
              <label>{minuteLabel}</label>
              <select
                id="appointmentMinuteInput"
                value={minute}
                onChange={(e) => setMinute(e.target.value)}
                dangerouslySetInnerHTML={{ __html: minuteOptionsHtml }}
              />
            </div>
          </div>
        </div>

        <div className="form-field">
          <label>{natureLabel}</label>
          <select
            id="appointmentNatureInput"
            required
            value={nature}
            onChange={(e) => setNature(e.target.value)}
          >
            <option value="דיון מקדמי">דיון מקדמי</option>
            <option value="דיון הוכחות">דיון הוכחות</option>
            <option value="סיכומים בעל פה">סיכומים בעל פה</option>
            <option value="פגישה עם הלקוח">פגישה עם הלקוח</option>
            <option value="תזכורת">{pick(lang, 'תזכורת', 'تذكير', 'Reminder')}</option>
          </select>
        </div>

        <div className="form-field search-box">
          <label>{clientSearchLabel}</label>
          <input
            id="appointmentClientSearchInput"
            autoComplete="off"
            placeholder={clientPlaceholder}
            required
            value={clientQuery}
            onChange={(e) => {
              setClientQuery(e.target.value);
              setSelectedClientId('');
              setSelectedCaseId('');
              setShowResults(true);
            }}
            onFocus={() => setShowResults(true)}
            onBlur={() => setTimeout(() => setShowResults(false), 180)}
          />
          <div
            id="appointmentClientResults"
            className={'case-results' + (showResults ? '' : ' is-hidden')}
          >
            {clientResults.length === 0 ? (
              <div className="case-result">
                <strong>{pick(lang, 'לא נמצאו תוצאות', 'لا توجد نتائج', 'No results found')}</strong>
              </div>
            ) : (
              clientResults.map((c) => (
                <div
                  key={c.id}
                  className="case-result"
                  data-client-id={c.id}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    onChooseClient(c.id);
                  }}
                  onTouchStart={(e) => {
                    e.preventDefault();
                    onChooseClient(c.id);
                  }}
                >
                  <strong>{clientDisplayName(c, lang)}</strong>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="form-field">
          <label>{caseTypeLabel}</label>
          <select
            id="appointmentCaseInput"
            required={!allowFreeClient}
            value={selectedCaseId}
            onChange={(e) => setSelectedCaseId(e.target.value)}
          >
            {!selectedClientId ? (
              <option value="">
                {pick(lang, 'בחר לקוח תחילה', 'اختر موكلاً أولاً', 'Choose a client first')}
              </option>
            ) : clientCases.length === 0 ? (
              <option value="">
                {pick(lang, 'אין תיקים ללקוח זה', 'لا توجد قضايا لهذا الموكل', 'This client has no cases')}
              </option>
            ) : (
              clientCases.map((c) => (
                <option key={c.id} value={c.id}>
                  {caseName(c, lang)} · {c.caseNumber || ''}
                </option>
              ))
            )}
          </select>
        </div>

        <div className="form-actions">
          <button type="submit" className="btn btn-calendar-yellow">
            <i className="fas fa-check" />
            {t('save')}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            id="cancelAppointmentBtn"
            onClick={close}
          >
            {t('cancel')}
          </button>
        </div>
      </form>
      </div>
    </div>
  );
}
