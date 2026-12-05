'use client';

// Subscriptions: the open offices seen as subscriptions — plan, state, dates, price, exemption.
// One request (GET /api/admin/offices?status=active) holds every open office; the views, the search,
// the sort and the paging work on those rows in memory, so the counts always match the table.
// Every action is an office action (useOfficeActions) — the same dialogs as in Law Firms.
// URL parameters: q, state, plan, sort, page, size.

import type { BillingEffective, Office } from '@/lib/admin/api';
import { clampPage, pageOf, readSort, sortRows, writeSort, type SortValue } from '@/lib/admin/clientRows';
import { isolate } from '@/lib/admin/format';
import { subscriptionsTexts } from '@/lib/admin/i18n/subscriptions';
import { useLoad } from '@/lib/admin/useLoad';
import { useAdmin, useTexts } from '../AdminContext';
import { PaymentBadge, PlanName, SubscriptionBadge, hasSubscription, planName } from '../offices/OfficeBadges';
import { useOfficeActions } from '../offices/OfficeActions';
import {
  ActionMenu,
  Dash,
  DataTable,
  EmptyState,
  FilterSelect,
  FilterToolbar,
  Money,
  Name,
  Note,
  PageHeader,
  StatusBadge,
  Tech,
  type Column,
  type SortState,
} from '../ui';

/** "Expiring soon" = a trial or a paid period ending within this many days. */
export const SOON_DAYS = 14;

const STATES: BillingEffective[] = ['trialing', 'active', 'past_due', 'expired', 'canceled', 'manual'];
type View = '' | BillingEffective | 'soon';
const VIEWS: View[] = ['', ...STATES, 'soon'];
const SIZES = [25, 50, 100];
const DEFAULT_SORT: SortState = { key: 'daysLeft', dir: 'asc' };

export const endsSoon = (o: Office): boolean => {
  const b = o.billing;
  return (b.effective === 'trialing' || b.effective === 'active') && b.days_left !== null && b.days_left >= 0 && b.days_left <= SOON_DAYS;
};

const inView = (o: Office, view: View): boolean => (view === '' ? true : view === 'soon' ? endsSoon(o) : o.billing.effective === view);

const SORT_VALUES: Record<string, (o: Office) => SortValue> = {
  office: (o) => o.name,
  start: (o) => o.approved_at,
  trialEnd: (o) => o.trial_ends_at,
  paidUntil: (o) => o.paid_until,
  daysLeft: (o) => o.billing.days_left,
  price: (o) => o.billing.price_amount,
};

