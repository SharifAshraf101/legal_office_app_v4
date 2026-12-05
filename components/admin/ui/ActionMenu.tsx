'use client';

// A menu of actions behind one button — instead of a row of coloured buttons.
// Routine and sensitive actions are separate groups; a sensitive group is set apart and labelled.
//
//   <ActionMenu label={t.table.rowActions(isolate(office.name))}
//               groups={[
//                 { id: 'main', items: [
//                   { id: 'view', label: tx.view, icon: 'fa-eye', onSelect: () => nav.openOffice(office.id) },
//                   { id: 'pay', label: tx.recordPayment, icon: 'fa-receipt', onSelect: …, disabled: true, hint: tx.whyNot },
//                 ]},
//                 { id: 'sensitive', sensitive: true, items: [
//                   { id: 'suspend', label: tx.suspend, icon: 'fa-ban', danger: true, onSelect: … },
//                 ]},
//               ]} />
//   <ActionMenu variant="button" buttonLabel={tx.sensitiveActions} buttonIcon="fa-shield-halved" … />
//
// Props
//   groups        [{ id, label?, sensitive?, items: [{ id, label, icon?, onSelect, disabled?, hint?, danger? }] }]
//                 Empty groups are dropped; with no items at all the button is not rendered.
//   label         accessible name of the button (required)
//   variant       'icon' (default: a ⋮ button for a table row) | 'button' (text button, needs buttonLabel)
//   buttonLabel, buttonIcon   for variant 'button'
//
// Keyboard: Enter / Space / ArrowDown open; arrows move; Home / End; Escape closes and returns focus;
// Tab closes. Clicking a row's menu does not trigger the row's own click.

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useAdmin } from '../AdminContext';
import { cx, Icon, usePortalHost, useStableId } from './util';

export interface ActionItem {
  id: string;
  label: string;
  icon?: string;
  onSelect: () => void;
  disabled?: boolean;
  /** why it is disabled, or a short explanation (tooltip) */
  hint?: string;
  danger?: boolean;
}

export interface ActionGroup {
  id: string;
  label?: string;
  /** set apart and labelled "sensitive actions" */
  sensitive?: boolean;
  items: ActionItem[];
}

export function ActionMenu({
  groups,
  label,
  variant = 'icon',
  buttonLabel,
  buttonIcon,
}: {
  groups: ActionGroup[];
  label: string;
  variant?: 'icon' | 'button';
  buttonLabel?: string;
  buttonIcon?: string;
}) {
  const { t, dir } = useAdmin();
  const host = usePortalHost();
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState<{ top: number; left: number } | null>(null);
  const button = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLDivElement>(null);
  const menuId = useStableId('sa-menu');
  const shown = groups.map((g) => ({ ...g, items: g.items.filter(Boolean) })).filter((g) => g.items.length > 0);

  const close = useCallback((refocus: boolean) => {
    setOpen(false);
    setPos(null);
    if (refocus) button.current?.focus();
  }, []);

  // Placed from the button's measured rectangle, in viewport coordinates — physical left/top on
  // purpose. The menu opens under the button, its inline-end edge on the button's inline-end edge,
  // and is pulled back inside the window when it would leave it.
  useLayoutEffect(() => {
    if (!open || !button.current || !menu.current) return;
    const b = button.current.getBoundingClientRect();
    const m = menu.current.getBoundingClientRect();
    const margin = 8;
    let left = dir === 'rtl' ? b.left : b.right - m.width;
    left = Math.max(margin, Math.min(left, window.innerWidth - m.width - margin));
    let top = b.bottom + 4;
    if (top + m.height > window.innerHeight - margin) top = Math.max(margin, b.top - m.height - 4);
    setPos({ top, left });
    menu.current.querySelector<HTMLElement>('[role="menuitem"]:not([aria-disabled="true"])')?.focus();
  }, [open, dir]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      const target = e.target as Node;
      if (menu.current?.contains(target) || button.current?.contains(target)) return;
      close(false);
    };
    const onScroll = (e: Event) => {
      if (menu.current?.contains(e.target as Node)) return;
      close(false);
    };
    const onResize = () => close(false);
    document.addEventListener('mousedown', onDown);
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onResize);
    return () => {
      document.removeEventListener('mousedown', onDown);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onResize);
    };
  }, [open, close]);

  if (shown.length === 0) return null;

  const onMenuKey = (e: React.KeyboardEvent) => {
    const items = Array.from(menu.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') || []);
    const index = items.indexOf(document.activeElement as HTMLElement);
    let next = -1;
    if (e.key === 'ArrowDown') next = (index + 1) % items.length;
    else if (e.key === 'ArrowUp') next = (index - 1 + items.length) % items.length;
    else if (e.key === 'Home') next = 0;
    else if (e.key === 'End') next = items.length - 1;
    else if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close(true);
      return;
    } else if (e.key === 'Tab') {
      close(false);
      return;
    }
    if (next >= 0) {
      e.preventDefault();
      items[next]?.focus();
    }
  };

  return (
    <>
      <button
        ref={button}
        type="button"
        className={variant === 'icon' ? 'sa-icon-btn' : 'sa-btn'}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={variant === 'icon' ? label : undefined}
        title={variant === 'icon' ? label : undefined}
        onClick={(e) => {
          e.stopPropagation();
          setOpen((v) => !v);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowDown' && !open) {
            e.preventDefault();
            setOpen(true);
          }
          e.stopPropagation();
        }}
      >
        {variant === 'icon' ? (
          <Icon name="fa-ellipsis-vertical" />
        ) : (
          <>
            {buttonIcon && <Icon name={buttonIcon} />}
            <span>{buttonLabel || label}</span>
            <Icon name="fa-chevron-down" className="sa-btn-caret" />
          </>
        )}
      </button>
      {open &&
        host &&
        createPortal(
          <div
            ref={menu}
            id={menuId}
            className="sa-menu"
            role="menu"
            aria-label={label}
            style={{ top: pos?.top ?? 0, left: pos?.left ?? 0, visibility: pos ? 'visible' : 'hidden' }}
            onKeyDown={onMenuKey}
            onClick={(e) => e.stopPropagation()}
          >
            {shown.map((group) => (
              <div key={group.id} className={cx('sa-menu-group', group.sensitive && 'sa-menu-sensitive')} role="group" aria-label={group.label || (group.sensitive ? t.menu.sensitiveGroup : undefined)}>
                {(group.label || group.sensitive) && (
                  <div className="sa-menu-label">
                    {group.sensitive && <Icon name="fa-shield-halved" />} {group.label || t.menu.sensitiveGroup}
                  </div>
                )}
                {group.items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="menuitem"
                    className={cx('sa-menu-item', item.danger && 'sa-menu-danger')}
                    aria-disabled={item.disabled || undefined}
                    title={item.hint}
                    tabIndex={-1}
                    onClick={() => {
                      if (item.disabled) return;
                      close(true);
                      item.onSelect();
                    }}
                  >
                    <Icon name={item.icon || 'fa-circle'} className={item.icon ? undefined : 'sa-menu-noicon'} />
                    <span>{item.label}</span>
                  </button>
                ))}
              </div>
            ))}
          </div>,
          host,
        )}
    </>
  );
}
