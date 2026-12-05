'use client';

// AI Control Center: GET /api/admin/ai in its five groupings for a reporting period, with the
// emergency switch (setting `ai_emergency_off`).
// URL parameters: p, from, to (the period) · tab (the view) · fo (office filter — `office` belongs
// to the Law Firms module) · model · feature.
//
// Budget figures (budget, used, remaining, used %) always speak of the RUNNING Israel month,
// whatever the period — the API says so (`budget_month`) and so does the screen.

import { useState } from 'react';
import type { AiCategory, AiDayRow, AiOfficeRow, UsageTotals } from '@/lib/admin/api';
import { isolateLtr } from '@/lib/admin/format';
import { aiTexts } from '@/lib/admin/i18n/ai';
import { periodParams, readPeriod, todayIL } from '@/lib/admin/period';
import { useLoad } from '@/lib/admin/useLoad';
import { useAdmin, useTexts } from '../AdminContext';
import {
  BarChart,
  Card,
  ConfirmDialog,
  Dash,
  DataTable,
  DateRangeSelector,
  EmptyState,
  ErrorState,
  FilterSelect,
  FilterToolbar,
  Icon,
  KpiCard,
  LineChart,
  LoadingSkeleton,
  Money,
  Name,
  Note,
  PageHeader,
  QuotaBar,
  StatusBadge,
  TabPanel,
  Tabs,
  Tech,
  type Column,
} from '../ui';
import { RankBars } from './RankBars';
import './ai.css';

const TABS = ['overview', 'office', 'model', 'provider', 'operation', 'daily'] as const;
type TabId = (typeof TABS)[number];
const TAB_ICON: Record<TabId, string> = {
  overview: 'fa-gauge',
  office: 'fa-building',
  model: 'fa-microchip',
  provider: 'fa-cloud',
  operation: 'fa-list-check',
  daily: 'fa-calendar-day',
};
const MAX_DAILY_POINTS = 92;
const TOP_MODELS = 10;

const DAY_MS = 86400000;
const parseDay = (day: string) => Date.UTC(Number(day.slice(0, 4)), Number(day.slice(5, 7)) - 1, Number(day.slice(8, 10)));
const daysBetween = (from: string, to: string): string[] => {
  const out: string[] = [];
  for (let at = parseDay(from); at <= parseDay(to) && out.length < 4000; at += DAY_MS) out.push(new Date(at).toISOString().slice(0, 10));
  return out;
};

/** The points of the cost-over-time chart. A day (or month) with no row had no recorded usage: a
 *  measured 0. A day whose usage has no price is null — a missing figure, never 0. */
function costSeries(rows: AiDayRow[], from: string, to: string): { monthly: boolean; points: Array<{ key: string; value: number | null }> } {
  const today = todayIL();
  const end = to < today ? to : today;
  if (from > end) return { monthly: false, points: rows.map((r) => ({ key: r.day, value: r.cost_usd })) };
  const days = daysBetween(from, end);
  const byDay = new Map(rows.map((r) => [r.day, r] as const));
  if (days.length <= MAX_DAILY_POINTS) {
    return { monthly: false, points: days.map((day) => ({ key: day, value: byDay.has(day) ? (byDay.get(day) as AiDayRow).cost_usd : 0 })) };
  }
  const months: string[] = [];
  for (const day of days) if (months[months.length - 1] !== day.slice(0, 7)) months.push(day.slice(0, 7));
  return {
    monthly: true,
    points: months.map((month) => {
      const inMonth = rows.filter((r) => r.day.slice(0, 7) === month);
      if (inMonth.length === 0) return { key: month, value: 0 };
      const priced = inMonth.map((r) => r.cost_usd).filter((v): v is number => v !== null);
      return { key: month, value: priced.length ? priced.reduce((a, b) => a + b, 0) : null };
    }),
  };
}

