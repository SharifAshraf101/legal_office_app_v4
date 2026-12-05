// Values that must not be reordered by the direction of the page.
//
// <Tech>     a technical value — e-mail, URL, office / user / database id, model id, reference,
//            error code. Always left-to-right and isolated from the sentence around it.
//              <Tech>{office.owner_email}</Tech>
//              <Tech mono>{office.id}</Tech>           // monospace, for ids and codes
//              <Tech mono truncate={10}>{office.data_db_name}</Tech>   // first 10 characters + …, full value in the tooltip
// <Name>     an office's or a person's name — direction decided by its own letters.
//              <Name>{office.name}</Name>
// <Dash>     stands in for a value that does not exist, with the reason.
//              <Dash reason={t.missing.fx} />          // "— לא הוזן שער…" (reason visible)
//              <Dash reason={t.missing.fx} quiet />    // "—" with the reason as tooltip and for screen readers
//
// Tech and Name render a <Dash> themselves when given null / undefined / ''.

import type { ReactNode } from 'react';
import { DASH } from '@/lib/admin/format';
import { cx } from './util';

export function Dash({ reason, quiet }: { reason?: string; quiet?: boolean }) {
  if (!reason) return <span className="sa-dash">{DASH}</span>;
  if (quiet) {
    return (
      <span className="sa-dash" title={reason}>
        {DASH}
        <span className="sa-sr-only"> {reason}</span>
      </span>
    );
  }
  return (
    <span className="sa-dash">
      {DASH} <span className="sa-dash-reason">{reason}</span>
    </span>
  );
}

const isEmpty = (v: ReactNode) => v === null || v === undefined || v === '' || v === false;

export function Tech({
  children,
  mono,
  truncate,
  className,
  empty,
}: {
  children: ReactNode;
  mono?: boolean;
  /** show only the first N characters (string children) */
  truncate?: number;
  className?: string;
  /** reason shown when there is no value */
  empty?: string;
}) {
  if (isEmpty(children)) return <Dash reason={empty} quiet />;
  const text = typeof children === 'string' ? children : null;
  const cut = text !== null && truncate && text.length > truncate;
  return (
    <bdi dir="ltr" className={cx('sa-tech', mono && 'sa-mono', className)} title={cut ? text : undefined}>
      {cut ? `${text.slice(0, truncate)}…` : children}
    </bdi>
  );
}

export function Name({ children, className, empty }: { children: ReactNode; className?: string; empty?: string }) {
  if (isEmpty(children)) return <Dash reason={empty} quiet />;
  return <bdi className={cx('sa-name', className)}>{children}</bdi>;
}
