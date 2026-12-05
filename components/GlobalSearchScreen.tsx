'use client';

import { officeMarkup } from '@/lib/contentClass';
import { reminderDisplayTitle } from '@/lib/tasks';
import { useMemo, useState } from 'react';
import { useAppState } from '@/hooks/useAppState';
import { useModalStack } from '@/hooks/useModalStack';
import { useT } from '@/hooks/useT';
import { pick } from '@/lib/translations';
import { caseName } from '@/lib/cases';
import { clientDisplayName } from '@/lib/clients';
import { ClientDetail } from './ClientDetail';
import { CaseDetail } from './CaseDetail';
import { CalendarEventDetail } from './CalendarEventDetail';
import { MainScreenBackButton } from './MainScreenBackButton';

/**
 * Port of the global-search aggregator (source line 5487+, `gs*` helpers and
 * `gsResultsHtml` at line 5524). The original renders cross-table sections
 * for clients, cases, documents, tasks, and events when the user types into
 * the search bar. We keep the same flat-sections layout with per-section
 * row counts.
 *
 * Click handlers open the corresponding detail modal, matching the source
 * row click behavior.
 */
export function GlobalSearchScreen() {
  const { state } = useAppState();
  const { lang } = useT();
  const modalStack = useModalStack();
  const [query, setQuery] = useState('');

  const q = query.trim().toLowerCase();

  const clientMatches = useMemo(() => {
    if (!q) return [];
    return state.clients.filter((c) =>
      [c.name, c.nameAr, c.idNumber, c.phone, c.email]
        .filter(Boolean)
        .join(' · ')
        .toLowerCase()
        .includes(q),
    );
  }, [state.clients, q]);

  const caseMatches = useMemo(() => {
    if (!q) return [];
    return state.casesArr.filter((c) => {
      const client = state.clients.find((x) => x.id === c.clientId);
      return [
        client?.name,
        client?.nameAr,
        c.caseNumber,
        c.title,
        c.titleAr,
        c.court,
        c.courtAr,
      ]
        .filter(Boolean)
        .join(' · ')
        .toLowerCase()
        .includes(q);
    });
  }, [state.casesArr, state.clients, q]);

  // Tasks, events and documents are also found by the client and the case they
  // belong to, in both languages: typing a client's name (Hebrew or Arabic)
  // brings up that client's hearings, tasks and documents, not only the rows
  // whose own title happens to contain the name.
  const linkedText = useMemo(() => {
    const clientById = new Map(state.clients.map((c) => [String(c.id), c]));
    const caseById = new Map(state.casesArr.map((c) => [String(c.id), c]));
    return (caseId?: string | number | null, clientId?: string | number | null): string => {
      const k = caseId != null && caseId !== '' ? caseById.get(String(caseId)) : undefined;
      const cid = clientId != null && clientId !== '' ? clientId : k?.clientId;
      const c = cid != null && cid !== '' ? clientById.get(String(cid)) : undefined;
      return [c?.name, c?.nameAr, c?.idNumber, c?.phone, k?.caseNumber, k?.title, k?.titleAr]
        .filter(Boolean)
        .join(' · ');
    };
  }, [state.clients, state.casesArr]);

  const taskMatches = useMemo(() => {
    if (!q) return [];
    return state.tasksArr.filter((t) =>
      [t.title, t.notes, t.dueDate, t.status, t.priority, linkedText(t.caseId, (t as { clientId?: string }).clientId)]
        .filter(Boolean)
        .join(' · ')
        .toLowerCase()
        .includes(q),
    );
  }, [state.tasksArr, q, linkedText]);

  const eventMatches = useMemo(() => {
    if (!q) return [];
    return state.eventsList.filter((e) =>
      [e.title, e.titleAr, e.description, e.descriptionAr, e.dateTime, linkedText(e.caseId, e.clientId)]
        .filter(Boolean)
        .join(' · ')
        .toLowerCase()
        .includes(q),
    );
  }, [state.eventsList, q, linkedText]);

  const docMatches = useMemo(() => {
    if (!q) return [];
    return state.documentsArr.filter((d) =>
      [d.title, d.fileName, d.relativePath, linkedText(d.caseId, d.clientId)]
        .filter(Boolean)
        .join(' · ')
        .toLowerCase()
        .includes(q),
    );
  }, [state.documentsArr, q, linkedText]);

  // An event row names whose hearing it is: the client and the case beside the
  // kind of sitting, and the date on its own (shown in red).
  const eventWho = (e: { caseId?: string | number | null; clientId?: string | number | null }): string => {
    const k = e.caseId != null && e.caseId !== '' ? state.casesArr.find((x) => String(x.id) === String(e.caseId)) : undefined;
    const cid = e.clientId != null && e.clientId !== '' ? e.clientId : k?.clientId;
    const c = cid != null && cid !== '' ? state.clients.find((x) => String(x.id) === String(cid)) : undefined;
    return [c ? clientDisplayName(c, lang) : '', k ? caseName(k, lang) : '', k?.caseNumber || ''].filter(Boolean).join(' · ');
  };
  const eventWhen = (dt?: string): string => {
    const m = String(dt || '').match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2}))?/);
    if (!m) return String(dt || '');
    return `${m[3]}.${m[2]}.${m[1]}` + (m[4] && !(m[4] === '00' && m[5] === '00') ? ` · ${m[4]}:${m[5]}` : '');
  };

  const total =
    clientMatches.length +
    caseMatches.length +
    taskMatches.length +
    eventMatches.length +
    docMatches.length;

  const placeholder =
    pick(lang, 'חיפוש כולל בלקוחות, תיקים, משימות, אירועים ומסמכים', 'بحث شامل في الموكلين، القضايا، المهام، الأحداث والمستندات', 'Global search across clients, cases, tasks, events and documents');
  const hint =
    pick(lang, `מוצגות ${total} תוצאות מכל הקטגוריות.`, `يعرض ${total} نتيجة من جميع الفئات.`, `Showing ${total} results from all categories.`);
  const emptyHint =
    pick(lang, 'הקלד מילת חיפוש כדי להציג תוצאות.', 'اكتب كلمة بحث لعرض النتائج.', 'Type a search term to show results.');
  const clientsLabel = pick(lang, 'לקוחות', 'الموكلون', 'Clients');
  const casesLabel = pick(lang, 'תיקים', 'القضايا', 'Cases');
  const tasksHead = pick(lang, 'משימות', 'المهام', 'Tasks');
  const eventsHead = pick(lang, 'אירועים', 'الأحداث', 'Events');
  const docsHead = pick(lang, 'מסמכים', 'المستندات', 'Documents');

  // "Classic Design": the same search over the same data; the category
  // buttons only choose which of the existing result groups is shown.
  const [cat, setCat] = useState<'all' | 'clients' | 'cases' | 'tasks' | 'events' | 'docs'>('all');
  // "Modern Design" uses the same logic with a light shell ("sx-" classes).
  if (officeMarkup(state.homeStyle)) {
    const modern = state.homeStyle !== 'classic';
    const ar = lang === 'ar';
    const L = {
      h: pick(lang, 'חיפוש כולל', 'البحث الشامل', 'Global search'),
      sub: modern
        ? pick(lang, 'חיפוש בלקוחות, בתיקים, במשימות, באירועים ובמסמכים', 'البحث في الموكلين والملفات والمهام والأحداث والمستندات', 'Search clients, cases, tasks, events and documents')
        : pick(lang, 'חיפוש בכל נתוני המערכת', 'البحث في جميع بيانات النظام', 'Search all the system data'),
      ph: modern
        ? pick(lang, 'חפש: שם לקוח, מספר תיק, מספר הליך, מסמך או כל מילה אחרת...', 'ابحث عن: اسم موكل، رقم ملف، رقم قضية، مستند، أو أي كلمات أخرى...', 'Search: client name, case number, proceeding number, document or any other word...')
        : pick(lang, 'חיפוש כולל ב: לקוחות, תיקים, משימות, דיונים, מסמכים...', 'بحث شامل في: الموكلين، الملفات، المهام، الجلسات، المستندات...', 'Global search in: clients, cases, tasks, hearings, documents...'),
      all: pick(lang, 'הכל', 'الكل', 'All'),
      events: modern ? (pick(lang, 'אירועים ומועדים', 'الأحداث والمواعيد', 'Events and dates')) : pick(lang, 'דיונים', 'الجلسات', 'Hearings'),
      cases: pick(lang, 'תיקים', 'الملفات', 'Cases'),
      idleH: pick(lang, 'הקלד מילה לחיפוש', 'أدخل كلمة للبحث', 'Type a word to search'),
      idleP: pick(lang, 'התוצאות יוצגו כאן לאחר החיפוש', 'سيتم عرض النتائج هنا بعد إجراء البحث', 'The results will appear here after the search'),
      none: pick(lang, 'לא נמצאו תוצאות.', 'لا توجد نتائج مطابقة.', 'No results found.'),
    };
    const tabs = [
      { k: 'all' as const, fa: 'fas fa-layer-group', label: L.all, n: total },
      { k: 'clients' as const, fa: 'fas fa-users', label: clientsLabel, n: clientMatches.length },
      { k: 'cases' as const, fa: 'far fa-folder-open', label: L.cases, n: caseMatches.length },
      { k: 'tasks' as const, fa: 'fas fa-list-check', label: tasksHead, n: taskMatches.length },
      { k: 'events' as const, fa: 'far fa-calendar-days', label: L.events, n: eventMatches.length },
      { k: 'docs' as const, fa: 'far fa-file-lines', label: docsHead, n: docMatches.length },
    ];
    const show = (k: typeof cat) => cat === 'all' || cat === k;
    const shownTotal = cat === 'all' ? total : tabs.find((x) => x.k === cat)!.n;
    const Item = ({ fa, main, meta, onOpen }: { fa: React.ReactNode; main: React.ReactNode; meta?: React.ReactNode; onOpen?: () => void }) => (
      <div
        className={'gx-item' + (onOpen ? ' gx-go' : '')}
        role={onOpen ? 'button' : undefined}
        tabIndex={onOpen ? 0 : undefined}
        onClick={onOpen}
        onKeyDown={
          onOpen
            ? (e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onOpen();
                }
              }
            : undefined
        }
      >
        <span className="gx-av">{fa}</span>
        <span className="gx-txt">
          <b>{main}</b>
          {meta && <small>{meta}</small>}
        </span>
      </div>
    );
    const Group = ({ k, fa, label, n, children }: { k: typeof cat; fa: string; label: string; n: number; children: React.ReactNode }) =>
      n > 0 && show(k) ? (
        <div className="gx-sec">
          <h3 className="gx-sech">
            <i className={fa} aria-hidden />
            {label} <span>({n})</span>
          </h3>
          <div className="gx-items">{children}</div>
        </div>
      ) : null;

    const searchBox = (
      <label className={modern ? 'sx-search' : 'kx-search'}>
        <i className="fas fa-magnifying-glass" aria-hidden />
        <input
          type="search"
          autoComplete="off"
          aria-label={pick(lang, 'חיפוש', 'بحث', 'Search')}
          placeholder={L.ph}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
      </label>
    );
    const tabRow = (
      <div className="gx-tabs" role="tablist">
        {tabs.map((tb) => (
          <button
            key={tb.k}
            type="button"
            role="tab"
            aria-selected={cat === tb.k}
            className={'gx-tab' + (cat === tb.k ? ' gx-on' : '')}
            onClick={() => setCat(tb.k)}
          >
            <i className={tb.fa} aria-hidden />
            <span className="gx-tab-name">{tb.label}</span>
            {q && <span className="gx-tab-n">{tb.n}</span>}
          </button>
        ))}
      </div>
    );
    return (
      <section className={modern ? 'sx-root gx-root gx-modern' : 'kx-root gx-root'}>
        <MainScreenBackButton />
        <div className={modern ? 'sx-art' : 'kx-art'} aria-hidden>
          <img src={modern ? '/classic/modern-search-art.png' : '/classic/search-art-2.jpg'} alt="" />
        </div>
        <header className={modern ? 'sx-hero' : 'kx-hero'}>
          <span className={modern ? 'sx-hero-fa' : 'kx-hero-fa'} aria-hidden>
            <i className="fas fa-magnifying-glass" />
          </span>
          <div className={modern ? 'sx-hero-text' : 'kx-hero-text'}>
            <h2 className={modern ? 'sx-h' : 'kx-h'}>{L.h}</h2>
            {!modern && <span className="kx-rule" aria-hidden />}
            <p className={modern ? 'sx-sub' : 'kx-sub'}>{L.sub}</p>
          </div>
        </header>
        {modern ? (
          <div className="sx-card">
            {searchBox}
            {tabRow}
          </div>
        ) : (
          <>
            {searchBox}
            {tabRow}
          </>
        )}
        {modern && !q && (
          <div className="sx-mark" aria-hidden>
            <i className="fas fa-scale-balanced" />
          </div>
        )}
        <div className={modern ? 'sx-frame gx-frame' + (q ? '' : ' sx-hide') : 'kx-frame gx-frame'}>
          {!q ? (
            <div className="gx-idle">
              <span className="gx-idle-fa" aria-hidden>
                <i className="fas fa-magnifying-glass" />
              </span>
              <b>{L.idleH}</b>
              <p>{L.idleP}</p>
            </div>
          ) : shownTotal === 0 ? (
            <div className="gx-idle">
              <b>{L.none}</b>
            </div>
          ) : (
            <div className="kx-list gx-results">
              <Group k="clients" fa="fas fa-users" label={clientsLabel} n={clientMatches.length}>
                {clientMatches.map((c) => (
                  <Item
                    key={c.id}
                    fa={
                      c.photoUrl ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={c.photoUrl} alt="" />
                      ) : (
                        clientDisplayName(c, lang).slice(0, 1)
                      )
                    }
                    main={clientDisplayName(c, lang)}
                    meta={`${c.phone || '-'} · ${c.idNumber || '-'}`}
                    onOpen={() => modalStack.open(<ClientDetail clientId={c.id} />)}
                  />
                ))}
              </Group>
              <Group k="cases" fa="far fa-folder-open" label={L.cases} n={caseMatches.length}>
                {caseMatches.map((c) => {
                  const client = state.clients.find((x) => x.id === c.clientId);
                  return (
                    <Item
                      key={c.id}
                      fa={<i className="fas fa-folder-open" />}
                      main={caseName(c, lang) || '-'}
                      meta={`${c.caseNumber || '-'} · ${client ? clientDisplayName(client, lang) : '-'}`}
                      onOpen={() => modalStack.open(<CaseDetail caseId={c.id} />)}
                    />
                  );
                })}
              </Group>
              <Group k="tasks" fa="fas fa-list-check" label={tasksHead} n={taskMatches.length}>
                {taskMatches.map((t) => (
                  <Item
                    key={t.id}
                    fa={<i className="fas fa-list-check" />}
                    main={t.title || '-'}
                    meta={`${t.dueDate || ''} · ${t.status} · ${t.priority}`}
                  />
                ))}
              </Group>
              <Group k="events" fa="far fa-calendar-days" label={L.events} n={eventMatches.length}>
                {eventMatches.map((e) => (
                  <Item
                    key={e.id}
                    fa={<i className="fas fa-calendar-check" />}
                    main={
                      <span data-postponed={e.postponed ? '1' : undefined}>
                        {reminderDisplayTitle(ar ? e.titleAr || e.title : e.title || e.titleAr) || '-'}
                        {eventWho(e) && <span className="gx-who"> · {eventWho(e)}</span>}
                      </span>
                    }
                    meta={<span className="gx-when" data-postponed={e.postponed ? '1' : undefined}>{eventWhen(e.dateTime)}</span>}
                    onOpen={() => modalStack.open(<CalendarEventDetail source="event" id={e.id} />)}
                  />
                ))}
              </Group>
              <Group k="docs" fa="far fa-file-lines" label={docsHead} n={docMatches.length}>
                {docMatches.map((d) => (
                  <Item
                    key={d.id}
                    fa={<i className="fas fa-file-lines" />}
                    main={d.title || d.fileName || '-'}
                    meta={d.relativePath || ''}
                  />
                ))}
              </Group>
            </div>
          )}
        </div>
      </section>
    );
  }

  return (
    <section className="panel global-search-panel">
      <MainScreenBackButton />
      <div className="panel-body">
        <div className="case-search-wrap">
          <label>{pick(lang, 'חיפוש', 'بحث', 'Search')}</label>
          <input
            type="search"
            className="case-search-input"
            placeholder={placeholder}
            autoComplete="off"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="case-search-meta">{q ? hint : emptyHint}</div>
        </div>

        {/* Sibling of case-search-wrap; takes the remaining flex
         *  height in panel-body and owns vertical scroll. The back
         *  button (absolute on panel) + the search-wrap above stay
         *  visually pinned because the panel itself never scrolls. */}
        <div className="global-search-scroll-body">
        {q && total === 0 && (
          <div className="case-empty">
            {pick(lang, 'לא נמצאו תוצאות.', 'لا توجد نتائج مطابقة.', 'No results found.')}
          </div>
        )}

        {clientMatches.length > 0 && (
          <Section title={`${clientsLabel} (${clientMatches.length})`} icon="fa-users">
            {clientMatches.map((c) => (
              <div
                key={c.id}
                className="list-item"
                style={{ cursor: 'pointer' }}
                onClick={() => modalStack.open(<ClientDetail clientId={c.id} />)}
              >
                <div className="item-main">
                  {/* Client photo if uploaded; otherwise the initial. The
                   * .avatar styling is overridden in globals.css for the
                   * search-results context so the surrounding circle is
                   * a light cream tint (not the dark navy --primary-2
                   * inherited from non-home content tokens), and when an
                   * <img> is inside it fills the circle edge-to-edge so
                   * the photo is fully visible. */}
                  <div className="avatar">
                    {c.photoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={c.photoUrl}
                        alt={clientDisplayName(c, lang)}
                        className="avatar-photo"
                      />
                    ) : (
                      clientDisplayName(c, lang).slice(0, 1)
                    )}
                  </div>
                  <div>
                    <div className="row-title">{clientDisplayName(c, lang)}</div>
                    <div className="sub">
                      {c.phone || '-'} · {c.idNumber || '-'}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </Section>
        )}

        {caseMatches.length > 0 && (
          <Section title={`${casesLabel} (${caseMatches.length})`} icon="fa-folder-open">
            {caseMatches.map((c) => {
              const client = state.clients.find((x) => x.id === c.clientId);
              return (
                <div
                  key={c.id}
                  className="list-item"
                  style={{ cursor: 'pointer' }}
                  onClick={() => modalStack.open(<CaseDetail caseId={c.id} />)}
                >
                  <div className="item-main">
                    <div className="avatar">
                      <i className="fas fa-folder-open" />
                    </div>
                    <div>
                      <div className="row-title">{caseName(c, lang) || '-'}</div>
                      <div className="sub">
                        {c.caseNumber || '-'} ·{' '}
                        {client ? clientDisplayName(client, lang) : '-'}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </Section>
        )}

        {taskMatches.length > 0 && (
          <Section title={`${tasksHead} (${taskMatches.length})`} icon="fa-list-check">
            {taskMatches.map((t) => (
              <div key={t.id} className="list-item">
                <div className="item-main">
                  <div className="avatar">
                    <i className="fas fa-list-check" />
                  </div>
                  <div>
                    <div className="row-title">{t.title || '-'}</div>
                    <div className="sub">
                      {t.dueDate || ''} · {t.status} · {t.priority}
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </Section>
        )}

        {eventMatches.length > 0 && (
          <Section title={`${eventsHead} (${eventMatches.length})`} icon="fa-calendar-days">
            {eventMatches.map((e) => (
              <div
                key={e.id}
                className="list-item"
                style={{ cursor: 'pointer' }}
                onClick={() =>
                  modalStack.open(<CalendarEventDetail source="event" id={e.id} />)
                }
              >
                <div className="item-main">
                  <div className="avatar">
                    <i className="fas fa-calendar-check" />
                  </div>
                  <div data-postponed={e.postponed ? '1' : undefined}>
                    <div className="row-title">
                      {reminderDisplayTitle(lang === 'ar' ? e.titleAr || e.title : e.title || e.titleAr)}
                      {eventWho(e) ? ' · ' + eventWho(e) : ''}
                    </div>
                    <div className="sub" style={{ color: '#dc2626', fontWeight: 800 }}>{eventWhen(e.dateTime)}</div>
                  </div>
                </div>
              </div>
            ))}
          </Section>
        )}

        {docMatches.length > 0 && (
          <Section title={`${docsHead} (${docMatches.length})`} icon="fa-file-lines">
            {docMatches.map((d) => (
              <div key={d.id} className="list-item">
                <div className="item-main">
                  <div className="avatar">
                    <i className="fas fa-file-lines" />
                  </div>
                  <div>
                    <div className="row-title">{d.title || d.fileName || '-'}</div>
                    <div className="sub">{d.relativePath || ''}</div>
                  </div>
                </div>
              </div>
            ))}
          </Section>
        )}
        </div>
        {/* /global-search-scroll-body */}
      </div>
    </section>
  );
}

function Section({
  title,
  icon,
  children,
}: {
  title: string;
  icon: string;
  children: React.ReactNode;
}) {
  return (
    <div style={{ marginTop: 18 }}>
      <h3 style={{ display: 'flex', alignItems: 'center', gap: 8, margin: '12px 0' }}>
        <i className={'fas ' + icon} />
        {title}
      </h3>
      <div className="list">{children}</div>
    </div>
  );
}
