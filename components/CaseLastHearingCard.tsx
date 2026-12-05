'use client';

import { useRef, useState } from 'react';
import { useAppState } from '@/hooks/useAppState';
import { useModalStack } from '@/hooks/useModalStack';
import { CalendarEventDetail } from './CalendarEventDetail';
import { useT } from '@/hooks/useT';
import { pick } from '@/lib/translations';
import { caseHearingCandidates, formatCaseDateTime, getCaseHearingForStatus } from '@/lib/cases';

/**
 * Port of lastHearingCardHtml (source line 4191). Shows either:
 *   - "next hearing" date (if case is active and a future hearing exists)
 *   - "last hearing" date (if no future hearing, or case is inactive)
 *   - "no hearing recorded" placeholder
 *
 * Same CSS classes (`case-last-hearing-card`, `lh-left`, `lh-icon`, `lh-label`,
 * `lh-title`, `lh-date`) so the v140/v220 stylesheets apply identically.
 */
export function CaseLastHearingCard({ caseId }: { caseId: string }) {
  const { state, dispatch } = useAppState();
  const { lang } = useT();
  const modalStack = useModalStack();
  const lastTap = useRef(0);
  const [listOpen, setListOpen] = useState(false);

  const c = state.casesArr.find((x) => x.id === caseId);
  const active = !!c && c.status === 'active';
  const eventTypeLabel = (type: string) =>
    lang === 'ar'
      ? type === 'hearingMeeting'
        ? 'جلسة/اجتماع'
        : type
      : type === 'hearingMeeting'
        ? lang === 'en'
          ? 'Hearing'
          : 'דיון'
        : type;

  const h = getCaseHearingForStatus(caseId, state.casesArr, state.eventsList, lang, eventTypeLabel);

  // The label must describe the date actually shown. getCaseHearingForStatus
  // falls back to the most recent PAST hearing when an active case has nothing
  // scheduled ahead — labelling that "מועד הדיון הבא" told the office a session
  // that already happened was still coming (exactly how a missing new hearing
  // stayed invisible). So the wording follows the date, not just the status.
  // With no hearing on file at all there is nothing to describe, so the empty
  // card keeps the status wording ("the next hearing: none recorded").
  const upcoming = h ? h.date.getTime() >= Date.now() : active;
  const label =
    lang === 'ar'
      ? upcoming
        ? 'الموعد القادم المرتبط بالقضية'
        : 'آخر موعد مرتبط بالقضية'
      : lang === 'en'
        ? upcoming
          ? 'Next hearing date for this case'
          : 'Last hearing date for this case'
        : upcoming
          ? 'מועד הדיון הבא הקשור לתיק'
          : 'מועד הדיון האחרון הקשור לתיק';

  // Double click / double tap opens this hearing in the calendar: its own
  // "פרטי יומן" screen on top of the case (חזרה returns here). A date that
  // comes from the case's lastHearing field has no calendar entry, so the
  // calendar itself opens on that day instead. Two taps are timed by hand
  // because phones do not send a reliable dblclick.
  const openHearing = () => {
    if (!h) return;
    if (h.id) {
      modalStack.open(<CalendarEventDetail source="event" id={h.id} />);
      return;
    }
    dispatch({ type: 'SET_CALENDAR_FOCUS', date: h.date.toISOString() });
    dispatch({ type: 'SET_CALENDAR_VIEW', view: 'day' });
    dispatch({ type: 'SET_TAB', tab: 'calendar' });
    modalStack.closeAll();
  };
  const onTap = () => {
    const now = Date.now();
    if (now - lastTap.current < 400) {
      lastTap.current = 0;
      openHearing();
    } else {
      lastTap.current = now;
    }
  };

  // "כל מועדי הדיונים": every hearing of the case from its opening until now —
  // the ones that were held, and the ones that were postponed (struck through,
  // whatever their date). A hearing still ahead is the card's own line.
  const pastHearings = (() => {
    const all = caseHearingCandidates(caseId, state.casesArr, state.eventsList, lang, eventTypeLabel);
    // the case's own lastHearing field repeats a calendar entry of the same day
    const eventDays = new Set(all.filter((x) => x.id).map((x) => x.date.toDateString()));
    const now = Date.now();
    return all
      .filter((x) => x.id || !eventDays.has(x.date.toDateString()))
      .filter((x) => x.postponed || x.date.getTime() <= now)
      .sort((a, b) => a.date.getTime() - b.date.getTime());
  })();
  const allBtn = (
    <button
      type="button"
      className="lh-all-btn"
      aria-expanded={listOpen}
      onClick={(e) => {
        e.stopPropagation();
        setListOpen((v) => !v);
      }}
    >
      <i className="fas fa-list-ul" /> {pick(lang, 'כל מועדי הדיונים', 'جميع مواعيد الجلسات', 'All hearing dates')}
    </button>
  );
  const allList = listOpen && (
    <div className="lh-all-list" onClick={(e) => e.stopPropagation()}>
      {pastHearings.length === 0 ? (
        <div className="lh-all-empty">
          {pick(lang, 'לא נרשמו דיונים עד היום', 'لا توجد جلسات سابقة مسجلة', 'No hearings recorded so far')}
        </div>
      ) : (
        pastHearings.map((x, i) => (
          <div
            key={(x.id || 'case') + ':' + i}
            className={'lh-all-row' + (x.id ? ' lh-all-row-link' : '')}
            onClick={() => {
              if (x.id) modalStack.open(<CalendarEventDetail source="event" id={x.id} />);
            }}
          >
            <span className="lh-all-num">{i + 1}.</span>
            <span className="lh-all-date" data-postponed={x.postponed ? '1' : undefined}>
              {formatCaseDateTime(x.date, lang)}
            </span>
            <span className="lh-all-title" data-postponed={x.postponed ? '1' : undefined}>
              {x.title}
            </span>
            {x.postponed && (
              <span className="lh-all-tag">{pick(lang, 'נדחה', 'تأجّلت', 'Postponed')}</span>
            )}
          </div>
        ))
      )}
    </div>
  );

  if (!h) {
    return (
      <div className="case-last-hearing-card no-hearing">
        <div className="lh-left">
          <div className="lh-icon">
            <i className="fas fa-calendar-xmark" />
          </div>
          <div>
            <div className="lh-label">{label}</div>
            <div className="lh-title">
              {pick(lang, 'לא קיים מועד רשום', 'لا يوجد موعد مسجل', 'No date recorded')}
            </div>
          </div>
        </div>
        {allBtn}
        {allList}
      </div>
    );
  }

  return (
    // The red "watch out, it's coming" treatment belongs to a hearing that is
    // still ahead — a session already held is shown plainly.
    <div
      className={'case-last-hearing-card' + (upcoming ? ' lh-next-hearing-red' : '')}
      onClick={onTap}
      title={pick(lang, 'לחיצה כפולה לפתיחת המועד ביומן', 'نقر مزدوج لفتح الموعد في التقويم', 'Double-click to open the date in the calendar')}
      style={{ cursor: 'pointer', userSelect: 'none' }}
    >
      <div className="lh-left">
        <div className="lh-icon">
          <i className="fas fa-calendar-check" />
        </div>
        <div>
          <div className="lh-label">
            {label}:&nbsp;<span className="lh-date" data-postponed={h.postponed ? '1' : undefined}>{formatCaseDateTime(h.date, lang)}</span>
          </div>
        </div>
      </div>
      {allBtn}
      {allList}
    </div>
  );
}
