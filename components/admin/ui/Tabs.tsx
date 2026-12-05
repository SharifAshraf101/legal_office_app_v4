'use client';

// A tab strip (WAI-ARIA tabs: arrow keys move, Home / End jump; the arrows follow the reading direction).
//
//   <Tabs ariaLabel={tx.tabsAria} idPrefix="office" active={tab} onChange={(id) => nav.set({ tab: id })}
//         tabs={[{ id: 'overview', label: tx.tabOverview }, { id: 'users', label: tx.tabUsers, count: 3 }]} />
//   <TabPanel idPrefix="office" id={tab}> …the active tab's content… </TabPanel>
//
// Tabs  : tabs [{ id, label, icon?, count? }], active, onChange(id), ariaLabel, idPrefix
// TabPanel : wraps the ACTIVE tab's content (render only that one), same idPrefix + the active id.
// Keep the active tab in the URL (nav.params.tab) so a refresh returns to it.

import { useRef, type KeyboardEvent, type ReactNode } from 'react';
import { useAdmin } from '../AdminContext';
import { cx, Icon } from './util';

export interface TabItem {
  id: string;
  label: string;
  icon?: string;
  count?: number | null;
}

export function Tabs({
  tabs,
  active,
  onChange,
  ariaLabel,
  idPrefix,
}: {
  tabs: TabItem[];
  active: string;
  onChange: (id: string) => void;
  ariaLabel: string;
  idPrefix: string;
}) {
  const { dir, fmt } = useAdmin();
  const list = useRef<HTMLDivElement>(null);

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const index = tabs.findIndex((x) => x.id === active);
    const forward = dir === 'rtl' ? 'ArrowLeft' : 'ArrowRight';
    const backward = dir === 'rtl' ? 'ArrowRight' : 'ArrowLeft';
    let next = -1;
    if (e.key === forward) next = (index + 1) % tabs.length;
    else if (e.key === backward) next = (index - 1 + tabs.length) % tabs.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = tabs.length - 1;
    if (next < 0) return;
    e.preventDefault();
    onChange(tabs[next].id);
    list.current?.querySelector<HTMLButtonElement>(`#${idPrefix}-tab-${tabs[next].id}`)?.focus();
  };

  return (
    <div className="sa-tabs" role="tablist" aria-label={ariaLabel} ref={list} onKeyDown={onKeyDown}>
      {tabs.map((tab) => {
        const selected = tab.id === active;
        return (
          <button
            key={tab.id}
            type="button"
            role="tab"
            id={`${idPrefix}-tab-${tab.id}`}
            aria-selected={selected}
            aria-controls={`${idPrefix}-panel-${tab.id}`}
            tabIndex={selected ? 0 : -1}
            className={cx('sa-tab', selected && 'sa-tab-on')}
            onClick={() => onChange(tab.id)}
          >
            {tab.icon && <Icon name={tab.icon} />}
            <span>{tab.label}</span>
            {typeof tab.count === 'number' && <span className="sa-count">{fmt.count(tab.count)}</span>}
          </button>
        );
      })}
    </div>
  );
}

export function TabPanel({ idPrefix, id, children }: { idPrefix: string; id: string; children: ReactNode }) {
  return (
    <div className="sa-tabpanel" role="tabpanel" id={`${idPrefix}-panel-${id}`} aria-labelledby={`${idPrefix}-tab-${id}`}>
      {children}
    </div>
  );
}
