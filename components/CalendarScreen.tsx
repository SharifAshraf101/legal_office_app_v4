'use client';

import { useMemo, useState } from 'react';
import { useAppState } from '@/hooks/useAppState';
import { useModalStack } from '@/hooks/useModalStack';
import { useT } from '@/hooks/useT';
import { localeFor, pick } from '@/lib/translations';
import { CalendarEventDetail } from './CalendarEventDetail';
import { GoogleCalendarModal } from './GoogleCalendarModal';
import {
  calendarAllItems,
  calendarCaseLine,
  calendarCaseParts,
  calendarContactName,
  calendarDateValue,
  calendarItemTitle,
  calendarSecondaryLine,
  calendarLocale,
  calendarRangeTitle,
  calendarText,
  eventTypeLabel,
  withNature,
  sameCalendarDay,
  shiftCalendar,
  weekdayNames,
  type CalendarView,
} from '@/lib/calendar';
import { caseSearchText } from '@/lib/cases';
import { formatDM, OFFICE_TZ } from '@/lib/dates';
import { CalendarAgendaRow } from './CalendarAgendaRow';
import { MainScreenBackButton } from './MainScreenBackButton';

/**
 * Calendar screen. Port of renderCalendar (source line 4106) with all four
 * view modes (day / week / month / list) and the toolbar (view tabs + date
 * prev/next/today + date input + range title).
 *
 * Click handlers on event cells are stubbed for Stage 4b-4 (showCalendarDetail).
 */
