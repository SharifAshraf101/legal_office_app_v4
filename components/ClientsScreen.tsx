'use client';

import { officeMarkup } from '@/lib/contentClass';
import { useMemo, useState } from 'react';
import { useAppState } from '@/hooks/useAppState';
import { useModalStack } from '@/hooks/useModalStack';
import { useT } from '@/hooks/useT';
import { pick } from '@/lib/translations';
import { clientCaseCounts, clientSearchText } from '@/lib/clients';
import { ClientDetail } from './ClientDetail';
import { ClientContextMenu, hasFineMouse } from './ClientContextMenu';
import { MainScreenBackButton } from './MainScreenBackButton';

/**
 * Port of renderContacts (line 3899) + filterClientsScreen (line 4612) +
 * the row click handler that opens showClient (line 4224).
 *
 * Source markup:
 *   <section class="panel clients-screen-panel">
 *     <div class="panel-body clients-panel-body">
 *       <div class="case-search-wrap"> label + input + meta </div>
 *       <div class="clients-scroll-list" id="clientsListWrap">
 *         <table class="table clients-table"> ... </table>
 *       </div>
 *     </div>
 *   </section>
 *
 * The source uses an `<input>` whose value lives in the DOM and is read by
 * filterClientsScreen() on each keystroke. We keep the search as React state
 * for natural reactivity; the visible behavior is identical.
 */
