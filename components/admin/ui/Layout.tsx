'use client';

// Page furniture shared by every module.
//
// <PageHeader title={t.nav.offices} subtitle={…} onRefresh={reload} refreshing={loading} updatedAt={loadedAt}
//             back={{ label: t.nav.offices, onClick: () => nav.set({ office: null, tab: null }, { push: true }) }}>
//   …actions on the inline-end side (period selector, export button)…
// </PageHeader>
//     onRefresh adds the standard refresh button; updatedAt (ISO) adds "updated 12:04".
//
// <Card title="…" subtitle="…" actions={<button …/>} flush>…</Card>
//     flush = no padding around the body (a table or chart that should touch the card's edges).
//
// <Field label="…" hint="…" error="…">{(id) => <input id={id} className="sa-input" … />}</Field>
//     children is a function that receives the id tying the label to the control.
//
// <Note tone="info | warning | danger" icon="fa-…">text</Note>          an inline remark / help text
//
// <KeyValue items={[{ label: '…', value: <Money …/> }, …]} columns={3} />   label–value grid
//
// Buttons are plain <button> elements with classes:
//   sa-btn (secondary) · sa-btn sa-btn-primary · sa-btn sa-btn-danger · sa-btn sa-btn-ghost (no border)
//   sa-btn-sm (small) · sa-link (a button that looks like a link)
// Form controls: sa-input · sa-select · sa-textarea · sa-check (a <label> wrapping a checkbox + text)
// Grids: sa-kpi-grid · sa-grid-2 · sa-grid-3 · sa-stack (vertical rhythm) · sa-row (wrapping inline row)

import type { ReactNode } from 'react';
import { useAdmin } from '../AdminContext';
import { cx, Icon, useStableId } from './util';

export function PageHeader({
  title,
  subtitle,
  back,
  onRefresh,
  refreshing,
  updatedAt,
  children,
}: {
  title: ReactNode;
  subtitle?: ReactNode;
  back?: { label: string; onClick: () => void };
  onRefresh?: () => void;
  refreshing?: boolean;
  updatedAt?: string | null;
  children?: ReactNode;
}) {
  const { t, fmt } = useAdmin();
  return (
    <header className="sa-page-head">
      <div className="sa-page-head-main">
        {back && (
          <button type="button" className="sa-link sa-page-back" onClick={back.onClick}>
            <Icon name="fa-arrow-left" flip /> {back.label}
          </button>
        )}
        <h1 className="sa-page-title">{title}</h1>
        {subtitle && <div className="sa-page-sub">{subtitle}</div>}
      </div>
      <div className="sa-page-actions">
        {children}
        {updatedAt && (
          <span className="sa-updated" aria-live="off">
            {t.lastUpdated(`\u2066${fmt.time(updatedAt)}\u2069`)}
          </span>
        )}
        {onRefresh && (
          <button type="button" className="sa-btn" onClick={onRefresh} disabled={refreshing} aria-busy={refreshing}>
            <Icon name="fa-rotate" className={refreshing ? 'sa-spin' : undefined} /> {t.refresh}
          </button>
        )}
      </div>
    </header>
  );
}

export function Card({
  title,
  subtitle,
  actions,
  flush,
  className,
  children,
}: {
  title?: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  flush?: boolean;
  className?: string;
  children: ReactNode;
}) {
  return (
    <section className={cx('sa-card', className)}>
      {(title || actions) && (
        <div className="sa-card-head">
          <div className="sa-card-head-text">
            {title && <h2 className="sa-card-title">{title}</h2>}
            {subtitle && <div className="sa-card-sub">{subtitle}</div>}
          </div>
          {actions && <div className="sa-card-actions">{actions}</div>}
        </div>
      )}
      <div className={cx('sa-card-body', flush && 'sa-card-flush')}>{children}</div>
    </section>
  );
}

export function Field({
  label,
  hint,
  error,
  className,
  children,
}: {
  label: string;
  hint?: ReactNode;
  error?: ReactNode;
  className?: string;
  children: (id: string) => ReactNode;
}) {
  const id = useStableId('sa-f');
  return (
    <div className={cx('sa-field', className)}>
      <label className="sa-field-label" htmlFor={id}>
        {label}
      </label>
      {children(id)}
      {hint && <div className="sa-field-hint">{hint}</div>}
      {error && (
        <div className="sa-field-error" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}

export function Note({
  tone = 'info',
  icon,
  children,
}: {
  tone?: 'info' | 'warning' | 'danger';
  icon?: string;
  children: ReactNode;
}) {
  const fallback = tone === 'info' ? 'fa-circle-info' : 'fa-triangle-exclamation';
  return (
    <div className={cx('sa-note', `sa-note-${tone}`)}>
      <Icon name={icon || fallback} />
      <div className="sa-note-text">{children}</div>
    </div>
  );
}

export function KeyValue({
  items,
  columns = 3,
}: {
  items: Array<{ label: string; value: ReactNode; wide?: boolean } | null | false>;
  columns?: 1 | 2 | 3 | 4;
}) {
  return (
    <dl className={cx('sa-kv', `sa-kv-${columns}`)}>
      {items.map((item, i) =>
        item ? (
          <div key={i} className={cx('sa-kv-item', item.wide && 'sa-kv-wide')}>
            <dt>{item.label}</dt>
            <dd>{item.value}</dd>
          </div>
        ) : null,
      )}
    </dl>
  );
}
