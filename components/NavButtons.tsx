'use client';

import { useAppState } from '@/hooks/useAppState';
import { useIsOperatorOffice, useWhatsAppEnabled } from '@/hooks/useIsOperatorOffice';
import { useModalStack } from '@/hooks/useModalStack';
import { useT } from '@/hooks/useT';

/**
 * Shared nav-button list rendered by both the desktop sidebar and the mobile
 * bottom nav. Same FA6 icon set on both surfaces — the previous mobile-only
 * PNG icon path was uneven (some tabs PNG, some FA, with different sizes
 * and colors), so it's been removed. Each tab now has a distinct accent
 * color applied via `.nav-icon-<id>` CSS so the row reads as a colorful
 * but consistent modern strip.
 */

// Minimalist FA6 icons.
const ICONS: Record<string, string> = {
  home: 'fa-house',
  cases: 'fa-folder',
  contacts: 'fa-user-group',
  finance: 'fa-coins',
  documents: 'fa-file-lines',
  tasks: 'fa-circle-check',
  calendar: 'fa-calendar',
  portal: 'fa-comment-dots',
  search: 'fa-magnifying-glass',
  netsync: 'fa-rotate',
  mailinbox: 'fa-envelope-open-text',
  annexes: 'fa-folder-tree',
};

// Same `order` array as source line 3845.
const ORDER = ['home', 'search', 'contacts', 'cases', 'documents', 'calendar', 'tasks', 'finance', 'portal', 'netsync', 'annexes'];

// Tabs offered in the desktop sidebar only. The annexes program is a wide
// drag-and-drop workspace made for a computer screen, "סנכרון נט" shows what a
// desktop browser extension sent, and the phone's bottom bar has no room for
// more buttons.
const DESKTOP_ONLY = new Set(['netsync', 'annexes']);

/** Hebrew/Arabic labels per tab id. Returns a ReactNode so that
 *  long labels (e.g. portal) can carry an explicit `<br>` for a
 *  controlled two-line wrap inside the narrow sidebar button. */
function tabLabel(
  id: string,
  lang: 'he' | 'ar',
  tFn: (k: string) => string,
): React.ReactNode {
  if (id === 'search') return lang === 'ar' ? 'بحث شامل' : 'חיפוש כולל';
  if (id === 'financeDetail') return lang === 'ar' ? 'الأتعاب' : 'שכר טרחה';
  if (id === 'portal') {
    // Two-line render: "שער תקשורת" / "עם לקוחות" (Hebrew),
    // "بوابة تواصل" / "الموكلون" (Arabic) — fits the narrow sidebar
    // button cleanly without overflow.
    return lang === 'ar' ? (
      <>
        بوابة تواصل
        <br />
        الموكلون
      </>
    ) : (
      <>
        שער תקשורת
        <br />
        עם לקוחות
      </>
    );
  }
  if (id === 'documents') return lang === 'ar' ? 'المستندات' : 'מסמכים';
  if (id === 'tasks') return lang === 'ar' ? 'مهام' : 'משימות';
  if (id === 'netsync') return lang === 'ar' ? 'تزامن النت' : 'סנכרון נט';
  if (id === 'mailinbox') return lang === 'ar' ? 'البريد الوارد' : 'דואר נכנס';
  if (id === 'annexes') {
    // Two lines, like the portal label: the narrow sidebar button cuts a
    // single-line label short ("ادارة الملحق…").
    return lang === 'ar' ? (
      <>
        ادارة
        <br />
        الملحقات
      </>
    ) : (
      <>
        ניהול
        <br />
        נספחים
      </>
    );
  }
  return tFn(id);
}

export function NavButtons({ mobile = false }: { mobile?: boolean } = {}) {
  const { state, dispatch } = useAppState();
  const { t, lang } = useT();
  const modalStack = useModalStack();
  // The portal runs on the operator's WhatsApp number — hidden for tenants.
  // The communication tab needs WhatsApp: the operator, or a connected office.
  const waEnabled = useWhatsAppEnabled();
  // "סנכרון נט" reads what the Net HaMishpat extension sent; the extension
  // writes to the operator office only, so only that office gets the button.
  // Every other office has "דואר נכנס" in its place: the documents that reached
  // its own filing address (the operator sees its mail inside "סנכרון נט").
  const isOperator = useIsOperatorOffice();
  const tabs = ORDER.filter((id) => !(mobile && DESKTOP_ONLY.has(id))).map((id) =>
    id === 'netsync' && !isOperator ? 'mailinbox' : id,
  );

  return (
    <>
      {tabs.map((id) => {
        const active =
          state.currentTab === id ||
          (id === 'mailinbox' && state.currentTab === 'netsync') ||
          (id === 'finance' && state.currentTab === 'financeDetail');
        return (
          <button
            key={id}
            type="button"
            className={'nav-btn' + (active ? ' active' : '')}
            data-tab={id}
            onClick={() => {
              // A screen opened on top (case details, calendar entry…) would
              // keep covering the tab that was just chosen, so the choice
              // seemed to do nothing until it was closed by hand.
              modalStack.closeAll();
              dispatch({ type: 'SET_TAB', tab: id === 'mailinbox' ? 'netsync' : id });
            }}
          >
            {/* the sidebar draws its icons from pictures keyed by this class;
                "דואר נכנס" has no picture of its own and shares the sync one */}
            <i className={'fas ' + (ICONS[id] ?? 'fa-circle') + ' nav-icon-' + (id === 'mailinbox' ? 'netsync' : id)} />
            <span>{tabLabel(id, lang, t)}</span>
          </button>
        );
      })}
    </>
  );
}