export function CalendarScreen() {
  const { state, dispatch } = useAppState();
  const { t, lang } = useT();
  const [listQuery, setListQuery] = useState('');

  const view = state.calendarView;
  const focus = useMemo(() => {
    const d = new Date(state.calendarFocusDate);
    return isNaN(d.getTime()) ? new Date() : d;
  }, [state.calendarFocusDate]);

  const items = useMemo(
    () => calendarAllItems(state.eventsList, state.timelineItems),
    [state.eventsList, state.timelineItems],
  );

  const listSearchPlaceholder =
    pick(
      lang,
      'חיפוש לפי שם לקוח, תעודת זהות, טלפון, סוג תביעה, בית משפט או מספר תיק בבית המשפט',
      'بحث بحسب اسم الموكل، رقم الهوية، الهاتف، نوع الدعوى، المحكمة أو رقم الملف في المحكمة',
      'Search by client name, ID number, phone, type of claim, court or court case number',
    );

  const setView = (v: CalendarView) => dispatch({ type: 'SET_CALENDAR_VIEW', view: v });
  const setDateStr = (value: string) => {
    if (!value) return;
    const d = new Date(value + 'T12:00:00');
    if (!isNaN(d.getTime())) dispatch({ type: 'SET_CALENDAR_FOCUS', date: d });
  };
  const shift = (delta: number) =>
    dispatch({ type: 'SET_CALENDAR_FOCUS', date: shiftCalendar(focus, view, delta) });
  const goToday = () => dispatch({ type: 'SET_CALENDAR_FOCUS', date: new Date() });

  // The office calendar inside Google Calendar (one-way, see GoogleCalendarModal).
  const modalStack = useModalStack();
  const openGoogle = () => modalStack.open(<GoogleCalendarModal />);
  const googleLabel = pick(lang, 'יומן גוגל', 'تقويم Google', 'Google Calendar');

  const prevLabel = pick(lang, 'הקודם', 'السابق', 'Previous');
  const nextLabel = pick(lang, 'הבא', 'التالي', 'Next');
  const todayLabel = pick(lang, 'היום', 'اليوم', 'Today');
  const listTitle =
    pick(
      lang,
      'מועדים דיונים, פגישות, תזכורת ומשימות',
      'مواعيد، جلسات، اجتماعات، تذكيرات ومهام',
      'Appointments, hearings, meetings, reminders and tasks',
    );

  // "Modern Design" (Settings → home style = modern): the same controls,
  // handlers and data in the light cream + gold look, with a "today" card.
  if (state.homeStyle !== 'classic') {
    const now = new Date();
    const todayCount = items.filter((x) => sameCalendarDay(x.date, now)).length;
    const M = {
      h: pick(lang, 'יומן ומועדים', 'التقويم والمواعيد', 'Calendar and appointments'),
      sub: pick(
        lang,
        'מועדי דיונים, משימות, תזכורות והתחייבויות משפטיות',
        'مواعيد الجلسات، المهام، التذكيرات والالتزامات القانونية',
        'Hearing dates, tasks, reminders and legal commitments',
      ),
      today: pick(lang, 'אירועי היום', 'أحداث اليوم', "Today's events"),
      scheduled: pick(
        lang,
        todayCount === 1 ? 'מועד מתוכנן' : 'מועדים מתוכננים',
        todayCount === 1 ? 'موعد مجدول' : 'مواعيد مجدولة',
        todayCount === 1 ? 'Scheduled appointment' : 'Scheduled appointments',
      ),
    };
    const loc = localeFor(lang);
    const wd = new Intl.DateTimeFormat(loc, { weekday: 'long', timeZone: 'Asia/Jerusalem' }).format(now);
    const dl = new Intl.DateTimeFormat(loc, { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'Asia/Jerusalem' }).format(now);
    return (
      <section className="mx-root" data-view={view}>
        <MainScreenBackButton />
        <div className="mx-art" aria-hidden>
          <img src="/classic/modern-cal-art.png" alt="" />
        </div>
        <header className="mx-hero">
          <span className="mx-hero-fa" aria-hidden>
            <i className="fas fa-calendar-days" />
          </span>
          <div className="mx-hero-text">
            <h2 className="mx-h">{M.h}</h2>
            <p className="mx-sub">{M.sub}</p>
          </div>
        </header>
        {view === 'list' && (
          <label className="mx-search">
            <i className="fas fa-magnifying-glass" aria-hidden />
            <input
              type="search"
              autoComplete="off"
              placeholder={listSearchPlaceholder}
              value={listQuery}
              onChange={(e) => setListQuery(e.target.value)}
            />
          </label>
        )}
        <div className="mx-bar">
          <div className="mx-views">
            {(['day', 'week', 'month', 'list'] as CalendarView[]).map((v) => (
              <button
                key={v}
                type="button"
                className={'mx-view' + (view === v ? ' mx-on' : '')}
                data-calendar-view={v}
                onClick={() => setView(v)}
              >
                {calendarText(v, lang)}
              </button>
            ))}
          </div>
          <button type="button" className="mx-view mx-gcal" onClick={openGoogle}>
            <i className="fab fa-google" aria-hidden /> {googleLabel}
          </button>
          {view !== 'list' && (
            <div className="mx-nav">
              <button type="button" className="mx-step" data-calendar-prev aria-label={prevLabel} onClick={() => shift(-1)}>
                <i className={lang === 'en' ? 'fas fa-chevron-left' : 'fas fa-chevron-right'} />
              </button>
              <input
                type="date"
                lang="en-IL"
                className="mx-date"
                value={calendarDateValue(focus)}
                onChange={(e) => setDateStr(e.target.value)}
              />
              <button type="button" className="mx-step" data-calendar-next aria-label={nextLabel} onClick={() => shift(1)}>
                <i className={lang === 'en' ? 'fas fa-chevron-right' : 'fas fa-chevron-left'} />
              </button>
              <button type="button" className="mx-view mx-now" data-calendar-today onClick={goToday}>
                {todayLabel}
              </button>
            </div>
          )}
        </div>
        <div className="mx-body">
          <div className="mx-box">
            {view !== 'month' && <h3 className="mx-range">{calendarRangeTitle(focus, view, lang)}</h3>}
            <div className="mx-scroll">
              {view === 'day' && <DayView focus={focus} items={items} />}
              {view === 'week' && <WeekView focus={focus} items={items} />}
              {view === 'month' && <MonthView focus={focus} items={items} />}
              {view === 'list' && <ListView items={items} query={listQuery} />}
            </div>
          </div>
          <aside className="mx-side">
            <h3 className="mx-side-h">
              <i className="far fa-calendar-days" aria-hidden /> {M.today}
            </h3>
            <div className="mx-today">
              <i className="far fa-clock mx-today-fa" aria-hidden />
              <b className="mx-today-wd">{wd}</b>
              <span className="mx-today-date">{dl}</span>
              <span className="mx-today-n">{todayCount}</span>
              <span className="mx-today-lbl">{M.scheduled}</span>
            </div>
          </aside>
        </div>
      </section>
    );
  }

  // "Classic Design" (Settings → home style = classic): the same controls,
  // handlers and data, laid out in the dark navy + gold look.
  if (state.homeStyle === 'classic') {
    const VIEW_FA: Record<CalendarView, string> = {
      day: 'far fa-calendar-check',
      week: 'far fa-calendar-days',
      month: 'far fa-calendar',
      list: 'fas fa-list-ul',
    };
    return (
      <section className="cx-root" data-view={view}>
        <MainScreenBackButton />
        <div className="cx-art" aria-hidden>
          <img src="/classic/cal-art-2.jpg" alt="" />
        </div>
        <header className="cx-hero">
          <span className="cx-hero-fa" aria-hidden>
            <i className="far fa-calendar-check" />
          </span>
          <div className="cx-hero-text">
            <h2 className="cx-h">{listTitle}</h2>
            <span className="cx-rule" aria-hidden />
            <p className="cx-sub">{pick(lang, 'ניהול ומעקב אחר כל המועדים והפעילויות במשרד', 'إدارة ومتابعة جميع المواعيد والنشاطات في المكتب', 'Manage and track all appointments and activities in the office')}</p>
          </div>
        </header>
        {view === 'list' && (
          <label className="cx-search">
            <i className="fas fa-magnifying-glass" aria-hidden />
            <input
              type="search"
              autoComplete="off"
              placeholder={listSearchPlaceholder}
              value={listQuery}
              onChange={(e) => setListQuery(e.target.value)}
            />
          </label>
        )}
        {(() => {
          // Figures (Classic): events + task due-dates from the same list the
          // agenda shows; open tasks and reminders from the system.
          const now = new Date();
          const day0 = new Date(now.getFullYear(), now.getMonth(), now.getDate());
          const day1 = new Date(day0.getTime() + 86400000);
          const week0 = new Date(day0.getTime() - day0.getDay() * 86400000);
          const week1 = new Date(week0.getTime() + 7 * 86400000);
          const month0 = new Date(now.getFullYear(), now.getMonth(), 1);
          const month1 = new Date(now.getFullYear(), now.getMonth() + 1, 1);
          const inRange = (a: Date, b: Date) => items.filter((x) => x.date >= a && x.date < b).length;
          const figs = [
            { k: 'a', fa: 'far fa-calendar-check', label: pick(lang, 'היום', 'اليوم', 'Today'), v: inRange(day0, day1) },
            { k: 'b', fa: 'far fa-calendar-days', label: pick(lang, 'השבוע', 'هذا الأسبوع', 'This week'), v: inRange(week0, week1) },
            { k: 'c', fa: 'far fa-calendar', label: pick(lang, 'החודש', 'هذا الشهر', 'This month'), v: inRange(month0, month1) },
            { k: 'd', fa: 'far fa-square-check', label: pick(lang, 'משימות פתוחות', 'مهام مفتوحة', 'Open tasks'), v: (state.tasksArr || []).filter((x) => x.status !== 'done').length },
            { k: 'e', fa: 'far fa-bell', label: pick(lang, 'תזכורות קרובות', 'تذكيرات قادمة', 'Upcoming reminders'), v: state.eventsList.filter((e) => e.type === 'reminder' && new Date(e.dateTime) >= day0).length },
          ];
          return (
            <div className="cx-figs">
              {figs.map((f) => (
                <div key={f.k} className={'cx-fig cx-f' + f.k}>
                  <i className={f.fa} aria-hidden />
                  <span className="cx-fig-text">
                    <span className="cx-fig-lbl">{f.label}</span>
                    <b>{f.v}</b>
                  </span>
                </div>
              ))}
            </div>
          );
        })()}
        <div className="cx-bar">
          <div className="cx-views">
            {(['day', 'week', 'month', 'list'] as CalendarView[]).map((v) => (
              <button
                key={v}
                type="button"
                className={'cx-view' + (view === v ? ' cx-on' : '')}
                data-calendar-view={v}
                onClick={() => setView(v)}
              >
                <i className={VIEW_FA[v]} aria-hidden />
                {calendarText(v, lang)}
              </button>
            ))}
          </div>
          <button type="button" className="cx-view cx-gcal" onClick={openGoogle}>
            <i className="fab fa-google" aria-hidden /> {googleLabel}
          </button>
          {view !== 'list' && (
            <div className="cx-nav">
              <button type="button" className="cx-step" data-calendar-prev aria-label={prevLabel} onClick={() => shift(-1)}>
                <i className={lang === 'en' ? 'fas fa-chevron-left' : 'fas fa-chevron-right'} />
              </button>
              <input
                type="date"
                lang="en-IL"
                className="cx-date"
                value={calendarDateValue(focus)}
                onChange={(e) => setDateStr(e.target.value)}
              />
              <button type="button" className="cx-step" data-calendar-next aria-label={nextLabel} onClick={() => shift(1)}>
                <i className={lang === 'en' ? 'fas fa-chevron-right' : 'fas fa-chevron-left'} />
              </button>
              <button type="button" className="cx-view cx-now" data-calendar-today onClick={goToday}>
                {todayLabel}
              </button>
            </div>
          )}
          {view !== 'month' && <span className="cx-range">{calendarRangeTitle(focus, view, lang)}</span>}
        </div>
        <div className="cx-scroll">
          {(view === 'day' || view === 'list') && (
            <div className="cx-cols" aria-hidden>
              <span><i className="far fa-calendar" /> {pick(lang, 'תאריך', 'التاريخ', 'Date')}</span>
              <span><i className="far fa-clock" /> {pick(lang, 'שעה', 'الساعة', 'Time')}</span>
              <span />
              <span>{pick(lang, 'תיאור האירוע', 'وصف الحدث', 'Event description')}</span>
              <span><i className="far fa-folder" /> {pick(lang, 'מספר תיק', 'رقم الملف', 'Case number')}</span>
            </div>
          )}
          {view === 'day' && <DayView focus={focus} items={items} />}
          {view === 'week' && <WeekView focus={focus} items={items} />}
          {view === 'month' && <MonthView focus={focus} items={items} />}
          {view === 'list' && <ListView items={items} query={listQuery} />}
        </div>
      </section>
    );
  }

  return (
    <section className="panel">
      <MainScreenBackButton />
      <div className="panel-body">
        {view === 'list' && (
          <>
            <h2 className="calendar-list-title">{listTitle}</h2>
            <div className="calendar-list-search-wrap">
              <input
                type="search"
                className="calendar-list-search-input"
                autoComplete="off"
                placeholder={listSearchPlaceholder}
                value={listQuery}
                onChange={(e) => setListQuery(e.target.value)}
              />
            </div>
          </>
        )}
        <div className="calendar-toolbar">
          <div className="calendar-view-tabs">
            {(['day', 'week', 'month', 'list'] as CalendarView[]).map((v) => (
              <button
                key={v}
                type="button"
                className={'calendar-view-btn' + (view === v ? ' active' : '')}
                data-calendar-view={v}
                onClick={() => setView(v)}
              >
                {calendarText(v, lang)}
              </button>
            ))}
          </div>
          {view !== 'list' && (
            <div className="calendar-controls">
              <button
                type="button"
                className="calendar-nav-btn"
                data-calendar-prev
                aria-label={prevLabel}
                onClick={() => shift(-1)}
              >
                <i className={lang === 'en' ? 'fas fa-chevron-left' : 'fas fa-chevron-right'} />
              </button>
              <input
                type="date"
                // en-IL: built-in calendar starts the week on Sunday (keeps DD/MM/YYYY).
                lang="en-IL"
                className="calendar-date-input"
                value={calendarDateValue(focus)}
                onChange={(e) => setDateStr(e.target.value)}
              />
              <button
                type="button"
                className="calendar-nav-btn"
                data-calendar-next
                aria-label={nextLabel}
                onClick={() => shift(1)}
              >
                <i className={lang === 'en' ? 'fas fa-chevron-right' : 'fas fa-chevron-left'} />
              </button>
              <button
                type="button"
                className="calendar-view-btn"
                data-calendar-today
                onClick={goToday}
              >
                {todayLabel}
              </button>
            </div>
          )}
          {view !== 'month' && (
            <div className="calendar-range-title">{calendarRangeTitle(focus, view, lang)}</div>
          )}
        </div>

        {/* Scroll body: takes the remaining flex height in panel-body
         *  and owns vertical scroll. The list-title + search-wrap +
         *  view-tabs toolbar above stay visually pinned because the
         *  panel itself never scrolls. */}
        <div className="calendar-scroll-body">
          {view === 'day' && <DayView focus={focus} items={items} />}
          {view === 'week' && <WeekView focus={focus} items={items} />}
          {view === 'month' && <MonthView focus={focus} items={items} />}
          {view === 'list' && <ListView items={items} query={listQuery} />}
        </div>
      </div>
    </section>
  );
}

