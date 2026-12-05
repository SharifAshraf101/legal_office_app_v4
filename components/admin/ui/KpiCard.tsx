'use client';

// One key figure.
//
//   <KpiCard label={tx.kpiCollected} icon="fa-shekel-sign"
//            value={<Money ils={d.revenue.collected} />}
//            delta={{ current: d.revenue.collected, previous: d.revenue.collected_previous, goodWhen: 'up',
//                     previousText: fmt.ils(d.revenue.collected_previous) }}
//            sub={tx.paymentsCount(fmt.count(d.revenue.payments_count))} />
//   <div className="sa-kpi-grid"> … cards … </div>      // the responsive grid
//
// Props
//   label     what the figure is
//   value     the figure (a node: <Money>, a formatted count, a <Dash reason>)
//   icon      Font Awesome name (decorative)
//   sub       a second line: a breakdown, the ILS conversion, a note
//   basis     'estimated' | 'allocated' | 'measured' -> tag beside the label
//   delta     change against the previous period — only where the API gives a previous figure.
//             { current, previous, goodWhen?: 'up' | 'down', previousText? }.
//             A percentage is shown only when both are numbers and previous > 0; otherwise the card says
//             there is nothing to compare with. `goodWhen` colours the change (omit for neutral).
//   tone      'warning' | 'danger' | 'success' -> a coloured edge, for a figure that needs attention
//   onClick   makes the card a button (drill down)
//   loading   placeholder instead of the value

import type { ReactNode } from 'react';
import { useAdmin } from '../AdminContext';
import { BasisTag, type Basis } from './Money';
import { cx, Icon } from './util';

export interface KpiDelta {
  current: number | null;
  previous: number | null;
  goodWhen?: 'up' | 'down';
  /** the previous figure, formatted — shown in the tooltip */
  previousText?: string;
}

export function KpiCard({
  label,
  value,
  icon,
  sub,
  basis,
  delta,
  tone,
  onClick,
  loading,
}: {
  label: string;
  value: ReactNode;
  icon?: string;
  sub?: ReactNode;
  basis?: Basis;
  delta?: KpiDelta;
  tone?: 'warning' | 'danger' | 'success';
  onClick?: () => void;
  loading?: boolean;
}) {
  const { t, fmt } = useAdmin();

  let deltaNode: ReactNode = null;
  if (delta && !loading) {
    const { current, previous, goodWhen, previousText } = delta;
    const title = previousText ? t.delta.previous(previousText) : undefined;
    if (current === null || previous === null || (previous === 0 && current !== 0) || previous < 0) {
      deltaNode = (
        <span className="sa-kpi-delta sa-delta-none" title={title}>
          {t.delta.noPrevious}
        </span>
      );
    } else if (current === previous) {
      deltaNode = (
        <span className="sa-kpi-delta sa-delta-none" title={title}>
          <Icon name="fa-equals" /> {t.delta.same}
        </span>
      );
    } else {
      const change = ((current - previous) / previous) * 100;
      const up = change > 0;
      const good = goodWhen ? (goodWhen === 'up') === up : null;
      const pct = `\u2066${fmt.pct(Math.abs(change), Math.abs(change) < 10 ? 1 : 0)}\u2069`;
      deltaNode = (
        <span
          className={cx('sa-kpi-delta', good === null ? 'sa-delta-none' : good ? 'sa-delta-good' : 'sa-delta-bad')}
          title={title}
        >
          <Icon name={up ? 'fa-arrow-trend-up' : 'fa-arrow-trend-down'} /> {up ? t.delta.up(pct) : t.delta.down(pct)}
          <span className="sa-kpi-delta-vs"> {t.delta.vsPrevious}</span>
        </span>
      );
    }
  }

  const body = (
    <>
      <span className="sa-kpi-head">
        {icon && <Icon name={icon} className="sa-kpi-icon" />}
        <span className="sa-kpi-label">{label}</span>
        {basis && <BasisTag basis={basis} />}
      </span>
      <span className="sa-kpi-value">{loading ? <span className="sa-skel sa-skel-value" /> : value}</span>
      {sub && !loading && <span className="sa-kpi-sub">{sub}</span>}
      {deltaNode}
    </>
  );

  const className = cx('sa-kpi', tone && `sa-kpi-${tone}`, onClick && 'sa-kpi-click');
  return onClick ? (
    <button type="button" className={className} onClick={onClick}>
      {body}
    </button>
  ) : (
    <div className={className}>{body}</div>
  );
}
