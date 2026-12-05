// A state, said with words AND a shape — never by colour alone.
//
//   <StatusBadge tone="success">{t.account.active}</StatusBadge>
//   <StatusBadge tone="warning" icon="fa-hourglass-half" title={t.accountLabel}>{t.account.pending}</StatusBadge>
//
// Props
//   tone    'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'gold'   (each has its own default icon)
//   icon    a Font Awesome name to replace the default
//   title   tooltip — say WHICH state this is when several badges sit together ("Account status")
//   quiet   outline only, for a secondary badge
//
// For an office's three badges use <OfficeBadges> (components/admin/offices/OfficeBadges.tsx).

import type { ReactNode } from 'react';
import { cx, Icon } from './util';

export type Tone = 'success' | 'warning' | 'danger' | 'info' | 'neutral' | 'gold';

const DEFAULT_ICON: Record<Tone, string> = {
  success: 'fa-circle-check',
  warning: 'fa-triangle-exclamation',
  danger: 'fa-circle-xmark',
  info: 'fa-circle-info',
  neutral: 'fa-circle-minus',
  gold: 'fa-star',
};

export function StatusBadge({
  tone = 'neutral',
  icon,
  title,
  quiet,
  children,
}: {
  tone?: Tone;
  icon?: string;
  title?: string;
  quiet?: boolean;
  children: ReactNode;
}) {
  return (
    <span className={cx('sa-badge', `sa-tone-${tone}`, quiet && 'sa-badge-quiet')} title={title}>
      <Icon name={icon || DEFAULT_ICON[tone]} />
      <span className="sa-badge-text">
        {title && <span className="sa-sr-only">{title}: </span>}
        {children}
      </span>
    </span>
  );
}