function DayView({ focus, items }: { focus: Date; items: ReturnType<typeof calendarAllItems> }) {
  const { lang } = useT();
  const day = items.filter((x) => sameCalendarDay(x.date, focus));
  return (
    <div className="calendar-day-panel">
      {day.length === 0 ? (
        <div className="calendar-empty">{calendarText('noItems', lang)}</div>
      ) : (
        <div className="calendar-agenda-list">
          {day.map((entry, i) => (
            <CalendarAgendaRow key={i} entry={entry} />
          ))}
        </div>
      )}
    </div>
  );
}

function WeekView({ focus, items }: { focus: Date; items: ReturnType<typeof calendarAllItems> }) {
  const { state } = useAppState();
  const { t, lang } = useT();
  const modalStack = useModalStack();
  const start = new Date(focus);
  start.setDate(focus.getDate() - focus.getDay());
  start.setHours(0, 0, 0, 0);
  const names = weekdayNames(lang, true);

  return (
    <div style={{ overflow: 'auto' }}>
      <div className="calendar-week-grid">
        {Array.from({ length: 7 }, (_, i) => {
          const d = new Date(start);
          d.setDate(start.getDate() + i);
          const dayItems = items.filter((x) => sameCalendarDay(x.date, d));
          return (
            <div key={i} className="calendar-week-day">
              <h3>
                {names[i]}
                <span className="calendar-week-date">{formatDM(d)}</span>
              </h3>
              {dayItems.length === 0 ? (
                <div className="sub">{calendarText('noItems', lang)}</div>
              ) : (
                dayItems.map((entry, k) => {
                  const parts = calendarCaseParts(
                    entry.item.caseId,
                    state.casesArr,
                    state.clients,
                    lang,
                    calendarContactName(entry.item, lang),
                  );
                  const title =
                    calendarItemTitle(entry.item, lang) ||
                    eventTypeLabel(String(entry.item.type ?? 'hearingMeeting'), lang, t);
                  return (
                    <div
                      key={k}
                      className="cal-event"
                      data-calendar-item-id={entry.item.id || ''}
                      data-postponed={(entry.item as { postponed?: boolean }).postponed ? '1' : undefined}
                      data-calendar-source={entry.source}
                      style={{ cursor: 'pointer' }}
                      onClick={() =>
                        modalStack.open(
                          <CalendarEventDetail
                            source={entry.source}
                            id={String(entry.item.id || '')}
                          />,
                        )
                      }
                    >
                      <div className="calendar-week-event-title">
                        {entry.date.toLocaleTimeString(calendarLocale(lang), {
                          hour: '2-digit',
                          minute: '2-digit',
                          timeZone: OFFICE_TZ,
                        })}{' '}
                        · {withNature(eventTypeLabel(String(entry.item.type ?? 'hearingMeeting'), lang, t), calendarCaseLine(parts, title))}
                      </div>
                      <div className="calendar-week-event-details">
                        {calendarSecondaryLine(entry.item, lang)}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function MonthView({ focus, items }: { focus: Date; items: ReturnType<typeof calendarAllItems> }) {
  const { state } = useAppState();
  const { t, lang } = useT();
  const modalStack = useModalStack();
  const year = focus.getFullYear();
  const month = focus.getMonth();
  const totalDays = new Date(year, month + 1, 0).getDate();
  const firstWeekday = new Date(year, month, 1).getDay();
  const names = weekdayNames(lang, false);

  return (
    <div style={{ overflow: 'auto' }}>
      <div className="calendar-grid">
        {names.map((n) => (
          <div key={n} className="cal-head">
            {n}
          </div>
        ))}
        {Array.from({ length: firstWeekday }, (_, i) => (
          <div key={'pad-' + i} className="cal-cell" />
        ))}
        {Array.from({ length: totalDays }, (_, i) => {
          const day = i + 1;
          const cell = new Date(year, month, day);
          const evs = items.filter((x) => sameCalendarDay(x.date, cell));
          return (
            <div key={day} className="cal-cell">
              <b>{day}</b>
              {evs.slice(0, 3).map((entry, k) => {
                const parts = calendarCaseParts(
                  entry.item.caseId,
                  state.casesArr,
                  state.clients,
                  lang,
                  calendarContactName(entry.item, lang),
                );
                const title =
                  calendarItemTitle(entry.item, lang) ||
                  eventTypeLabel(String(entry.item.type ?? 'hearingMeeting'), lang, t);
                return (
                  <div
                    key={k}
                    className="cal-event"
                    data-calendar-item-id={entry.item.id || ''}
                      data-postponed={(entry.item as { postponed?: boolean }).postponed ? '1' : undefined}
                    data-calendar-source={entry.source}
                    style={{ cursor: 'pointer' }}
                    onClick={() =>
                      modalStack.open(
                        <CalendarEventDetail
                          source={entry.source}
                          id={String(entry.item.id || '')}
                        />,
                      )
                    }
                  >
                    <span className="cal-event-title">
                      {withNature(eventTypeLabel(String(entry.item.type ?? 'hearingMeeting'), lang, t), calendarCaseLine(parts, title))}
                    </span>
                    <span className="cal-event-details">
                      {calendarSecondaryLine(entry.item, lang)}
                    </span>
                  </div>
                );
              })}
              {evs.length > 3 && <div className="cal-event">+{evs.length - 3}</div>}
            </div>
          );
        })}
      </div>
    </div>
  );
}

function ListView({
  items,
  query,
}: {
  items: ReturnType<typeof calendarAllItems>;
  query: string;
}) {
  const { lang } = useT();
  const { state } = useAppState();

  const filtered = useMemo(() => {
    // Agenda list shows only TODAY and upcoming appointments — anything whose
    // date already passed is hidden. Compared at day granularity (start of
    // today), so an appointment earlier today still counts as "today". The
    // items arrive already sorted ascending, so the nearest one leads.
    const startOfToday = new Date();
    startOfToday.setHours(0, 0, 0, 0);
    const upcoming = items.filter(
      (entry) => entry.date.getTime() >= startOfToday.getTime(),
    );
    const q = query.trim().toLowerCase();
    if (!q) return upcoming;
    return upcoming.filter((entry) => {
      const c = state.casesArr.find((x) => x.id === entry.item.caseId);
      if (!c) return false;
      return caseSearchText(c, state.clients).toLowerCase().includes(q);
    });
  }, [items, query, state.casesArr, state.clients]);

  return (
    <div className="calendar-list-panel">
      {filtered.length === 0 ? (
        <div className="calendar-empty">{calendarText('noItems', lang)}</div>
      ) : (
        <div className="calendar-agenda-list">
          {filtered.map((entry, i) => (
            <CalendarAgendaRow key={i} entry={entry} />
          ))}
        </div>
      )}
    </div>
  );
}
