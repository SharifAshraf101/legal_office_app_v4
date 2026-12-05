'use client';

// Profitability: GET /api/admin/profitability for a reporting period.
// URL parameters: p, from, to (the period) · show (quick filter) · q (office name).
//
// Revenue is measured (before VAT); the AI cost in shekels, the payment fees, the direct costs and
// the contribution are estimates; allocated costs are an allocation — each is labelled so. A figure
// the API gives as null is a dash with its reason. "Contribution" is never called profit, and the
// margin of an office without revenue is "n/a".

import type { ReactNode } from 'react';
import type { MarginBand, ProfitFigures, ProfitRow, UsageTotals } from '@/lib/admin/api';
import { isolateLtr } from '@/lib/admin/format';
import { profitabilityTexts } from '@/lib/admin/i18n/profitability';
import { periodParams, readPeriod } from '@/lib/admin/period';
import { useLoad } from '@/lib/admin/useLoad';
import { useAdmin, useTexts } from '../AdminContext';
import {
  BasisTag,
  Card,
  Dash,
  DataTable,
  DateRangeSelector,
  EmptyState,
  ErrorState,
  FilterToolbar,
  Icon,
  KpiCard,
  LoadingSkeleton,
  Money,
  Name,
  Note,
  PageHeader,
  StatusBadge,
  Tech,
  type Basis,
  type Column,
  type Tone,
} from '../ui';
import './profitability.css';

const CHIPS = ['all', 'negative', 'paying', 'trial', 'complimentary'] as const;
type ChipId = (typeof CHIPS)[number];
const BAND_TONE: Record<MarginBand, Tone> = { green: 'success', amber: 'gold', orange: 'warning', red: 'danger', na: 'neutral' };
const BAND_ICON: Record<MarginBand, string> = {
  green: 'fa-circle-check',
  amber: 'fa-circle-half-stroke',
  orange: 'fa-triangle-exclamation',
  red: 'fa-circle-xmark',
  na: 'fa-circle-minus',
};

const inChip = (r: ProfitRow, chip: ChipId) => {
  switch (chip) {
    case 'negative':
      return r.contribution !== null && r.contribution < 0;
    case 'trial':
      return r.is_trial;
    case 'complimentary':
      return r.is_complimentary;
    case 'paying':
      return !r.is_trial && !r.is_complimentary && r.revenue > 0;
    default:
      return true;
  }
};

