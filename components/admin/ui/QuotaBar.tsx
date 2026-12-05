'use client';

// How much of a monthly budget is used: a bar, the percentage in words, and a state that is
// written out (never colour alone).
//
//   <QuotaBar pct={office.ai_quota_used_pct}
//             detail={t.quota.usedOf(isolateLtr(fmt.usd(used)), isolateLtr(fmt.usd(budget)))}
//             emptyText={t.missing.noBudget} />
//   <QuotaBar pct={row.used_pct} compact />            // inside a table cell: bar + percentage only
//
// Props
//   pct         0–100+ from the API (one decimal); null = there is no budget -> a dash with `emptyText`
//   detail      text under the bar ("$3.20 of $10.00")
//   thresholds  [warn, danger] percentages; default [75, 100]. Pass the setting `quota_thresholds`'
//               first and last values when you have them.
//   compact     one line, no state text (the state is still in the tooltip and for screen readers)
//   emptyText   reason shown with the dash when pct is null (default: "no budget set")

import type { ReactNode } from 'react';
import { useAdmin } from '../AdminContext';
import { Dash } from './Tech';
import { cx, Icon } from './util';

export function QuotaBar({
  pct,
  detail,
  thresholds = [75, 100],
  compact,
  emptyText,
}: {
  pct: number | null;
  detail?: ReactNode;
  thresholds?: [number, number];
  compact?: boolean;
  emptyText?: string;
}) {
  const { t, fmt } = useAdmin();
  if (pct === null) return <Dash reason={emptyText ?? t.missing.noBudget} quiet={compact} />;
  const level = pct >= thresholds[1] ? 'over' : pct >= thresholds[0] ? 'near' : 'ok';
  const stateText = t.quota[level];
  const pctText = fmt.pct(pct);
  return (
    <div className={cx('sa-quota', `sa-quota-${level}`, compact && 'sa-quota-compact')} title={compact ? stateText : undefined}>
      <div
        className="sa-quota-track"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.min(100, Math.round(pct))}
        aria-valuetext={`${t.quota.aria(pctText)} — ${stateText}`}
      >
        <span className="sa-quota-fill" style={{ inlineSize: `${Math.max(0, Math.min(100, pct))}%` }} />
      </div>
      <div className="sa-quota-line">
        <bdi dir="ltr" className="sa-quota-pct">
          {pctText}
        </bdi>
        {!compact && (
          <span className="sa-quota-state">
            <Icon name={level === 'over' ? 'fa-circle-xmark' : level === 'near' ? 'fa-triangle-exclamation' : 'fa-circle-check'} />{' '}
            {stateText}
          </span>
        )}
        {compact && level !== 'ok' && <Icon name={level === 'over' ? 'fa-circle-xmark' : 'fa-triangle-exclamation'} />}
      </div>
      {detail && !compact && <div className="sa-quota-detail">{detail}</div>}
    </div>
  );
}
