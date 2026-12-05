'use client';

// Law Firms: the table of offices, or — when the URL names one (`?m=offices&office=<id>`) — its profile.
// URL parameters of the list: q, status, billing, plan, sort, page, size.

import type { Office, OfficeBillingFilter, OfficeSort, OfficeStatusFilter, OfficesQuery } from '@/lib/admin/api';
import { isolate } from '@/lib/admin/format';
import { officesTexts } from '@/lib/admin/i18n/offices';
import { useLoad } from '@/lib/admin/useLoad';
import { useAdmin, useTexts } from '../AdminContext';
import {
  ActionMenu,
  Dash,
  DataTable,
  EmptyState,
  FilterSelect,
  FilterToolbar,
  Money,
  Name,
  PageHeader,
  QuotaBar,
  Tech,
  type Column,
  type SortState,
} from '../ui';
import { AccountBadge, PaymentBadge, PlanName, SubscriptionBadge, accountState, hasSubscription, planName } from './OfficeBadges';
import { useOfficeActions } from './OfficeActions';
import OfficeProfile from './OfficeProfile';

type StatusValue = Exclude<OfficeStatusFilter, 'all'>;
const STATUSES: StatusValue[] = ['pending', 'active', 'suspended', 'archived'];
const BILLINGS: OfficeBillingFilter[] = ['trialing', 'active', 'paying', 'past_due', 'outstanding', 'expired', 'canceled', 'manual'];
const SORTS: OfficeSort[] = ['created_desc', 'created_asc', 'name', 'activity_desc', 'ai_cost_desc', 'paid_until_asc'];

/** The quick filters are shortcuts for a status or a subscription filter. */
const CHIPS = [
  { id: 'all', status: '', billing: '' },
  { id: 'active', status: 'active', billing: '' },
  { id: 'pending', status: 'pending', billing: '' },
  { id: 'trial', status: '', billing: 'trialing' },
  { id: 'paying', status: '', billing: 'paying' },
  { id: 'outstanding', status: '', billing: 'outstanding' },
  { id: 'suspended', status: 'suspended', billing: '' },
  { id: 'complimentary', status: '', billing: 'manual' },
  { id: 'archived', status: 'archived', billing: '' },
] as const;

const SORT_TO_STATE: Record<OfficeSort, SortState> = {
  created_desc: { key: 'registered', dir: 'desc' },
  created_asc: { key: 'registered', dir: 'asc' },
  name: { key: 'name', dir: 'asc' },
  activity_desc: { key: 'lastActivity', dir: 'desc' },
  ai_cost_desc: { key: 'aiCost', dir: 'desc' },
  paid_until_asc: { key: 'until', dir: 'asc' },
};

const stateToSort = (s: SortState): OfficeSort =>
  (Object.keys(SORT_TO_STATE) as OfficeSort[]).find(
    (k) => SORT_TO_STATE[k].key === s.key && SORT_TO_STATE[k].dir === s.dir,
  ) || 'created_desc';

export default function OfficesModule() {
  const { nav } = useAdmin();
  return nav.params.office ? <OfficeProfile key={nav.params.office} tenantId={nav.params.office} /> : <OfficesList />;
}

