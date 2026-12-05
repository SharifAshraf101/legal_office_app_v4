'use client';

// A ranked list of horizontal bars for a figure split by a category that is NOT time (cost by
// model, cost by operation). Labels sit on the inline-start side in the interface language; the
// bar itself is left-to-right in every language, like the shared charts — a numeric scale keeps
// its orientation. A null value has no bar and says why; it is never drawn as 0.
// The list is a real table for assistive technology (role="table").

import type { ReactNode } from 'react';
import { Dash, cx } from '../ui';

export interface RankBarItem {
  id: string;
  label: ReactNode;
  value: number | null;
  /** the amount covers only part of the usage */
  partial?: boolean;
}

export function RankBars({
  title,
  items,
  formatValue,
  valueHeader,
  labelHeader,
  nullText,
  emptyText,
  note,
  alt,
}: {
  title: string;
  items: RankBarItem[];
  formatValue: (n: number) => string;
  valueHeader: string;
  labelHeader: string;
  nullText: string;
  emptyText: string;
  note?: ReactNode;
  /** gold bars instead of navy */
  alt?: boolean;
}) {
  const max = Math.max(0, ...items.map((i) => i.value ?? 0));
  return (
    <figure className="sa-ai-bars">
      <figcaption className="sa-ai-bars-title">{title}</figcaption>
      {items.length === 0 ? (
        <div className="sa-state sa-state-compact">
          <p className="sa-state-text">{emptyText}</p>
        </div>
      ) : (
        <div className="sa-ai-bars-list" role="table" aria-label={title}>
          <div className="sa-sr-only" role="row">
            <span role="columnheader">{labelHeader}</span>
            <span role="columnheader">{valueHeader}</span>
          </div>
          {items.map((item) => (
            <div key={item.id} className="sa-ai-bars-row" role="row">
              <span className="sa-ai-bars-label" role="rowheader">
                {item.label}
              </span>
              {/* dir="ltr": the scale never mirrors */}
              <span className="sa-ai-bars-track" dir="ltr" aria-hidden="true">
                {item.value !== null && max > 0 && (
                  <span
                    className={cx('sa-ai-bars-fill', alt && 'sa-ai-bars-fill-alt')}
                    style={{ ['--sa-ai-w' as string]: `${(item.value / max) * 100}%` }}
                  />
                )}
              </span>
              <span className="sa-ai-bars-value" role="cell">
                {item.value === null ? (
                  <Dash reason={nullText} />
                ) : (
                  <bdi dir="ltr">
                    {formatValue(item.value)}
                    {item.partial ? '+' : ''}
                  </bdi>
                )}
              </span>
            </div>
          ))}
        </div>
      )}
      {note && <div className="sa-ai-bars-note">{note}</div>}
    </figure>
  );
}
