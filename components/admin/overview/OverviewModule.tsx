'use client';

// Overview: the figures of GET /api/admin/overview for a reporting period, the 12-month series as
// charts, the open alerts grouped by type, and the latest audit rows.
// URL parameters: p, from, to (the period).

import type { AdminAlert } from '@/lib/admin/api';
import { downloadCsv } from '@/lib/admin/csv';
import { isolateLtr } from '@/lib/admin/format';
import { alertTarget, alertTexts, alertTitle, describeAlert } from '@/lib/admin/i18n/alerts';
import { overviewTexts } from '@/lib/admin/i18n/overview';
import { periodParams, readPeriod, todayIL } from '@/lib/admin/period';
import { useLoad } from '@/lib/admin/useLoad';
import { useAdmin, useTexts } from '../AdminContext';
import { AuditTable } from '../AuditTable';
import {
  BarChart,
  Card,
  Dash,
  DateRangeSelector,
  EmptyState,
  ErrorState,
  Icon,
  KpiCard,
  LineChart,
  LoadingSkeleton,
  Money,
  Name,
  PageHeader,
  QuotaBar,
  StatusBadge,
  type Tone,
} from '../ui';

const SEVERITY_TONE: Record<AdminAlert['severity'], Tone> = { critical: 'danger', warning: 'warning', info: 'info' };
const PER_GROUP = 4;