export default function ProfitabilityModule() {
  const { api, nav, t, fmt } = useAdmin();
  const tx = useTexts(profitabilityTexts);
  const period = readPeriod(nav.params);
  const chip: ChipId = CHIPS.includes(nav.params.show as ChipId) ? (nav.params.show as ChipId) : 'all';
  const q = nav.params.q || '';

  const { data: d, error, loading, reload, loadedAt } = useLoad(
    () => api.profitability({ from: period.from, to: period.to }),
    [period.from, period.to],
  );
  // Only for the legend of the bands (the thresholds are a setting); the page works without it.
  const settings = useLoad(() => api.settings(), []);

  const n = (value: number) => isolateLtr(fmt.count(value));

  const header = (
    <PageHeader title={t.nav.profitability} subtitle={tx.subtitle} onRefresh={reload} refreshing={loading} updatedAt={loadedAt}>
      <DateRangeSelector value={period} onChange={(next) => nav.set(periodParams(next))} />
    </PageHeader>
  );

  if (!d) {
    return (
      <div className="sa-stack">
        {header}
        {error ? <ErrorState error={error} onRetry={reload} /> : <LoadingSkeleton variant="cards" count={6} />}
      </div>
    );
  }

  /** Why the figures that need the AI cost in shekels are missing. */
  const whyNull = (f: ProfitFigures) => (f.fx_missing ? t.missing.fx : f.ai_cost_usd === null && f.ai_calls > 0 ? t.missing.unpriced : t.missing.fx);
  const marginCell = (f: ProfitFigures, quiet: boolean) =>
    f.margin_pct !== null ? (
      <bdi dir="ltr" className={f.margin_pct < 0 ? 'sa-text-danger' : undefined}>
        {fmt.pct(f.margin_pct)}
      </bdi>
    ) : f.contribution === null ? (
      <Dash reason={whyNull(f)} quiet={quiet} />
    ) : (
      <span className="sa-muted" title={t.missing.noRevenue}>
        {tx.na}
        {!quiet && <> — {t.missing.noRevenue}</>}
        {quiet && <span className="sa-sr-only"> {t.missing.noRevenue}</span>}
      </span>
    );
  const bandBadge = (band: MarginBand) => (
    <StatusBadge tone={BAND_TONE[band] ?? 'neutral'} icon={BAND_ICON[band]} title={tx.bandLabel}>
      {tx.band[band] ?? band}
    </StatusBadge>
  );

  const totals = d.totals;
  const negative = d.rows.filter((r) => r.contribution !== null && r.contribution < 0).length;
  const unknown = d.rows.filter((r) => r.contribution === null).length;
  const rows = d.rows.filter((r) => inChip(r, chip) && (!q || r.office_name.toLowerCase().includes(q.toLowerCase())));
  const filtered = chip !== 'all' || !!q;
  const anyFxMissing = totals.fx_missing || d.rows.some((r) => r.fx_missing);

  const columns: Column<ProfitRow>[] = [
    {
      id: 'office',
      header: tx.cOffice,
      hideable: false,
      sortable: true,
      sortValue: (r) => r.office_name,
      minWidth: '14rem',
      wrap: true,
      cell: (r) => (
        <span className="sa-cell-2">
          <button type="button" className="sa-link sa-strong" title={tx.openOffice} onClick={() => nav.openOffice(r.tenant_id, 'billing')}>
            <Name>{r.office_name}</Name>
          </button>
          {(r.is_trial || r.is_complimentary || r.archived || r.status === 'suspended' || r.status === 'pending') && (
            <span className="sa-pf-tags">
              {r.is_trial && (
                <StatusBadge tone="info" quiet icon="fa-flask">
                  {tx.tagTrial}
                </StatusBadge>
              )}
              {r.is_complimentary && (
                <StatusBadge tone="gold" quiet icon="fa-gift">
                  {tx.tagComplimentary}
                </StatusBadge>
              )}
              {r.archived && (
                <StatusBadge tone="neutral" quiet icon="fa-box-archive">
                  {tx.tagArchived}
                </StatusBadge>
              )}
              {!r.archived && r.status === 'suspended' && (
                <StatusBadge tone="danger" quiet icon="fa-ban">
                  {tx.tagSuspended}
                </StatusBadge>
              )}
              {!r.archived && r.status === 'pending' && (
                <StatusBadge tone="warning" quiet icon="fa-hourglass-half">
                  {tx.tagPending}
                </StatusBadge>
              )}
            </span>
          )}
        </span>
      ),
      csv: (r) => r.office_name,
    },
    { id: 'id', header: tx.cOfficeId, defaultHidden: true, cell: (r) => <Tech mono>{r.tenant_id}</Tech>, csv: (r) => r.tenant_id },
    {
      id: 'subscription',
      header: tx.cSubscription,
      defaultHidden: true,
      cell: (r) => (t.subscription as Record<string, string>)[r.billing_effective] ?? <Tech>{r.billing_effective}</Tech>,
      csv: (r) => r.billing_effective,
    },
    {
      id: 'revenue',
      header: tx.cRevenue,
      csvHeader: tx.cRevenueCsv,
      numeric: true,
      sortable: true,
      sortDirs: ['desc', 'asc'],
      sortValue: (r) => r.revenue,
      cell: (r) => <Money ils={r.revenue} />,
      csv: (r) => r.revenue / 100,
    },
    { id: 'aiCalls', header: tx.cAiCalls, numeric: true, defaultHidden: true, sortable: true, sortDirs: ['desc', 'asc'], sortValue: (r) => r.ai_calls, cell: (r) => fmt.count(r.ai_calls), csv: (r) => r.ai_calls },
    {
      id: 'aiCost',
      header: tx.cAiCost,
      csvHeader: tx.cAiCostCsv,
      numeric: true,
      sortable: true,
      sortDirs: ['desc', 'asc'],
      sortValue: (r) => r.ai_cost_ils,
      cell: (r) => (
        <span className="sa-cell-2 sa-al-end">
          <Money ils={r.ai_cost_ils} basis="estimated" hideBasisTag partial={r.ai_unpriced} quiet reason={whyNull(r)} />
          {(r.ai_cost_usd !== null || r.ai_calls > 0) && (
            <span className="sa-muted">
              <Money usd={r.ai_cost_usd} partial={r.ai_unpriced} quiet reason={t.missing.unpriced} />
            </span>
          )}
        </span>
      ),
      csv: (r) => (r.ai_cost_ils === null ? null : r.ai_cost_ils / 100),
    },
    { id: 'aiCostUsd', header: tx.cAiCostUsd, numeric: true, defaultHidden: true, cell: (r) => <Money usd={r.ai_cost_usd} partial={r.ai_unpriced} quiet reason={r.ai_calls > 0 ? t.missing.unpriced : undefined} />, csv: (r) => r.ai_cost_usd },
    { id: 'fees', header: tx.cFees, csvHeader: tx.cFeesCsv, numeric: true, cell: (r) => <Money ils={r.payment_fees} basis="estimated" hideBasisTag />, csv: (r) => r.payment_fees / 100 },
    { id: 'allocated', header: tx.cAllocated, csvHeader: tx.cAllocatedCsv, numeric: true, cell: (r) => <Money ils={r.allocated_costs} />, csv: (r) => r.allocated_costs / 100 },
    {
      id: 'direct',
      defaultHidden: true,
      header: tx.cDirect,
      csvHeader: tx.cDirectCsv,
      numeric: true,
      sortable: true,
      sortDirs: ['desc', 'asc'],
      sortValue: (r) => r.total_direct_costs,
      cell: (r) => <Money ils={r.total_direct_costs} basis="estimated" hideBasisTag quiet reason={whyNull(r)} />,
      csv: (r) => (r.total_direct_costs === null ? null : r.total_direct_costs / 100),
    },
    {
      id: 'contribution',
      header: tx.cContribution,
      csvHeader: tx.cContributionCsv,
      numeric: true,
      sortable: true,
      sortValue: (r) => r.contribution,
      cell: (r) => (
        <span className={r.contribution !== null && r.contribution < 0 ? 'sa-text-danger sa-strong' : 'sa-strong'}>
          <Money ils={r.contribution} basis="estimated" hideBasisTag quiet reason={whyNull(r)} />
        </span>
      ),
      csv: (r) => (r.contribution === null ? null : r.contribution / 100),
    },
    {
      id: 'margin',
      header: tx.cMargin,
      csvHeader: tx.cMarginCsv,
      numeric: true,
      sortable: true,
      sortValue: (r) => r.margin_pct,
      cell: (r) => (
        <span className="sa-cell-2 sa-al-end">
          <span>{marginCell(r, true)}</span>
          {r.margin_pct !== null && bandBadge(r.band)}
        </span>
      ),
      csv: (r) => r.margin_pct,
    },
    { id: 'band', header: tx.cBand, defaultHidden: true, cell: (r) => bandBadge(r.band), csv: (r) => r.band },
  ];

  const usageLine = (u: UsageTotals) => (
    <>
      <span>{tx.outsideCalls(n(u.calls))}</span>
      <span>
        <Money usd={u.cost_usd} partial={u.unpriced} reason={u.calls > 0 ? t.missing.unpriced : undefined} />
        {u.cost_usd !== null && (
          <>
            {' · '}
            <Money ils={u.cost_ils} basis="estimated" reason={u.fx_missing ? t.missing.fx : undefined} />
          </>
        )}
      </span>
    </>
  );

  const note = (label: string, basis: Basis | null, body: ReactNode) => (
    <div className="sa-pf-note">
      <div className="sa-pf-note-head">
        <span>{label}</span>
        {basis && <BasisTag basis={basis} />}
      </div>
      <div>{body}</div>
    </div>
  );
  const notes = d.notes;
  const thresholds = settings.data?.settings.margin_thresholds;
  const chipCount: Record<ChipId, number> = {
    all: d.rows.length,
    negative,
    paying: d.rows.filter((r) => inChip(r, 'paying')).length,
    trial: d.rows.filter((r) => r.is_trial).length,
    complimentary: d.rows.filter((r) => r.is_complimentary).length,
  };

  return (
    <div className="sa-stack">
      {header}
      {error !== null && <ErrorState error={error} onRetry={reload} compact />}

      {anyFxMissing && (
        <Note tone="warning">
          <strong>{tx.fxWarnTitle}</strong>
          <div>{tx.fxWarnBody}</div>
          {nav.has('model-prices') && (
            <button type="button" className="sa-link" onClick={() => nav.go('model-prices', { tab: 'fx' })}>
              {tx.fxWarnLink} <Icon name="fa-arrow-right" flip />
            </button>
          )}
        </Note>
      )}

      <div className="sa-kpi-grid">
        <KpiCard label={tx.kRevenue} icon="fa-shekel-sign" basis="measured" value={<Money ils={totals.revenue} />} sub={tx.revenueSub} />
        <KpiCard
          label={tx.kAiCost}
          icon="fa-microchip"
          basis="estimated"
          value={<Money ils={totals.ai_cost_ils} basis="estimated" hideBasisTag partial={totals.ai_unpriced} reason={whyNull(totals)} />}
          sub={<Money usd={totals.ai_cost_usd} partial={totals.ai_unpriced} reason={totals.ai_calls > 0 ? t.missing.unpriced : undefined} />}
        />
        <KpiCard
          label={tx.kOther}
          icon="fa-layer-group"
          value={<Money ils={totals.payment_fees + totals.allocated_costs} />}
          sub={tx.otherSub(isolateLtr(fmt.ils(totals.payment_fees)), isolateLtr(fmt.ils(totals.allocated_costs)))}
        />
        <KpiCard
          label={tx.kContribution}
          icon="fa-scale-balanced"
          value={<Money ils={totals.contribution} basis="estimated" hideBasisTag reason={whyNull(totals)} />}
          sub={
            <>
              {totals.contribution !== null && <BasisTag basis="estimated" />} {tx.contributionSub}
            </>
          }
          tone={totals.contribution !== null && totals.contribution < 0 ? 'danger' : undefined}
        />
        <KpiCard
          label={tx.kMargin}
          icon="fa-percent"
          value={marginCell(totals, false)}
          sub={
            <>
              {totals.margin_pct !== null && bandBadge(totals.band)} {totals.margin_pct !== null && <BasisTag basis="estimated" />}
            </>
          }
        />
        <KpiCard
          label={tx.kNegative}
          icon="fa-arrow-trend-down"
          value={fmt.count(negative)}
          sub={
            <>
              {tx.negativeSub(n(d.rows.length))}
              {unknown > 0 && <span className="sa-kpi-line">{tx.negativeUnknown(n(unknown))}</span>}
            </>
          }
          tone={negative > 0 ? 'warning' : undefined}
          onClick={negative > 0 ? () => nav.set({ show: 'negative' }) : undefined}
        />
      </div>

      <FilterToolbar
        chips={CHIPS.map((id) => ({ id, label: tx.chips[id], count: chipCount[id] }))}
        activeChip={chip}
        onChip={(id) => nav.set({ show: id === 'all' ? null : id })}
        search={{ value: q, onChange: (value) => nav.set({ q: value || null }), placeholder: tx.searchPlaceholder }}
        onReset={() => nav.set({ show: null, q: null })}
        canReset={filtered}
      />
      <DataTable
        caption={tx.tableTitle}
        columns={columns}
        rows={rows}
        rowKey={(r) => r.tenant_id}
        defaultSort={{ key: 'contribution', dir: 'asc' }}
        storageKey="profitability"
        rowClass={(r) => (r.archived || r.status === 'suspended' ? 'sa-row-muted' : undefined)}
        toolbar={thresholds ? <span className="sa-pf-legend">{tx.bandLegend(isolateLtr(fmt.pct(thresholds.green)), isolateLtr(fmt.pct(thresholds.amber)))}</span> : undefined}
        csv={{ filename: `profitability-${d.from}-${d.to}` }}
        loading={loading}
        filtered={filtered}
        empty={filtered ? undefined : <EmptyState compact icon="fa-scale-balanced" title={tx.noRows} />}
        maxHeight="none"
      />

      <Card title={tx.notesTitle}>
        <div className="sa-pf-notes">
          {note(
            tx.nRevenue,
            notes.revenue.basis,
            <>
              {tx.nRevenueMethod} {notes.revenue.vat_removed ? tx.nVatRemoved(isolateLtr(fmt.pct(notes.revenue.vat_rate * 100))) : tx.nVatNotRemoved}
              {notes.revenue.non_ils_payments_left_out > 0 && <> {tx.nNonIls(n(notes.revenue.non_ils_payments_left_out))}</>}
            </>,
          )}
          {note(tx.nAiUsd, notes.ai_cost_usd.basis, tx.nAiUsdMethod)}
          {note(tx.nAiIls, notes.ai_cost_ils.basis, tx.nAiIlsMethod)}
          {note(tx.nFees, notes.payment_fees.basis, tx.nFeesMethod(isolateLtr(fmt.pct(notes.payment_fees.percent_of_revenue, 2))))}
          {note(
            tx.nAllocated,
            notes.allocated_costs.basis,
            tx.nAllocatedMethod(isolateLtr(fmt.ils(notes.allocated_costs.per_office_per_month)), isolateLtr(fmt.number(notes.allocated_costs.months, 2))),
          )}
          {note(tx.nContribution, 'estimated', tx.nContributionMethod)}
          {note(tx.nOperator, null, tx.nOperatorMethod)}
          {note(tx.nUnpriced, null, tx.nUnpricedMethod)}
          <div className="sa-pf-note-wide">{tx.nCashNote}</div>
        </div>
      </Card>

      <Card title={tx.outsideTitle} subtitle={tx.outsideBody}>
        <div className="sa-pf-outside">
          <div className="sa-pf-outside-item">
            <span className="sa-strong">{tx.outsideOperator}</span>
            {usageLine(d.outside_offices.operator)}
          </div>
          <div className="sa-pf-outside-item">
            <span className="sa-strong">{tx.outsideUnattributed}</span>
            {usageLine(d.outside_offices.unattributed)}
          </div>
        </div>
      </Card>
    </div>
  );
}