export default function SubscriptionsModule() {
  const { api, nav, t, fmt, lang } = useAdmin();
  const tx = useTexts(subscriptionsTexts);
  const p = nav.params;
  const q = p.q || '';
  const view = (VIEWS.includes(p.state as View) ? p.state : '') as View;
  const plan = p.plan || '';
  const sort = readSort(p.sort, DEFAULT_SORT, Object.keys(SORT_VALUES));
  const size = SIZES.includes(Number(p.size)) ? Number(p.size) : 25;
  const page = Math.max(1, Number(p.page) || 1);

  const { data, error, loading, reload, loadedAt } = useLoad(() => api.offices({ status: 'active' }), []);
  const actions = useOfficeActions({ onDone: () => reload() });

  const all = data ? data.offices.filter(hasSubscription) : null;
  const needle = q.trim().toLowerCase();
  const matches = (o: Office) =>
    (!plan || o.effective_plan_id === plan) &&
    (!needle || [o.name, o.owner_name, o.owner_email, o.id].some((v) => (v || '').toLowerCase().includes(needle)));
  const rows = all ? sortRows(all.filter((o) => inView(o, view) && matches(o)), sort, SORT_VALUES) : null;
  const filtered = !!(q || view || plan);
  const shownPage = clampPage(rows?.length ?? 0, page, size);

  const planOptions = Array.from(new Map((all || []).filter((o) => o.effective_plan_id).map((o) => [o.effective_plan_id as string, o])).values()).map(
    (o) => ({ value: o.effective_plan_id as string, label: planName(o, lang) || (o.effective_plan_id as string) }),
  );

  const day = (iso: string | null, reason: string) => (iso ? <Tech>{fmt.date(iso)}</Tech> : <Dash reason={reason} quiet />);

  const columns: Column<Office>[] = [
    {
      id: 'office',
      header: tx.cols.office,
      hideable: false,
      sortable: true,
      minWidth: '11rem',
      wrap: true,
      cell: (o) => (
        <span className="sa-cell-2">
          <Name className="sa-strong">{o.name}</Name>
          <Tech className="sa-muted">{o.owner_email}</Tech>
        </span>
      ),
      csv: (o) => o.name,
    },
    { id: 'officeId', header: tx.cols.officeId, defaultHidden: true, cell: (o) => <Tech mono truncate={14}>{o.id}</Tech>, csv: (o) => o.id },
    { id: 'plan', header: tx.cols.plan, cell: (o) => <PlanName office={o} />, csv: (o) => planName(o, lang) ?? '' },
    { id: 'state', header: tx.cols.state, cell: (o) => <SubscriptionBadge office={o} />, csv: (o) => o.billing.effective },
    { id: 'payment', header: tx.cols.payment, defaultHidden: true, cell: (o) => <PaymentBadge office={o} /> },
    {
      id: 'start',
      header: tx.cols.start,
      csvHeader: tx.cols.startCsv,
      sortable: true,
      sortDirs: ['desc', 'asc'],
      cell: (o) => day(o.approved_at, t.missing.notSet),
      csv: (o) => o.approved_at ?? '',
    },
    {
      id: 'trialEnd',
      header: tx.cols.trialEnd,
      sortable: true,
      cell: (o) => day(o.trial_ends_at, tx.noTrial),
      csv: (o) => o.trial_ends_at ?? '',
    },
    {
      id: 'paidUntil',
      header: tx.cols.paidUntil,
      sortable: true,
      cell: (o) => day(o.paid_until, tx.notPaidYet),
      csv: (o) => o.paid_until ?? '',
    },
    {
      id: 'accessUntil',
      header: tx.cols.accessUntil,
      defaultHidden: true,
      cell: (o) => day(o.billing.entitled_until, tx.noEnd),
      csv: (o) => o.billing.entitled_until ?? '',
    },
    {
      id: 'daysLeft',
      header: tx.cols.daysLeft,
      csvHeader: tx.cols.daysLeftCsv,
      sortable: true,
      cell: (o) =>
        o.billing.days_left === null ? (
          <Dash reason={tx.noEnd} />
        ) : (
          <span className={o.billing.days_left < 0 ? 'sa-text-danger' : undefined}>{t.daysPhrase(o.billing.days_left)}</span>
        ),
      csv: (o) => o.billing.days_left,
    },
    {
      id: 'price',
      header: tx.cols.price,
      csvHeader: tx.cols.priceCsv,
      numeric: true,
      sortable: true,
      sortDirs: ['desc', 'asc'],
      cell: (o) => <Money minor={o.billing.price_amount} currency={o.billing.price_currency} />,
      csv: (o) => o.billing.price_amount / 100,
    },
    {
      id: 'exempt',
      header: tx.cols.exempt,
      cell: (o) =>
        o.billing.status === 'manual' ? (
          <StatusBadge tone="gold" quiet>
            {tx.exemptYes}
          </StatusBadge>
        ) : (
          <span className="sa-muted">{t.no}</span>
        ),
      csv: (o) => o.billing.status === 'manual',
    },
    {
      id: 'access',
      header: tx.cols.access,
      defaultHidden: true,
      cell: (o) =>
        o.billing.blocked ? (
          <StatusBadge tone="danger" icon="fa-lock" quiet>
            {t.readOnly}
          </StatusBadge>
        ) : (
          <span className="sa-muted">{tx.accessFull}</span>
        ),
      csv: (o) => (o.billing.blocked ? 'read_only' : 'full'),
    },
  ];

  const menu = (o: Office) => [
    ...actions.groups(o, { only: 'main', omit: ['editDetails', 'approve', 'restore', 'unarchive'] }),
    ...actions.groups(o, { only: 'subscription' }),
    ...actions.groups(o, { only: 'sensitive', omit: ['reset', 'suspend', 'archive', 'reject'] }),
  ];

  return (
    <div className="sa-stack">
      <PageHeader title={t.nav.subscriptions} subtitle={tx.subtitle} onRefresh={reload} refreshing={loading} updatedAt={loadedAt} />
      <FilterToolbar
        chips={VIEWS.map((v) => ({
          id: v || 'all',
          label: tx.chips[v || 'all'],
          count: all ? all.filter((o) => inView(o, v)).length : null,
        }))}
        activeChip={view || 'all'}
        onChip={(id) => nav.set({ state: id === 'all' ? null : id, page: null })}
        search={{ value: q, onChange: (value) => nav.set({ q: value || null, page: null }), placeholder: tx.searchPlaceholder }}
        onReset={() => nav.set({ q: null, state: null, plan: null, page: null })}
        canReset={filtered}
      >
        {planOptions.length > 1 && (
          <FilterSelect label={tx.filterPlan} value={plan} onChange={(value) => nav.set({ plan: value || null, page: null })} options={planOptions} />
        )}
      </FilterToolbar>
      {view === 'soon' && <Note icon="fa-hourglass-half">{tx.soonHelp(SOON_DAYS)}</Note>}
      <DataTable
        caption={t.nav.subscriptions}
        columns={columns}
        rows={rows ? pageOf(rows, shownPage, size) : null}
        rowKey={(o) => o.id}
        sort={sort}
        onSort={(s) => nav.set({ sort: writeSort(s, DEFAULT_SORT), page: null })}
        paging={{
          page: shownPage,
          pageSize: size,
          total: rows?.length ?? 0,
          pageSizes: SIZES,
          onPage: (next) => nav.set({ page: next > 1 ? next : null }),
          onPageSize: (next) => nav.set({ size: next === 25 ? null : next, page: null }),
        }}
        storageKey="subscriptions"
        onRowClick={(o) => nav.openOffice(o.id, 'subscription')}
        rowClass={(o) => (o.billing.effective === 'past_due' ? 'sa-row-warn' : undefined)}
        rowActions={(o) => <ActionMenu label={t.table.rowActions(isolate(o.name))} groups={menu(o)} />}
        csv={{ filename: 'subscriptions', rows: () => rows || [] }}
        loading={loading}
        error={error}
        onRetry={reload}
        filtered={filtered}
        empty={filtered ? undefined : <EmptyState compact icon="fa-id-card" title={tx.noSubscriptions} />}
      />
      <Note>
        {tx.lapseNote} {tx.scopeNote}
      </Note>
      {actions.dialogs}
    </div>
  );
}