export default function OverviewModule() {
  const { api, nav, t, fmt } = useAdmin();
  const tx = useTexts(overviewTexts);
  const ta = useTexts(alertTexts);
  const period = readPeriod(nav.params);

  const { data: d, error, loading, reload, loadedAt } = useLoad(
    () => api.overview({ from: period.from, to: period.to }),
    [period.from, period.to],
  );
  const alerts = useLoad(() => api.alerts('open'), []);
  const recent = useLoad(() => api.audit({ limit: 8 }), []);
  const refresh = () => {
    reload();
    alerts.reload();
    recent.reload();
  };

  const n = (value: number) => isolateLtr(fmt.count(value));

  const exportSeries = () => {
    if (!d) return;
    downloadCsv(
      `overview-${todayIL()}.csv`,
      [tx.csvMonth, tx.csvCollected, tx.csvPayments, tx.csvAiCalls, tx.csvAiCostUsd, tx.csvAiCostIls, tx.csvNewOffices],
      d.series.map((s) => [
        s.month,
        s.collected / 100,
        s.payments_count,
        s.ai_calls,
        s.ai_cost_usd,
        s.ai_cost_ils === null ? null : s.ai_cost_ils / 100,
        s.new_offices,
      ]),
    );
  };

  const header = (
    <PageHeader title={t.nav.overview} subtitle={tx.subtitle} onRefresh={refresh} refreshing={loading} updatedAt={loadedAt}>
      <DateRangeSelector value={period} onChange={(next) => nav.set(periodParams(next))} />
      <button type="button" className="sa-btn" onClick={exportSeries} disabled={!d} title={tx.exportSeries}>
        <Icon name="fa-file-csv" /> {t.exportCsv}
      </button>
    </PageHeader>
  );

  if (!d) {
    return (
      <div className="sa-stack">
        {header}
        {error ? <ErrorState error={error} onRetry={reload} /> : <LoadingSkeleton variant="cards" count={12} />}
      </div>
    );
  }

  const openCounts = d.alerts.open;
  const openTotal = openCounts.critical + openCounts.warning + openCounts.info;
  const labels = d.series.map((s) => fmt.month(s.month, 'short'));
  const contributionReason = d.contribution.reason ? tx.contributionWhy[d.contribution.reason] : undefined;
  const pb = d.ai.platform_budget;

  // The open alerts, grouped by type in the order the API sends them (critical first).
  const groups: Array<{ type: string; items: AdminAlert[] }> = [];
  for (const alert of alerts.data?.alerts || []) {
    const group = groups.find((g) => g.type === alert.type);
    if (group) group.items.push(alert);
    else groups.push({ type: alert.type, items: [alert] });
  }
  const openAlert = (alert: AdminAlert) => {
    const target = alertTarget(alert);
    if (nav.has(target.module)) nav.go(target.module, target.params);
    else if (alert.tenant_id) nav.openOffice(alert.tenant_id);
  };
  const canOpen = (alert: AdminAlert) => nav.has(alertTarget(alert).module) || !!alert.tenant_id;

  return (
    <div className="sa-stack">
      {header}
      {error !== null && <ErrorState error={error} onRetry={reload} compact />}

      <section className="sa-stack-sm" aria-label={tx.officesSection}>
        <div className="sa-section-head">
          <h2 className="sa-section-title">{tx.officesSection}</h2>
          <span className="sa-muted">{tx.officesNow}</span>
        </div>
        <div className="sa-kpi-grid">
          <KpiCard
            label={tx.kTotal}
            icon="fa-building"
            value={fmt.count(d.offices.total)}
            sub={tx.totalBreakdown(n(d.offices.by_status.suspended), n(d.offices.by_status.archived))}
            onClick={() => nav.go('offices')}
          />
          <KpiCard label={tx.kActive} icon="fa-circle-check" value={fmt.count(d.offices.by_status.active)} onClick={() => nav.go('offices', { status: 'active' })} />
          <KpiCard
            label={tx.kPaying}
            icon="fa-credit-card"
            value={fmt.count(d.offices.paying)}
            sub={tx.complimentary(n(d.offices.complimentary))}
            onClick={() => nav.go('offices', { billing: 'paying' })}
          />
          <KpiCard label={tx.kTrial} icon="fa-flask" value={fmt.count(d.offices.trial)} onClick={() => nav.go('offices', { billing: 'trialing' })} />
          <KpiCard
            label={tx.kPending}
            icon="fa-hourglass-half"
            value={fmt.count(d.offices.pending)}
            tone={d.offices.pending > 0 ? 'warning' : undefined}
            onClick={() => nav.go('offices', { status: 'pending' })}
          />
          <KpiCard
            label={tx.kNew}
            icon="fa-user-plus"
            value={fmt.count(d.offices.new_in_period)}
            delta={{
              current: d.offices.new_in_period,
              previous: d.offices.new_in_previous_period,
              goodWhen: 'up',
              previousText: fmt.count(d.offices.new_in_previous_period),
            }}
          />
        </div>
      </section>

      <section className="sa-stack-sm" aria-label={tx.moneySection}>
        <h2 className="sa-section-title">{tx.moneySection}</h2>
        <div className="sa-kpi-grid">
          <KpiCard label={tx.kMrr} icon="fa-arrows-rotate" value={<Money ils={d.revenue.mrr} />} sub={tx.mrrSub} />
          <KpiCard
            label={tx.kCollected}
            icon="fa-shekel-sign"
            value={<Money ils={d.revenue.collected} />}
            sub={
              <>
                {tx.paymentsCount(n(d.revenue.payments_count))}
                {d.revenue.collected_ex_vat !== d.revenue.collected && <> · {tx.exVat(isolateLtr(fmt.ils(d.revenue.collected_ex_vat)))}</>}
                {d.revenue.non_ils_payments > 0 && <> · {tx.nonIls(n(d.revenue.non_ils_payments))}</>}
              </>
            }
            delta={{
              current: d.revenue.collected,
              previous: d.revenue.collected_previous,
              goodWhen: 'up',
              previousText: fmt.ils(d.revenue.collected_previous),
            }}
          />
          <KpiCard
            label={tx.kOutstanding}
            icon="fa-file-invoice-dollar"
            basis="estimated"
            value={<Money ils={d.revenue.outstanding_amount} basis="estimated" hideBasisTag />}
            sub={tx.outstandingSub(n(d.offices.outstanding))}
            tone={d.offices.outstanding > 0 ? 'warning' : undefined}
            onClick={() => nav.go('offices', { billing: 'outstanding' })}
          />
          <KpiCard
            label={tx.kContribution}
            icon="fa-scale-balanced"
            basis="estimated"
            value={<Money ils={d.contribution.amount} basis="estimated" hideBasisTag reason={contributionReason} />}
            sub={tx.contributionNote}
            tone={d.contribution.amount !== null && d.contribution.amount < 0 ? 'danger' : undefined}
            delta={{
              current: d.contribution.amount,
              previous: d.contribution.amount_previous,
              goodWhen: 'up',
              previousText: d.contribution.amount_previous === null ? undefined : fmt.ils(d.contribution.amount_previous),
            }}
          />
        </div>
      </section>

      <section className="sa-stack-sm" aria-label={tx.aiSection}>
        <h2 className="sa-section-title">{tx.aiSection}</h2>
        <div className="sa-kpi-grid">
          <KpiCard
            label={tx.kAiCost}
            icon="fa-microchip"
            value={<Money usd={d.ai.cost_usd} partial={d.ai.unpriced} reason={d.ai.calls > 0 ? t.missing.unpriced : undefined} />}
            sub={
              <>
                {d.ai.cost_usd !== null && <Money ils={d.ai.cost_ils} basis="estimated" reason={d.ai.fx_missing ? t.missing.fx : undefined} />}
                {d.ai.unpriced && <span className="sa-kpi-line">{tx.aiPartial}</span>}
              </>
            }
            delta={{
              current: d.ai.cost_usd,
              previous: d.ai.cost_usd_previous,
              goodWhen: 'down',
              previousText: d.ai.cost_usd_previous === null ? undefined : fmt.usd(d.ai.cost_usd_previous),
            }}
          />
          <KpiCard
            label={tx.kAiCalls}
            icon="fa-bolt"
            value={fmt.count(d.ai.calls)}
            sub={tx.aiScopes(n(d.ai.by_scope.offices.calls), n(d.ai.by_scope.operator.calls))}
            delta={{ current: d.ai.calls, previous: d.ai.calls_previous, previousText: fmt.count(d.ai.calls_previous) }}
          />
          <KpiCard
            label={tx.kPlatformBudget}
            icon="fa-gauge-high"
            value={<Money usd={pb.budget_usd} reason={t.missing.notSet} />}
            sub={
              <>
                {pb.budget_usd !== null && (
                  <QuotaBar
                    pct={pb.used_pct}
                    compact
                    emptyText={t.missing.unpriced}
                  />
                )}
                <span className="sa-kpi-line">{tx.platformBudgetSub(fmt.month(pb.month))}</span>
              </>
            }
          />
          <KpiCard
            label={tx.kAlerts}
            icon="fa-bell"
            value={fmt.count(openTotal)}
            sub={tx.alertsBreakdown(n(openCounts.critical), n(openCounts.warning), n(openCounts.info))}
            tone={openCounts.critical > 0 ? 'danger' : openCounts.warning > 0 ? 'warning' : undefined}
            onClick={nav.has('alerts') ? () => nav.go('alerts', { state: 'open' }) : undefined}
          />
        </div>
      </section>

      <section className="sa-stack-sm" aria-label={tx.chartsTitle}>
        <h2 className="sa-section-title">{tx.chartsTitle}</h2>
        <div className="sa-grid-2">
          <Card>
            <BarChart
              title={tx.chartCollected}
              labels={labels}
              series={[{ id: 'collected', label: tx.seriesCollected, values: d.series.map((s) => s.collected / 100) }]}
              formatValue={(v) => fmt.ils(Math.round(v * 100))}
              formatAxis={(v) => '₪' + fmt.compact(v)}
            />
          </Card>
          <Card>
            <LineChart
              title={tx.chartAiCost}
              labels={labels}
              series={[{ id: 'cost', label: tx.seriesAiCost, values: d.series.map((s) => s.ai_cost_usd), color: 'var(--sa-gold)' }]}
              formatValue={(v) => fmt.usd(v)}
              nullText={t.missing.unpriced}
              note={d.series.some((s) => s.ai_cost_usd === null && s.ai_calls > 0) ? tx.chartAiCostNote : undefined}
            />
          </Card>
          <Card>
            <BarChart
              title={tx.chartNewOffices}
              labels={labels}
              series={[{ id: 'new', label: tx.seriesNewOffices, values: d.series.map((s) => s.new_offices), color: 'var(--sa-success)' }]}
              formatValue={(v) => fmt.count(v)}
              note={tx.chartNewOfficesNote}
            />
          </Card>
          <Card>
            <LineChart
              title={tx.chartAiCalls}
              labels={labels}
              series={[{ id: 'calls', label: tx.seriesAiCalls, values: d.series.map((s) => s.ai_calls) }]}
              formatValue={(v) => fmt.count(v)}
              formatAxis={(v) => fmt.compact(v)}
            />
          </Card>
        </div>
      </section>

      <div className="sa-grid-2">
        <Card
          title={tx.actionTitle}
          actions={
            nav.has('alerts') ? (
              <button type="button" className="sa-link" onClick={() => nav.go('alerts', { state: 'open' })}>
                {tx.actionAll} <Icon name="fa-arrow-right" flip />
              </button>
            ) : undefined
          }
        >
          {alerts.error && !alerts.data ? (
            <ErrorState error={alerts.error} onRetry={alerts.reload} compact />
          ) : !alerts.data ? (
            <LoadingSkeleton rows={5} />
          ) : groups.length === 0 ? (
            <EmptyState compact icon="fa-circle-check" title={tx.actionEmpty} />
          ) : (
            <div className="sa-alert-groups">
              {groups.map((group) => (
                <div key={group.type} className="sa-alert-group">
                  <div className="sa-alert-group-head">
                    <StatusBadge tone={SEVERITY_TONE[group.items[0].severity]}>{t.severity[group.items[0].severity]}</StatusBadge>
                    <h3 className="sa-alert-group-title">{alertTitle(ta, group.type)}</h3>
                    <span className="sa-count">{fmt.count(group.items.length)}</span>
                  </div>
                  <ul className="sa-alert-list">
                    {group.items.slice(0, PER_GROUP).map((alert) => (
                      <li key={alert.key}>
                        <div className="sa-alert-text">
                          {alert.office_name && <Name className="sa-strong">{alert.office_name}</Name>}
                          <span>{describeAlert(ta, t, fmt, alert)}</span>
                        </div>
                        {canOpen(alert) ? (
                          <button type="button" className="sa-btn sa-btn-sm" onClick={() => openAlert(alert)}>
                            {tx.actionOpen} <Icon name="fa-arrow-right" flip />
                          </button>
                        ) : (
                          <Dash />
                        )}
                      </li>
                    ))}
                  </ul>
                  {group.items.length > PER_GROUP && <div className="sa-muted">{tx.actionMore(n(group.items.length - PER_GROUP))}</div>}
                </div>
              ))}
            </div>
          )}
        </Card>
        <Card
          title={tx.recentTitle}
          flush
          actions={
            nav.has('audit') ? (
              <button type="button" className="sa-link" onClick={() => nav.go('audit')}>
                {tx.recentAll} <Icon name="fa-arrow-right" flip />
              </button>
            ) : undefined
          }
        >
          <AuditTable
            rows={recent.data?.audit}
            caption={tx.recentTitle}
            showOffice
            compact
            loading={recent.loading}
            error={recent.error}
            onRetry={recent.reload}
            maxHeight="none"
          />
        </Card>
      </div>
    </div>
  );
}
