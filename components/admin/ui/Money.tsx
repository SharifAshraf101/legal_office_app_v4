'use client';

// An amount of money, or an honest dash when there is none.
//
// The API's units, never converted by the page: ILS = agorot (integer), USD = dollars.
//   <Money ils={office.billing.price_amount} />                     ₪699
//   <Money usd={row.cost_usd} reason={t.missing.unpriced} />         $1.23   |  — לא הוזן מחיר למודל
//   <Money ils={row.cost_ils} basis="estimated" reason={t.missing.fx} />   ≈ ₪4.50 [משוער]
//   <Money usd={row.cost_usd} partial={row.unpriced} />             $1.23+  (a lower bound; tooltip says why)
//   <Money minor={p.amount} currency={p.currency} />                 any currency, minor units
//
// Props
//   ils | usd | minor(+currency)   exactly one; null / undefined -> dash
//   reason      why the value is missing (shown beside the dash; `quiet` moves it to the tooltip)
//   basis       'estimated' | 'allocated' | 'measured' -> a small tag after the amount ('estimated' also adds ≈)
//   hideBasisTag  keep the ≈ but no tag (inside dense tables whose header already says "estimated")
//   partial     the amount covers only part of the usage (shown as "+", explained in the tooltip)
//   digits      decimals for USD (default 2)
//
// <BasisTag basis="allocated" /> is the tag alone, for headers and legends.

import { useAdmin } from '../AdminContext';
import { Dash } from './Tech';
import { cx } from './util';

export type Basis = 'measured' | 'estimated' | 'allocated';

export function BasisTag({ basis }: { basis: Basis }) {
  const { t } = useAdmin();
  const help = { measured: t.basis.measuredHelp, estimated: t.basis.estimatedHelp, allocated: t.basis.allocatedHelp };
  return (
    <span className={cx('sa-basis', `sa-basis-${basis}`)} title={help[basis]}>
      {t.basis[basis]}
    </span>
  );
}

export function Money({
  ils,
  usd,
  minor,
  currency = 'ILS',
  reason,
  quiet,
  basis,
  hideBasisTag,
  partial,
  digits = 2,
  className,
}: {
  ils?: number | null;
  usd?: number | null;
  minor?: number | null;
  currency?: string;
  reason?: string;
  quiet?: boolean;
  basis?: Basis;
  hideBasisTag?: boolean;
  partial?: boolean;
  digits?: number;
  className?: string;
}) {
  const { fmt, t } = useAdmin();
  let text: string | null = null;
  if (typeof ils === 'number') text = fmt.ils(ils);
  else if (typeof usd === 'number') text = fmt.usd(usd, digits);
  else if (typeof minor === 'number') text = fmt.money(minor, currency);
  if (text === null) return <Dash reason={reason} quiet={quiet} />;
  return (
    <span className={cx('sa-money-wrap', className)}>
      <bdi dir="ltr" className="sa-money" title={partial ? t.missing.partial : undefined}>
        {basis === 'estimated' ? '≈ ' : ''}
        {text}
        {partial ? '+' : ''}
      </bdi>
      {partial && <span className="sa-sr-only"> {t.missing.partial}</span>}
      {basis && !hideBasisTag && <BasisTag basis={basis} />}
    </span>
  );
}