function OfficesList() {
  const { api, nav, t, fmt, lang } = useAdmin();
  const tx = useTexts(officesTexts);
  const p = nav.params;

  const status = STATUSES.includes(p.status as StatusValue) ? (p.status as StatusValue) : '';
  const billing = BILLINGS.includes(p.billing as OfficeBillingFilter) ? (p.billing as OfficeBillingFilter) : '';
  const plan = p.plan || '';
  const q = p.q || '';
  const sort = SORTS.includes(p.sort as OfficeSort) ? (p.sort as OfficeSort) : 'created_desc';
  const size = [25, 50, 100].includes(Number(p.size)) ? Number(p.size) : 25;
  const page = Math.max(1, Number(p.page) || 1);

  const filters: OfficesQuery = {
    q: q || undefined,
    status: status || undefined,
    billing: billing || undefined,
    plan: plan || undefined,
    sort,
  };
  const { data, error, loading, reload, loadedAt } = useLoad(
    () => api.offices({ ...filters, limit: size, offset: (page - 1) * size }),
    [q, status, billing, plan, sort, size, page],
  );
  const plans = useLoad(() => api.plans(), []);
  const actions = useOfficeActions({ onDone: () => reload() });

  const counts = data?.counts;
  const chipCount: Record<(typeof CHIPS)[number]['id'], number | null> = {
    all: counts?.status.all ?? null,
    active: counts?.status.active ?? null,
    pending: counts?.status.pending ?? null,
    trial: counts?.billing.trialing ?? null,
    paying: counts?.billing.paying ?? null,
    outstanding: counts?.billing.outstanding ?? null,
    suspended: counts?.status.suspended ?? null,
    complimentary: counts?.billing.manual ?? null,
    archived: counts?.status.archived ?? null,
  };
  const activeChip = CHIPS.find((c) => c.status === status && c.billing === billing)?.id || '';
  const filtered = !!(q || status || billing || plan);

  const untilCell = (o: Office) => {
    if (!hasSubscription(o)) return <Dash />;
    const b = o.billing;
    if (!b.entitled_until) return <Dash reason={tx.kNoEnd} quiet />;
    return (
      <span className="sa-cell-2">
        <span>
          <span className="sa-muted">{b.status === 'trialing' ? tx.untilTrial : tx.untilPaid}</span>{' '}
          <Tech>{fmt.date(b.entitled_until)}</Tech>
        </span>
        {b.days_left !== null && <span className={b.days_left < 0 ? 'sa-text-danger' : 'sa-muted'}>{t.daysPhrase(b.days_left)}</span>}
      </span>
    );
  };

  const columns: Column<Office>[] = [
    {
      id: 'name',
      header: tx.cols.name,
      hideable: false,
      sortable: true,
      sortDirs: ['asc'],
      minWidth: '13rem',
      wrap: true,
      cell: (o) => (
        <span className="sa-cell-2">
          <Name className="sa-strong">{o.name}</Name>
          {o.is_operator && <span className="sa-muted">{t.operatorOffice}</span>}
        </span>
      ),
      csv: (o) => o.name,
    },
    { id: 'id', header: tx.cols.id, defaultHidden: true, cell: (o) => <Tech mono truncate={12}>{o.id}</Tech>, csv: (o) => o.id },
    {
      id: 'owner',
      header: tx.cols.owner,
      cell: (o) => (
        <span className="sa-cell-2">
          <Name empty={t.missing.notSet}>{o.owner_name}</Name>
          <Tech className="sa-muted">{o.owner_email}</Tech>
        </span>
      ),
      csv: (o) => o.owner_name ?? '',
    },
    { id: 'ownerEmail', header: tx.cols.ownerEmail, defaultHidden: true, cell: (o) => <Tech>{o.owner_email}</Tech>, csv: (o) => o.owner_email ?? '' },
    { id: 'phone', header: tx.cols.phone, defaultHidden: true, cell: (o) => <Tech>{o.phone}</Tech>, csv: (o) => o.phone ?? '' },
    { id: 'users', header: tx.cols.users, numeric: true, cell: (o) => fmt.count(o.users_count), csv: (o) => o.users_count },
    { id: 'account', header: tx.cols.account, cell: (o) => <AccountBadge office={o} />, csv: (o) => accountState(o) },
    { id: 'plan', header: tx.cols.plan, cell: (o) => <PlanName office={o} />, csv: (o) => (o.is_operator ? 'operator' : planName(o, lang) ?? '') },
    {
      id: 'subscription',
      header: tx.cols.subscription,
      cell: (o) => <SubscriptionBadge office={o} />,
      csv: (o) => (hasSubscription(o) ? o.billing.effective : ''),
    },
    { id: 'payment', header: tx.cols.payment, cell: (o) => <PaymentBadge office={o} /> },
    {
      id: 'price',
      header: tx.cols.price,
      csvHeader: tx.cols.priceCsv,
      numeric: true,
      cell: (o) => (o.is_operator ? <Dash reason={t.subscription.operator} quiet /> : <Money minor={o.billing.price_amount} currency={o.billing.price_currency} />),
      csv: (o) => (o.is_operator ? null : o.billing.price_amount / 100),
    },
    {
      id: 'until',
      header: tx.cols.until,
      csvHeader: tx.cols.untilCsv,
      sortable: true,
      sortDirs: ['asc'],
      cell: untilCell,
      csv: (o) => (hasSubscription(o) ? o.billing.entitled_until ?? '' : ''),
    },
    {
      id: 'aiCost',
      header: tx.cols.aiCost,
      csvHeader: tx.cols.aiCostCsv,
      numeric: true,
      sortable: true,
      sortDirs: ['desc'],
      cell: (o) => (
        <Money usd={o.ai_cost_month_usd} partial={o.ai_cost_month_unpriced} reason={o.ai_calls_month > 0 ? t.missing.unpriced : undefined} quiet />
      ),
      csv: (o) => o.ai_cost_month_usd,
    },
    { id: 'aiCalls', header: tx.cols.aiCalls, numeric: true, defaultHidden: true, cell: (o) => fmt.count(o.ai_calls_month), csv: (o) => o.ai_calls_month },
    {
      id: 'quota',
      header: tx.cols.quota,
      csvHeader: tx.cols.quotaCsv,
      minWidth: '8rem',
      cell: (o) => <QuotaBar pct={o.ai_quota_used_pct} compact emptyText={o.is_operator ? t.missing.noLimit : t.missing.noBudget} />,
      csv: (o) => o.ai_quota_used_pct,
    },
    {
      id: 'lastActivity',
      header: tx.cols.lastActivity,
      sortable: true,
      sortDirs: ['desc'],
      cell: (o) => (o.last_activity_at ? <Tech>{fmt.dateTime(o.last_activity_at)}</Tech> : <Dash reason={t.missing.notSeen} quiet />),
      csv: (o) => o.last_activity_at ?? '',
    },
    {
      id: 'registered',
      header: tx.cols.registered,
      defaultHidden: true,
      sortable: true,
      sortDirs: ['desc', 'asc'],
      cell: (o) => <Tech>{fmt.date(o.created_at)}</Tech>,
      csv: (o) => o.created_at,
    },
  ];

  const planOptions = (plans.data?.plans || []).map((pl) => ({
    value: pl.id,
    label: { he: pl.name_he, ar: pl.name_ar, en: pl.name_en }[lang] || pl.name_he || pl.id,
  }));

  return (
    <div className="sa-stack">
      <PageHeader title={t.nav.offices} subtitle={tx.subtitle} onRefresh={reload} refreshing={loading} updatedAt={loadedAt} />
      <FilterToolbar
        chips={CHIPS.map((c) => ({ id: c.id, label: tx.chips[c.id], count: chipCount[c.id] }))}
        activeChip={activeChip}
        onChip={(id) => {
          const chip = CHIPS.find((c) => c.id === id);
          nav.set({ status: chip?.status || null, billing: chip?.billing || null, page: null });
        }}
        search={{ value: q, onChange: (value) => nav.set({ q: value || null, page: null }), placeholder: tx.searchPlaceholder }}
        onReset={() => nav.set({ q: null, status: null, billing: null, plan: null, page: null })}
        canReset={filtered}
      >
        <FilterSelect
          label={tx.filterAccount}
          value={status}
          onChange={(value) => nav.set({ status: value || null, page: null })}
          options={STATUSES.map((s) => ({ value: s, label: t.account[s] }))}
        />
        <FilterSelect
          label={tx.filterSubscription}
          value={billing}
          onChange={(value) => nav.set({ billing: value || null, page: null })}
          options={BILLINGS.map((b) => ({ value: b, label: tx.billingFilter[b] }))}
        />
        {planOptions.length > 0 && (
          <FilterSelect label={tx.filterPlan} value={plan} onChange={(value) => nav.set({ plan: value || null, page: null })} options={planOptions} />
        )}
      </FilterToolbar>
      <DataTable
        caption={t.nav.offices}
        columns={columns}
        rows={data?.offices}
        rowKey={(o) => o.id}
        sort={SORT_TO_STATE[sort]}
        onSort={(s) => nav.set({ sort: stateToSort(s) === 'created_desc' ? null : stateToSort(s), page: null })}
        paging={{
          page,
          pageSize: size,
          total: data?.total ?? 0,
          onPage: (next) => nav.set({ page: next > 1 ? next : null }),
          onPageSize: (next) => nav.set({ size: next === 25 ? null : next, page: null }),
        }}
        storageKey="offices"
        onRowClick={(o) => nav.openOffice(o.id)}
        rowClass={(o) => (o.archived_at || o.status === 'suspended' ? 'sa-row-muted' : undefined)}
        rowActions={(o) => <ActionMenu label={t.table.rowActions(isolate(o.name))} groups={actions.groups(o)} />}
        csv={{ filename: 'offices', rows: async () => (await api.offices(filters)).offices }}
        loading={loading}
        error={error}
        onRetry={reload}
        filtered={filtered}
        empty={filtered ? undefined : <EmptyState compact icon="fa-building" title={tx.noOffices} />}
      />
      {actions.dialogs}
    </div>
  );
}