export default function AiModule() {
  const { api, nav, t, fmt, notify } = useAdmin();
  const tx = useTexts(aiTexts);
  const p = nav.params;
  const period = readPeriod(p);
  const tab: TabId = TABS.includes(p.tab as TabId) ? (p.tab as TabId) : 'overview';
  const tenantId = p.fo || '';
  const model = p.model || '';
  const feature = p.feature || '';
  const filtered = !!(tenantId || model || feature);

  const range = { from: period.from, to: period.to };
  const query = { ...range, tenantId: tenantId || undefined, model: model || undefined, feature: feature || undefined };
  const deps = [period.from, period.to, tenantId, model, feature];
  const byOffice = useLoad(() => api.ai('office', query), deps);
  const byModel = useLoad(() => api.ai('model', query), deps);
  const byFeature = useLoad(() => api.ai('feature', query), deps);
  const byDay = useLoad(() => api.ai('day', query), deps);
  const byProvider = useLoad(() => api.ai('provider', query), deps, { enabled: tab === 'provider' });
  // What the filters offer: everything with usage in the period, whatever is selected now.
  const optOffice = useLoad(() => api.ai('office', range), [period.from, period.to], { enabled: filtered });
  const optModel = useLoad(() => api.ai('model', range), [period.from, period.to], { enabled: filtered });
  const optFeature = useLoad(() => api.ai('feature', range), [period.from, period.to], { enabled: filtered });
  // The running month's budgets (no period sent = the current Israel month).
  const budgets = useLoad(() => api.ai('office'), []);
  const settings = useLoad(() => api.settings(), []);
  const [switchOpen, setSwitchOpen] = useState(false);

  const reload = () => {
    byOffice.reload();
    byModel.reload();
    byFeature.reload();
    byDay.reload();
    if (tab === 'provider') byProvider.reload();
    budgets.reload();
    settings.reload();
  };
  const loading = byOffice.loading || byModel.loading || byFeature.loading || byDay.loading;

  const n = (value: number) => isolateLtr(fmt.count(value));
  const categoryName = (category: string) => (t.aiCategory as Record<string, string>)[category] ?? isolateLtr(category);
  const officeName = (r: { tenant_id: string; office_name: string | null }) =>
    r.office_name ?? (r.tenant_id === 'unknown' ? tx.unattributed : tx.goneOffice);
  const emptyUsage = <EmptyState compact icon="fa-microchip" title={filtered ? tx.noUsageFiltered : tx.noUsage} />;

  const officeOptions = ((filtered ? optOffice.data : byOffice.data)?.rows || []).map((r) => ({ value: r.tenant_id, label: officeName(r) }));
  const modelOptions = ((filtered ? optModel.data : byModel.data)?.rows || []).map((r) => ({ value: r.model, label: isolateLtr(r.model) }));
  const featureOptions = ((filtered ? optFeature.data : byFeature.data)?.rows || []).map((r) => ({
    value: r.feature,
    label: tx.operationOption(categoryName(r.category), isolateLtr(r.feature)),
  }));
  // A filter taken from the URL stays selectable even when the period has no usage for it.
  const withCurrent = (options: Array<{ value: string; label: string }>, value: string) =>
    value && !options.some((o) => o.value === value) ? [...options, { value, label: isolateLtr(value) }] : options;

  function usageColumns<R extends UsageTotals>(first: Column<R>[], rest: Column<R>[] = []): Column<R>[] {
    return [
      ...first,
      { id: 'calls', header: tx.cCalls, numeric: true, sortable: true, sortDirs: ['desc', 'asc'], sortValue: (r) => r.calls, cell: (r) => fmt.count(r.calls), csv: (r) => r.calls },
      { id: 'in', header: tx.cInput, numeric: true, sortable: true, sortDirs: ['desc', 'asc'], sortValue: (r) => r.input_tokens, cell: (r) => fmt.count(r.input_tokens), csv: (r) => r.input_tokens },
      { id: 'out', header: tx.cOutput, numeric: true, sortable: true, sortDirs: ['desc', 'asc'], sortValue: (r) => r.output_tokens, cell: (r) => fmt.count(r.output_tokens), csv: (r) => r.output_tokens },
      { id: 'cacheRead', header: tx.cCacheRead, numeric: true, cell: (r) => fmt.count(r.cache_read_tokens), csv: (r) => r.cache_read_tokens },
      { id: 'cacheWrite', header: tx.cCacheWrite, numeric: true, cell: (r) => fmt.count(r.cache_write_tokens), csv: (r) => r.cache_write_tokens },
      {
        id: 'usd',
        header: tx.cCostUsd,
        numeric: true,
        sortable: true,
        sortDirs: ['desc', 'asc'],
        sortValue: (r) => r.cost_usd,
        cell: (r) => <Money usd={r.cost_usd} partial={r.unpriced} reason={r.calls > 0 ? t.missing.unpriced : undefined} quiet />,
        csv: (r) => r.cost_usd,
      },
      {
        id: 'ils',
        header: tx.cCostIls,
        numeric: true,
        cell: (r) => (
          <Money
            ils={r.cost_ils}
            basis="estimated"
            hideBasisTag
            quiet
            reason={r.cost_usd === null ? (r.calls > 0 ? t.missing.unpriced : undefined) : r.fx_missing ? t.missing.fx : undefined}
          />
        ),
        csv: (r) => (r.cost_ils === null ? null : r.cost_ils / 100),
      },
      ...rest,
    ];
  }

  const header = (
    <>
      <PageHeader title={t.nav.ai} subtitle={tx.subtitle} onRefresh={reload} refreshing={loading} updatedAt={byDay.loadedAt}>
        <DateRangeSelector value={period} onChange={(next) => nav.set(periodParams(next))} />
      </PageHeader>
      {settings.data?.settings.ai_emergency_off && (
        <Note tone="danger" icon="fa-power-off">
          <strong>{tx.emergencyBanner}</strong>
        </Note>
      )}
      <FilterToolbar onReset={() => nav.set({ fo: null, model: null, feature: null })} canReset={filtered}>
        <FilterSelect label={tx.filterOffice} value={tenantId} onChange={(v) => nav.set({ fo: v || null })} options={withCurrent(officeOptions, tenantId)} />
        <FilterSelect label={tx.filterModel} value={model} onChange={(v) => nav.set({ model: v || null })} options={withCurrent(modelOptions, model)} />
        <FilterSelect label={tx.filterOperation} value={feature} onChange={(v) => nav.set({ feature: v || null })} options={withCurrent(featureOptions, feature)} />
      </FilterToolbar>
    </>
  );

  const main = byDay.data;
  if (!main) {
    return (
      <div className="sa-stack">
        {header}
        {byDay.error ? <ErrorState error={byDay.error} onRetry={reload} /> : <LoadingSkeleton variant="cards" count={7} />}
      </div>
    );
  }

  const totals = main.totals;
  const average = totals.cost_usd !== null && totals.calls > 0 ? totals.cost_usd / totals.calls : null;

  // Offices over or near their budget in the running month.
  const thresholds = settings.data?.settings.quota_thresholds.filter((x) => x < 100) || [];
  const near = thresholds.length ? Math.min(...thresholds) : 75;
  const budgeted = (budgets.data?.rows || []).filter((r) => !r.is_operator && r.used_pct !== null);
  const overCount = budgeted.filter((r) => (r.used_pct as number) >= 100).length;
  const nearCount = budgeted.filter((r) => (r.used_pct as number) >= near && (r.used_pct as number) < 100).length;
  const budgetMonth = budgets.data?.budget_month;

  const kpis = (
    <div className="sa-ai-kpis">
      <KpiCard
        label={tx.kCost}
        icon="fa-dollar-sign"
        value={<Money usd={totals.cost_usd} partial={totals.unpriced} reason={totals.calls > 0 ? t.missing.unpriced : undefined} />}
        sub={
          <>
            {totals.cost_usd !== null && <Money ils={totals.cost_ils} basis="estimated" reason={totals.fx_missing ? t.missing.fx : undefined} />}
            {totals.unpriced && totals.cost_usd !== null && <span className="sa-kpi-line">{tx.kCostPartial}</span>}
          </>
        }
      />
      <KpiCard label={tx.kCalls} icon="fa-bolt" value={fmt.count(totals.calls)} />
      <KpiCard label={tx.kInput} icon="fa-arrow-right-to-bracket" value={fmt.compact(totals.input_tokens)} sub={<Tech>{fmt.count(totals.input_tokens)}</Tech>} />
      <KpiCard label={tx.kOutput} icon="fa-arrow-right-from-bracket" value={fmt.compact(totals.output_tokens)} sub={<Tech>{fmt.count(totals.output_tokens)}</Tech>} />
      <KpiCard
        label={tx.kCache}
        icon="fa-database"
        value={fmt.compact(totals.cache_read_tokens + totals.cache_write_tokens)}
        sub={tx.cacheSub(n(totals.cache_read_tokens), n(totals.cache_write_tokens))}
      />
      <KpiCard
        label={tx.kAvg}
        icon="fa-divide"
        value={<Money usd={average} digits={4} partial={totals.unpriced} reason={totals.calls === 0 ? tx.noCalls : t.missing.unpriced} />}
        sub={totals.unpriced && average !== null ? tx.avgPartial : undefined}
      />
      <KpiCard
        label={tx.kQuota}
        icon="fa-gauge-high"
        loading={!budgets.data && budgets.loading}
        value={budgets.data ? fmt.count(overCount + nearCount) : <Dash reason={budgets.error ? t.errorTitle : undefined} />}
        sub={
          budgets.data && budgetMonth ? (
            budgeted.length > 0 ? (
              <>
                {tx.quotaValue(n(overCount), n(nearCount))}
                <span className="sa-kpi-line">{tx.quotaSub(fmt.month(budgetMonth), isolateLtr(fmt.pct(near, 0)))}</span>
              </>
            ) : (
              tx.quotaNone(fmt.month(budgetMonth))
            )
          ) : undefined
        }
        tone={overCount > 0 ? 'danger' : nearCount > 0 ? 'warning' : undefined}
        onClick={tab === 'office' ? undefined : () => nav.set({ tab: 'office' }, { push: true })}
      />
    </div>
  );

  const warnings = (
    <>
      {main.unpriced_models.length > 0 && (
        <Note tone="warning">
          <strong>{tx.unpricedTitle}</strong>
          <div>{tx.unpricedBody}</div>
          <ul className="sa-ai-warn-list">
            {main.unpriced_models.map((m) => (
              <li key={m.model}>{tx.unpricedLine(isolateLtr(m.model), n(m.calls), isolateLtr(`${fmt.day(m.first_day)} – ${fmt.day(m.last_day)}`))}</li>
            ))}
          </ul>
          {nav.has('model-prices') && (
            <button type="button" className="sa-link" onClick={() => nav.go('model-prices')}>
              {tx.unpricedLink} <Icon name="fa-arrow-right" flip />
            </button>
          )}
        </Note>
      )}
      {totals.fx_missing && (
        <Note tone="warning">
          <strong>{tx.fxTitle}</strong>
          <div>{tx.fxBody}</div>
          {nav.has('model-prices') && (
            <button type="button" className="sa-link" onClick={() => nav.go('model-prices', { tab: 'fx' })}>
              {tx.fxLink} <Icon name="fa-arrow-right" flip />
            </button>
          )}
        </Note>
      )}
    </>
  );

  // ---- views -----------------------------------------------------------------

  const overviewView = () => {
    const series = costSeries(main.rows, main.from, main.to);
    const labels = series.points.map((pt) => (series.monthly ? fmt.month(pt.key, 'short') : fmt.day(pt.key).slice(0, 5)));
    const hasNull = series.points.some((pt) => pt.value === null);
    const models = byModel.data?.rows || [];
    const categories = [...(byFeature.data?.categories || [])].sort((a, b) => (b.cost_usd ?? -1) - (a.cost_usd ?? -1));
    const emergencyOff = settings.data?.settings.ai_emergency_off;
    const saved = settings.data?.saved.ai_emergency_off;
    const TimeChart = series.monthly ? BarChart : series.points.length > 45 ? LineChart : BarChart;
    return (
      <div className="sa-stack">
        <Card>
          <TimeChart
            title={series.monthly ? tx.chartMonthly : tx.chartDaily}
            labels={labels}
            series={[{ id: 'cost', label: tx.seriesCost, values: series.points.map((pt) => pt.value) }]}
            formatValue={(v) => fmt.usd(v)}
            nullText={t.missing.unpriced}
            emptyText={filtered ? tx.noUsageFiltered : tx.noUsage}
            note={hasNull || !series.monthly ? tx.chartDailyNote : undefined}
          />
        </Card>
        <div className="sa-grid-2">
          <Card>
            {byModel.error && !byModel.data ? (
              <ErrorState error={byModel.error} onRetry={byModel.reload} compact />
            ) : !byModel.data ? (
              <LoadingSkeleton variant="chart" />
            ) : (
              <RankBars
                title={tx.chartModel}
                labelHeader={tx.cModel}
                valueHeader={tx.barsValue}
                items={models.slice(0, TOP_MODELS).map((r) => ({ id: r.model, label: <Tech mono>{r.model}</Tech>, value: r.cost_usd, partial: r.unpriced }))}
                formatValue={(v) => fmt.usd(v)}
                nullText={t.missing.unpriced}
                emptyText={filtered ? tx.noUsageFiltered : tx.noUsage}
                note={models.length > TOP_MODELS ? tx.chartModelTop(n(TOP_MODELS)) : undefined}
              />
            )}
          </Card>
          <Card>
            {byFeature.error && !byFeature.data ? (
              <ErrorState error={byFeature.error} onRetry={byFeature.reload} compact />
            ) : !byFeature.data ? (
              <LoadingSkeleton variant="chart" />
            ) : (
              <RankBars
                alt
                title={tx.chartOperation}
                labelHeader={tx.cCategory}
                valueHeader={tx.barsValue}
                items={categories.map((c) => ({ id: c.category, label: categoryName(c.category), value: c.cost_usd, partial: c.unpriced }))}
                formatValue={(v) => fmt.usd(v)}
                nullText={t.missing.unpriced}
                emptyText={filtered ? tx.noUsageFiltered : tx.noUsage}
              />
            )}
          </Card>
        </div>
        <div className="sa-grid-2">
          <Card title={tx.helpTitle}>
            <div className="sa-ai-help">
              <p>{tx.helpMeasured}</p>
              <p>{tx.helpCost}</p>
              <p>{tx.helpNotMetered}</p>
            </div>
          </Card>
          <Card title={tx.emergencyTitle}>
            {settings.error && !settings.data ? (
              <ErrorState error={settings.error} onRetry={settings.reload} compact />
            ) : !settings.data ? (
              <LoadingSkeleton rows={3} />
            ) : (
              <div className="sa-ai-switch">
                <div className="sa-ai-switch-text">
                  <div>
                    <StatusBadge tone={emergencyOff ? 'danger' : 'success'} icon={emergencyOff ? 'fa-power-off' : 'fa-circle-check'}>
                      {emergencyOff ? tx.emergencyOnState : tx.emergencyOffState}
                    </StatusBadge>
                  </div>
                  <p>{tx.emergencyHelp}</p>
                  {saved && <p className="sa-muted">{tx.emergencySavedBy(isolateLtr(saved.updated_by), isolateLtr(fmt.dateTime(saved.updated_at)))}</p>}
                </div>
                <button type="button" className={emergencyOff ? 'sa-btn sa-btn-primary' : 'sa-btn sa-btn-danger'} onClick={() => setSwitchOpen(true)}>
                  <Icon name="fa-power-off" /> {emergencyOff ? tx.emergencyTurnOn : tx.emergencyTurnOff}
                </button>
              </div>
            )}
          </Card>
        </div>
      </div>
    );
  };

  const officeView = () => {
    const data = byOffice.data;
    const columns = usageColumns<AiOfficeRow>(
      [
        {
          id: 'office',
          header: tx.cOffice,
          hideable: false,
          minWidth: '13rem',
          wrap: true,
          sortable: true,
          sortValue: (r) => officeName(r),
          cell: (r) => (
            <span className="sa-cell-2">
              {r.office_name ? (
                <button type="button" className="sa-link sa-strong" title={tx.openOffice} onClick={() => nav.openOffice(r.tenant_id, 'ai')}>
                  <Name>{r.office_name}</Name>
                </button>
              ) : (
                <span className="sa-strong">{officeName(r)}</span>
              )}
              {r.is_operator && <span className="sa-muted">{t.operatorOffice}</span>}
              {!r.office_name && r.tenant_id !== 'unknown' && <Tech mono className="sa-muted">{r.tenant_id}</Tech>}
            </span>
          ),
          csv: (r) => officeName(r),
        },
        { id: 'id', header: tx.cOfficeId, defaultHidden: true, cell: (r) => <Tech mono>{r.tenant_id}</Tech>, csv: (r) => r.tenant_id },
      ],
      [
        {
          id: 'budget',
          header: tx.cBudget,
          numeric: true,
          cell: (r) => <Money usd={r.budget_usd} quiet reason={r.is_operator ? t.missing.noLimit : r.office_name ? t.missing.noBudget : t.missing.notApplicable} />,
          csv: (r) => r.budget_usd,
        },
        { id: 'monthCost', header: tx.cMonthCost, numeric: true, defaultHidden: true, cell: (r) => <Money usd={r.month_cost_usd} />, csv: (r) => r.month_cost_usd },
        {
          id: 'remaining',
          header: tx.cRemaining,
          numeric: true,
          cell: (r) => (
            <span className={r.remaining_usd !== null && r.remaining_usd < 0 ? 'sa-text-danger' : undefined}>
              <Money usd={r.remaining_usd} quiet reason={r.is_operator ? t.missing.noLimit : t.missing.noBudget} />
            </span>
          ),
          csv: (r) => r.remaining_usd,
        },
        {
          id: 'used',
          header: tx.cUsedPct,
          csvHeader: tx.cUsedPctCsv,
          minWidth: '8rem',
          sortable: true,
          sortDirs: ['desc', 'asc'],
          sortValue: (r) => r.used_pct,
          cell: (r) => <QuotaBar pct={r.used_pct} compact thresholds={[near, 100]} emptyText={r.is_operator ? t.missing.noLimit : t.missing.noBudget} />,
          csv: (r) => r.used_pct,
        },
        {
          id: 'policy',
          header: tx.cPolicy,
          defaultHidden: true,
          cell: (r) => (r.overage_policy ? t.policy[r.overage_policy] : <Dash />),
          csv: (r) => r.overage_policy ?? '',
        },
      ],
    ).map((c) => (c.id === 'cacheRead' || c.id === 'cacheWrite' ? { ...c, defaultHidden: true } : c));
    return (
      <div className="sa-stack">
        {data?.budget_month && <Note>{tx.budgetMonthNote(fmt.month(data.budget_month))}</Note>}
        <DataTable
          caption={tx.tOffices}
          columns={columns}
          rows={data?.rows}
          rowKey={(r) => r.tenant_id}
          storageKey="ai-office"
          csv={{ filename: 'ai-by-office' }}
          loading={byOffice.loading}
          error={byOffice.error}
          onRetry={byOffice.reload}
          empty={emptyUsage}
          maxHeight="none"
        />
        <Card title={tx.limitsTitle}>
          <p className="sa-ai-help">{tx.limitsHelp}</p>
        </Card>
      </div>
    );
  };

  const modelView = () => (
    <DataTable
      caption={tx.tModels}
      columns={usageColumns<NonNullable<typeof byModel.data>['rows'][number]>([
        { id: 'model', header: tx.cModel, hideable: false, sortable: true, sortValue: (r) => r.model, cell: (r) => <Tech mono>{r.model}</Tech>, csv: (r) => r.model },
        {
          id: 'provider',
          header: tx.cProvider,
          cell: (r) => (tx.provider as Record<string, string>)[r.provider] ?? <Tech>{r.provider}</Tech>,
          csv: (r) => r.provider,
        },
      ])}
      rows={byModel.data?.rows}
      rowKey={(r) => r.model}
      csv={{ filename: 'ai-by-model' }}
      loading={byModel.loading}
      error={byModel.error}
      onRetry={byModel.reload}
      empty={emptyUsage}
      maxHeight="none"
    />
  );

  const providerView = () => (
    <DataTable
      caption={tx.tProviders}
      columns={usageColumns<NonNullable<typeof byProvider.data>['rows'][number]>([
        {
          id: 'provider',
          header: tx.cProvider,
          hideable: false,
          cell: (r) => <span className="sa-strong">{(tx.provider as Record<string, string>)[r.provider] ?? <Tech>{r.provider}</Tech>}</span>,
          csv: (r) => r.provider,
        },
      ])}
      rows={byProvider.data?.rows}
      rowKey={(r) => r.provider}
      csv={{ filename: 'ai-by-provider' }}
      loading={byProvider.loading}
      error={byProvider.error}
      onRetry={byProvider.reload}
      empty={emptyUsage}
      maxHeight="none"
    />
  );

  const operationView = () => (
    <div className="sa-stack">
      <Card title={tx.tCategories} flush>
        <DataTable
          caption={tx.tCategories}
          columns={usageColumns<{ category: AiCategory } & UsageTotals>([
            {
              id: 'category',
              header: tx.cCategory,
              hideable: false,
              sortable: true,
              sortValue: (r) => categoryName(r.category),
              cell: (r) => <span className="sa-strong">{categoryName(r.category)}</span>,
              csv: (r) => r.category,
            },
          ])}
          rows={byFeature.data?.categories}
          rowKey={(r) => r.category}
          defaultSort={{ key: 'usd', dir: 'desc' }}
          csv={{ filename: 'ai-by-operation' }}
          loading={byFeature.loading}
          error={byFeature.error}
          onRetry={byFeature.reload}
          empty={emptyUsage}
          maxHeight="none"
        />
      </Card>
      <Card title={tx.tFeatures} flush>
        <DataTable
          caption={tx.tFeatures}
          columns={usageColumns<NonNullable<typeof byFeature.data>['rows'][number]>([
            { id: 'feature', header: tx.cFeature, hideable: false, sortable: true, sortValue: (r) => r.feature, cell: (r) => <Tech mono>{r.feature}</Tech>, csv: (r) => r.feature },
            { id: 'category', header: tx.cCategory, cell: (r) => categoryName(r.category), csv: (r) => r.category },
          ])}
          rows={byFeature.data?.rows}
          rowKey={(r) => r.feature}
          csv={{ filename: 'ai-by-source' }}
          loading={byFeature.loading}
          error={byFeature.error}
          onRetry={byFeature.reload}
          empty={emptyUsage}
          maxHeight="none"
        />
      </Card>
    </div>
  );

  const dailyView = () => (
    <DataTable
      caption={tx.tDays}
      toolbar={<span className="sa-muted">{tx.daysOnlyWithUsage}</span>}
      columns={usageColumns<AiDayRow>([
        { id: 'day', header: tx.cDay, hideable: false, sortable: true, sortDirs: ['desc', 'asc'], sortValue: (r) => r.day, cell: (r) => <Tech>{fmt.day(r.day)}</Tech>, csv: (r) => r.day },
      ])}
      rows={main.rows}
      rowKey={(r) => r.day}
      defaultSort={{ key: 'day', dir: 'desc' }}
      clientPageSize={31}
      csv={{ filename: 'ai-by-day' }}
      loading={byDay.loading}
      error={byDay.error}
      onRetry={byDay.reload}
      empty={emptyUsage}
      maxHeight="none"
    />
  );

  const emergencyOff = settings.data?.settings.ai_emergency_off === true;

  return (
    <div className="sa-stack">
      {header}
      {byDay.error !== null && <ErrorState error={byDay.error} onRetry={reload} compact />}
      {filtered && <div className="sa-muted">{tx.filteredNote}</div>}
      {kpis}
      {warnings}
      <Tabs
        ariaLabel={tx.tabsAria}
        idPrefix="ai"
        active={tab}
        onChange={(id) => nav.set({ tab: id === 'overview' ? null : id }, { push: true })}
        tabs={TABS.map((id) => ({ id, label: tx.tabs[id], icon: TAB_ICON[id] }))}
      />
      <TabPanel idPrefix="ai" id={tab}>
        {tab === 'overview' && overviewView()}
        {tab === 'office' && officeView()}
        {tab === 'model' && modelView()}
        {tab === 'provider' && providerView()}
        {tab === 'operation' && operationView()}
        {tab === 'daily' && dailyView()}
      </TabPanel>

      <ConfirmDialog
        open={switchOpen}
        tone={emergencyOff ? 'default' : 'sensitive'}
        title={emergencyOff ? tx.emergencyOnTitle : tx.emergencyOffTitle}
        body={emergencyOff ? tx.emergencyOnBody : tx.emergencyOffBody}
        confirmLabel={emergencyOff ? tx.emergencyTurnOn : tx.emergencyTurnOff}
        requireReason
        onClose={() => setSwitchOpen(false)}
        onConfirm={async (reason) => {
          const next = !emergencyOff;
          await api.settingSet({ key: 'ai_emergency_off', value: next, reason });
          setSwitchOpen(false);
          settings.reload();
          notify('ok', (l) => (next ? aiTexts[l].emergencyDoneOff : aiTexts[l].emergencyDoneOn));
        }}
      />
    </div>
  );
}