export function ClientsScreen() {
  const { state } = useAppState();
  const { lang } = useT();
  const modalStack = useModalStack();
  const [query, setQuery] = useState('');
  // Minimal design only: which clients the list shows (all / with an active case / without one).
  const [scope, setScope] = useState<'all' | 'active' | 'inactive'>('all');

  const placeholder =
    pick(lang, 'חיפוש לפי שם לקוח, תעודת זהות או מספר טלפון', 'بحث بحسب اسم الموكل، رقم الهوية أو الهاتف', 'Search by client name, ID number or phone number');
  const hint =
    pick(lang, 'ניתן לחפש גם לפי פרטים שאינם מוצגים ברשימה.', 'يمكن البحث حسب التفاصيل غير الظاهرة في القائمة.', 'You can also search by details that are not shown in the list.');
  const searchLabel = pick(lang, 'חיפוש בלקוחות', 'بحث عن الموكلين', 'Search clients');

  // Source clientList uses clients (unfiltered) by default. filterClientsScreen
  // narrows by clientSearchText match. We combine those two steps here.
  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return state.clients;
    return state.clients.filter((c) =>
      clientSearchText(c).toLowerCase().includes(q),
    );
  }, [state.clients, query]);

  const numberHead = pick(lang, 'מספר לקוח', 'رقم الموكل', 'Client number');
  const clientHead = pick(lang, 'שם לקוח', 'اسم الموكل', 'Client name');
  const phoneHead = pick(lang, 'טלפון', 'الهاتف', 'Phone');
  const activeHead = pick(lang, 'תיקים פעילים', 'ملفات نشطة', 'Active cases');
  const closedHead = pick(lang, 'תיקים סגורים', 'ملفات مغلقة', 'Closed cases');
  const idLabel = pick(lang, 'תעודת זהות', 'رقم الهوية', 'ID number');

  const openClient = (id: string) => {
    modalStack.open(<ClientDetail clientId={id} />);
  };

  // Right-click on a client (desktop mouse): edit details, balance, open cases.
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);

  // Office-wide figures for the Classic header — the same counting rule as
  // each row's counts (clientCaseCounts: 'active' vs 'inactive'/'closed').
  const totals = useMemo(() => {
    let open = 0;
    let closed = 0;
    for (const c of state.casesArr) {
      if (c.status === 'active') open++;
      else if (c.status === 'inactive' || c.status === 'closed') closed++;
    }
    const activeIds = new Set(state.casesArr.filter((c) => c.status === 'active').map((c) => c.clientId));
    const activeClients = state.clients.filter((c) => activeIds.has(c.id)).length;
    return { total: state.clients.length, open, closed, activeClients, inactiveClients: state.clients.length - activeClients };
  }, [state.casesArr, state.clients]);

  const onRowMenu = (e: React.MouseEvent, id: string) => {
    // A phone's long-press keeps its usual behaviour.
    if (!hasFineMouse()) return;
    e.preventDefault();
    setMenu({ id, x: e.clientX, y: e.clientY });
  };

  // "Minimal Design": the same data and the same actions in the office's light
  // layout — heading with three figures (each also narrows the list), a search
  // field beside a scope chooser, and one white table whose last column opens
  // the menu a right-click opens. "kq-" classes, styled in globals.css.
  if (state.homeStyle === 'minimalist') {
    const ar = lang === 'ar';
    const M = {
      h: pick(lang, 'לקוחות', 'الموكلون', 'Clients'),
      sub: pick(lang, 'רשימת לקוחות המשרד וניהול פרטיהם', 'قائمة موكلي المكتب وإدارة بياناتهم', "The office's clients and their details"),
      ph: pick(lang, 'חיפוש לקוח, ת.ז., טלפון או כל פרט אחר...', 'ابحث عن موكل، رقم هوية، هاتف أو أي معلومة...', 'Search a client, ID number, phone or any other detail...'),
      id: pick(lang, 'ת.ז.', 'ت. هوية', 'ID'),
      empty: pick(lang, 'אין לקוחות התואמים לחיפוש', 'لا يوجد موكلون مطابقون للبحث', 'No clients match the search'),
      total: pick(lang, 'סך הלקוחות', 'إجمالي الموكلين', 'Total clients'),
      on: pick(lang, 'לקוחות פעילים', 'موكلون نشطون', 'Active clients'),
      off: pick(lang, 'לקוחות לא פעילים', 'موكلون غير نشطين', 'Inactive clients'),
      all: pick(lang, 'כל הלקוחות', 'جميع الموكلين', 'All clients'),
      scope: pick(lang, 'אילו לקוחות להציג', 'أي الموكلين يُعرض', 'Which clients to show'),
      num: pick(lang, "מס' לקוח", 'رقم الموكل', 'Client no.'),
      actions: pick(lang, 'פעולות', 'إجراءات', 'Actions'),
    };
    const activeIds = new Set(state.casesArr.filter((c) => c.status === 'active').map((c) => c.clientId));
    const shown = scope === 'all' ? filtered : filtered.filter((c) => activeIds.has(c.id) === (scope === 'active'));
    const initials = (name: string) =>
      String(name || '')
        .trim()
        .split(/\s+/)
        .slice(0, 2)
        .map((w) => Array.from(w)[0] || '')
        .join('');
    const tone = (id: string) => {
      let h = 0;
      for (const ch of id) h = (h * 31 + ch.charCodeAt(0)) % 997;
      return h % 6;
    };
    const tiles = [
      { k: 'total', icon: 'kq-i-card', label: M.total, v: totals.total, to: 'all' as const },
      { k: 'on', icon: 'kq-i-users', label: M.on, v: totals.activeClients, to: 'active' as const },
      { k: 'off', icon: 'kq-i-userx', label: M.off, v: totals.inactiveClients, to: 'inactive' as const },
    ];
    return (
      <section className="kq-root">
        <header className="kq-head">
          <div className="kq-title">
            <span className="kq-title-sym" aria-hidden>
              <i className="kq-i kq-i-users" />
            </span>
            <div className="kq-title-text">
              <h2 className="kq-h">{M.h}</h2>
              <p className="kq-sub">{M.sub}</p>
            </div>
          </div>
          <div className="kq-stats">
            {tiles.map((t) => (
              <button
                key={t.k}
                type="button"
                className={'kq-stat kq-s-' + t.k + (scope === t.to ? ' kq-stat-on' : '')}
                aria-pressed={scope === t.to}
                onClick={() => setScope(t.to)}
              >
                <i className={'kq-i ' + t.icon} aria-hidden />
                <span className="kq-stat-text">
                  <b>{t.v}</b>
                  <small>{t.label}</small>
                </span>
              </button>
            ))}
          </div>
        </header>
        <div className="kq-bar">
          <label className="kq-search">
            <i className="kq-i kq-i-search" aria-hidden />
            <input
              id="clientsSearchInput"
              type="search"
              autoComplete="off"
              aria-label={searchLabel}
              placeholder={M.ph}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </label>
          <select className="kq-scope" aria-label={M.scope} value={scope} onChange={(e) => setScope(e.target.value as typeof scope)}>
            <option value="all">{M.all}</option>
            <option value="active">{M.on}</option>
            <option value="inactive">{M.off}</option>
          </select>
          <MainScreenBackButton />
        </div>
        <div className="kq-frame">
          <div className="kq-cols" aria-hidden>
            <span>{M.num}</span>
            <span>
              <i className="kq-i kq-i-user" />
              {clientHead}
            </span>
            <span>
              <i className="kq-i kq-i-phone" />
              {phoneHead}
            </span>
            <span>
              <i className="kq-i kq-i-case" />
              {activeHead}
            </span>
            <span>
              <i className="kq-i kq-i-archive" />
              {closedHead}
            </span>
            <span>{M.actions}</span>
          </div>
          <div className="kq-list" id="clientsListWrap">
            {shown.length === 0 && <div className="kq-none">{M.empty}</div>}
            {shown.map((c) => {
              const displayName = ar ? c.nameAr || c.name : c.name;
              const otherRaw = String((ar ? c.name : c.nameAr) || '').trim();
              const otherName = otherRaw && otherRaw !== String(displayName || '').trim() ? otherRaw : '';
              const counts = clientCaseCounts(c.id, state.casesArr);
              return (
                <div
                  key={c.id}
                  className="kq-line"
                  role="button"
                  tabIndex={0}
                  data-id={c.id}
                  onClick={() => openClient(c.id)}
                  onKeyDown={(e) => {
                    if (e.target !== e.currentTarget) return;
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      openClient(c.id);
                    }
                  }}
                  onContextMenu={(e) => onRowMenu(e, c.id)}
                >
                  <span className="kq-num" dir="ltr">{c.id}</span>
                  <span className="kq-name">
                    <span className={'kq-ini kq-ini-' + tone(c.id)} aria-hidden>
                      {initials(displayName || '')}
                    </span>
                    <span className="kq-name-text">
                      <b>{displayName}</b>
                      <small>
                        {M.id}: <bdi>{c.idNumber || '-'}</bdi>
                      </small>
                    </span>
                    {/* The client's name in the other language, toward the phone column. */}
                    {otherName && (
                      <span className="kq-other" lang={ar ? 'he' : 'ar'} dir="rtl">
                        {otherName}
                      </span>
                    )}
                  </span>
                  <span className="kq-tel">
                    <i className="kq-i kq-i-phone" aria-hidden />
                    <bdi dir="ltr">{c.phone || '-'}</bdi>
                  </span>
                  <span className="kq-n" data-label={activeHead}>
                    <span className="kq-pill kq-on">{counts.active}</span>
                  </span>
                  <span className="kq-n" data-label={closedHead}>
                    <span className="kq-pill kq-off">{counts.closed}</span>
                  </span>
                  <span className="kq-act">
                    <button
                      type="button"
                      className="kq-more"
                      aria-label={M.actions}
                      title={M.actions}
                      onClick={(e) => {
                        // The same menu a right-click on the row opens.
                        e.stopPropagation();
                        const r = e.currentTarget.getBoundingClientRect();
                        setMenu({ id: c.id, x: r.left, y: r.bottom + 4 });
                      }}
                    >
                      <i className="kq-i kq-i-more" aria-hidden />
                    </button>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
        {menu && (
          <ClientContextMenu clientId={menu.id} x={menu.x} y={menu.y} onClose={() => setMenu(null)} />
        )}
      </section>
    );
  }

  // "Classic Design" (Settings → home style = classic): the same search, rows,
  // click and right-click handlers, laid out in the dark navy + gold look.
  // "Modern Design" reuses this layout in a light shell (.kx-modern), without the figure tiles.
  if (officeMarkup(state.homeStyle)) {
    const modern = state.homeStyle !== 'classic';
    const ar = lang === 'ar';
    const L = {
      h: pick(lang, 'לקוחות', 'الموكلون', 'Clients'),
      sub: modern
        ? pick(lang, 'הצגה וניהול של פרטי הלקוחות והקשר שלהם לתיקים', 'عرض وإدارة بيانات الموكلين وعلاقتهم بالملفات والقضايا', 'View and manage the clients\' details and their link to cases')
        : pick(lang, 'ניהול פרטי הלקוחות, תיקים ומצב ההתקשרות', 'إدارة بيانات الموكلين وملفاتهم وحالة التعاقد', 'Manage the clients\' details, cases and engagement status'),
      ph: pick(lang, 'חיפוש לפי שם לקוח, תעודת זהות, מספר טלפון או כל פרט אחר...', 'البحث حسب اسم الموكل، رقم الهوية، رقم الهاتف أو أي معلومة...', 'Search by client name, ID number, phone number or any other detail...'),
      id: pick(lang, 'ת.ז.', 'ت. هوية', 'ID'),
      empty: pick(lang, 'אין לקוחות התואמים לחיפוש', 'لا يوجد موكلون مطابقون للبحث', 'No clients match the search'),
    };
    const stats = [
      { k: 'total', fa: 'fa-users', label: pick(lang, 'סה"כ לקוחות', 'إجمالي الموكلين', 'Total clients'), v: totals.total },
      { k: 'closed', fa: 'fa-folder-open', label: pick(lang, 'תיקים סגורים', 'ملفات مغلقة', 'Closed cases'), v: totals.closed },
      { k: 'open', fa: 'fa-phone', label: pick(lang, 'תיקים פתוחים', 'ملفات مفتوحة', 'Open cases'), v: totals.open },
      { k: 'on', fa: 'fa-users', label: pick(lang, 'לקוחות פעילים', 'موكلون نشطون', 'Active clients'), v: totals.activeClients },
      { k: 'off', fa: 'fa-user-xmark', label: pick(lang, 'לקוחות לא פעילים', 'موكلون غير نشطين', 'Inactive clients'), v: totals.inactiveClients },
    ];
    return (
      <section className={modern ? 'kx-root kx-modern' : 'kx-root'}>
        <MainScreenBackButton />
        <div className="kx-art" aria-hidden>
          <img src={modern ? '/classic/modern-clients-art.png' : '/classic/clients-art-2.jpg'} alt="" />
        </div>
        <header className="kx-hero">
          <span className="kx-hero-fa" aria-hidden>
            <i className="fas fa-users" />
          </span>
          <div className="kx-hero-text">
            <h2 className="kx-h">{L.h}</h2>
            {!modern && <span className="kx-rule" aria-hidden />}
            <p className="kx-sub">{L.sub}</p>
          </div>
        </header>
        <label className="kx-search">
          <i className="fas fa-magnifying-glass" aria-hidden />
          <input
            id="clientsSearchInput"
            type="search"
            autoComplete="off"
            aria-label={searchLabel}
            placeholder={L.ph}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </label>
        {!modern && <div className="kx-stats">
          {stats.map((s) => (
            <div key={s.k} className={'kx-stat kx-t-' + s.k}>
              <i className={'fas ' + s.fa} aria-hidden />
              <span className="kx-stat-text">
                <span className="kx-stat-lbl">{s.label}</span>
                <b>{s.v}</b>
              </span>
            </div>
          ))}
        </div>}
        <div className="kx-frame">
          <div className="kx-cols" aria-hidden>
            <span>{numberHead}</span>
            <span>{clientHead}</span>
            <span>{phoneHead}</span>
            <span>{activeHead}</span>
            <span>{closedHead}</span>
          </div>
          <div className="kx-list" id="clientsListWrap">
            {filtered.length === 0 && <div className="kx-none">{L.empty}</div>}
            {filtered.map((c) => {
              const displayName = ar ? c.nameAr || c.name : c.name;
              const otherRaw = String((ar ? c.name : c.nameAr) || '').trim();
              const otherName = otherRaw && otherRaw !== String(displayName || '').trim() ? otherRaw : '';
              const counts = clientCaseCounts(c.id, state.casesArr);
              return (
                <div
                  key={c.id}
                  className="kx-line"
                  role="button"
                  tabIndex={0}
                  data-id={c.id}
                  onClick={() => openClient(c.id)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault();
                      openClient(c.id);
                    }
                  }}
                  onContextMenu={(e) => onRowMenu(e, c.id)}
                >
                  <span className="kx-c kx-c-num" dir="ltr">{c.id}</span>
                  <span
                    className="kx-c kx-c-name"
                    style={{ flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', columnGap: 18 }}
                  >
                    <span style={{ display: 'flex', flexDirection: 'column', minWidth: 0 }}>
                      <b>{displayName}</b>
                      <small>
                        {L.id}: <bdi>{c.idNumber || '-'}</bdi>
                      </small>
                    </span>
                    {/* The client's name in the other language (Arabic beside the
                     *  Hebrew, Hebrew beside the Arabic), toward the phone column. */}
                    {otherName && (
                      <b lang={ar ? 'he' : 'ar'} dir="rtl" style={{ minWidth: 0, fontWeight: 700 }}>
                        {otherName}
                      </b>
                    )}
                  </span>
                  <span className="kx-c kx-c-tel">
                    <i className="fas fa-phone" aria-hidden />
                    <bdi dir="ltr">{c.phone || '-'}</bdi>
                  </span>
                  <span className="kx-c kx-c-n" data-label={activeHead}>
                    <span className="kx-n kx-n-on">{counts.active}</span>
                  </span>
                  <span className="kx-c kx-c-n" data-label={closedHead}>
                    <span className="kx-n kx-n-off">{counts.closed}</span>
                  </span>
                </div>
              );
            })}
          </div>
        </div>
        {menu && (
          <ClientContextMenu clientId={menu.id} x={menu.x} y={menu.y} onClose={() => setMenu(null)} />
        )}
      </section>
    );
  }

  return (
    <section className="panel clients-screen-panel clients-v2-fluid">
      <MainScreenBackButton />
      <div className="panel-body clients-panel-body">
        <div className="case-search-wrap">
          <label>{searchLabel}</label>
          <input
            id="clientsSearchInput"
            className="case-search-input"
            type="search"
            autoComplete="off"
            placeholder={placeholder}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
          <div className="case-search-meta" id="clientsSearchMeta">
            {hint}
          </div>
        </div>

        <div className="clients-scroll-list" id="clientsListWrap">
          <table className="table clients-table">
            <thead>
              <tr>
                <th>{numberHead}</th>
                <th>{clientHead}</th>
                <th>{phoneHead}</th>
                <th>{activeHead}</th>
                <th>{closedHead}</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((c) => {
                const displayName = lang === 'ar' ? c.nameAr || c.name : c.name;
                const counts = clientCaseCounts(c.id, state.casesArr);
                return (
                  <tr
                    key={c.id}
                    className="client-row"
                    data-id={c.id}
                    onClick={() => openClient(c.id)}
                    onContextMenu={(e) => {
                      // A phone's long-press keeps its usual behaviour.
                      if (!hasFineMouse()) return;
                      e.preventDefault();
                      setMenu({ id: c.id, x: e.clientX, y: e.clientY });
                    }}
                  >
                    <td data-col="number" data-label={numberHead}>
                      <span className="client-code" dir="ltr">
                        {c.id}
                      </span>
                    </td>
                    <td data-col="client">
                      <div className="row-title">{displayName}</div>
                      <div className="sub">
                        {idLabel}: {c.idNumber || '-'}
                      </div>
                    </td>
                    <td data-col="phone" data-label={phoneHead}>{c.phone || '-'}</td>
                    <td data-col="active" data-label={activeHead}>
                      <span className="status active">{counts.active}</span>
                    </td>
                    <td data-col="closed" data-label={closedHead}>
                      <span className="status inactive">{counts.closed}</span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      {menu && (
        <ClientContextMenu
          clientId={menu.id}
          x={menu.x}
          y={menu.y}
          onClose={() => setMenu(null)}
        />
      )}
    </section>
  );
}
