'use client';

// The three states every data view has besides "data".
//
// <EmptyState icon="fa-inbox" title={tx.noOffices} text={tx.noOfficesHint} action={<button …/>} />
//     title is required; `compact` for use inside a card or table.
// <LoadingSkeleton variant="table" rows={8} />
//     variant: 'table' (rows of bars) | 'cards' (count KPI placeholders) | 'text' (rows of lines) | 'chart'
//     Announces "loading" to screen readers.
// <ErrorState error={error} onRetry={reload} />
//     `error` is whatever was thrown (AdminApiError or anything); it is worded in the interface
//     language. `compact` for use inside a card.

import type { ReactNode } from 'react';
import { useAdmin } from '../AdminContext';
import { cx, Icon } from './util';

export function EmptyState({
  icon = 'fa-inbox',
  title,
  text,
  action,
  compact,
}: {
  icon?: string;
  title: string;
  text?: ReactNode;
  action?: ReactNode;
  compact?: boolean;
}) {
  return (
    <div className={cx('sa-state', compact && 'sa-state-compact')}>
      <Icon name={icon} className="sa-state-icon" />
      <p className="sa-state-title">{title}</p>
      {text && <p className="sa-state-text">{text}</p>}
      {action && <div className="sa-state-action">{action}</div>}
    </div>
  );
}

export function LoadingSkeleton({
  variant = 'text',
  rows = 6,
  count = 4,
}: {
  variant?: 'table' | 'cards' | 'text' | 'chart';
  rows?: number;
  count?: number;
}) {
  const { t } = useAdmin();
  const label = <span className="sa-sr-only">{t.loading}</span>;
  if (variant === 'cards') {
    return (
      <div className="sa-kpi-grid" role="status" aria-busy="true">
        {label}
        {Array.from({ length: count }, (_, i) => (
          <div key={i} className="sa-kpi">
            <span className="sa-skel sa-skel-line" style={{ width: '55%' }} />
            <span className="sa-skel sa-skel-value" />
            <span className="sa-skel sa-skel-line" style={{ width: '40%' }} />
          </div>
        ))}
      </div>
    );
  }
  if (variant === 'chart') {
    return (
      <div className="sa-skel-chart" role="status" aria-busy="true">
        {label}
        <span className="sa-skel sa-skel-block" />
      </div>
    );
  }
  return (
    <div className={cx('sa-skel-rows', variant === 'table' && 'sa-skel-table')} role="status" aria-busy="true">
      {label}
      {Array.from({ length: rows }, (_, i) => (
        <span key={i} className="sa-skel sa-skel-line" style={{ width: variant === 'table' ? '100%' : `${90 - ((i * 13) % 40)}%` }} />
      ))}
    </div>
  );
}

export function ErrorState({
  error,
  onRetry,
  compact,
  title,
}: {
  error: unknown;
  onRetry?: () => void;
  compact?: boolean;
  title?: string;
}) {
  const { t, errorText } = useAdmin();
  return (
    <div className={cx('sa-state sa-state-error', compact && 'sa-state-compact')} role="alert">
      <Icon name="fa-triangle-exclamation" className="sa-state-icon" />
      <p className="sa-state-title">{title || t.errorTitle}</p>
      <p className="sa-state-text">{errorText(error)}</p>
      {onRetry && (
        <div className="sa-state-action">
          <button type="button" className="sa-btn" onClick={onRetry}>
            <Icon name="fa-rotate" /> {t.retry}
          </button>
        </div>
      )}
    </div>
  );
}
