'use client';

// Billing and Payments.
//   - The summary: GET /api/admin/overview for the reporting period (collected, payments) and for
//     how the offices stand now (monthly revenue, outstanding estimate, complimentary).
//   - Transactions: GET /api/admin/payments for the period, server paged, optionally one office.
//   - Outstanding / Upcoming / Complimentary: the open offices as they stand now
//     (GET /api/admin/offices?status=active, filtered in memory).
// Payments are manual ledger entries — there is no payment provider, so nothing here charges,
// refunds or retries. Recording a payment and every other action go through useOfficeActions.
// URL parameters: p, from, to (period) · tab · tenant · page · size.

import { useState } from 'react';
import type { Office, Payment } from '@/lib/admin/api';
import { sortRows } from '@/lib/admin/clientRows';
import { isolate, isolateLtr } from '@/lib/admin/format';
import { billingTexts, type BillingTexts } from '@/lib/admin/i18n/billing';
import { chargeTexts } from '@/lib/admin/i18n/charges';
import { periodParams, readPeriod } from '@/lib/admin/period';
import { useLoad } from '@/lib/admin/useLoad';
import { useAdmin, useTexts } from '../AdminContext';
import { SubscriptionBadge, hasSubscription } from '../offices/OfficeBadges';
import { useOfficeActions } from '../offices/OfficeActions';
import { CHARGE_STATUSES, ChargeCreateDialog, ChargesTab, type ChargeStatusFilter } from './Charges';
import {
  ActionMenu,
  Dash,
  DataTable,
  DateRangeSelector,
  Dialog,
  EmptyState,
  ErrorState,
  FilterSelect,
  FilterToolbar,
  Field,
  Icon,
  KpiCard,
  Money,
  Name,
  Note,
  PageHeader,
  StatusBadge,
  TabPanel,
  Tabs,
  Tech,
  type Column,
} from '../ui';

/** "Upcoming" = an active subscription whose paid period ends within this many days. */
const UPCOMING_DAYS = 14;
const TABS = ['transactions', 'charges', 'outstanding', 'upcoming', 'complimentary'] as const;
type Tab = (typeof TABS)[number];
const SIZES = [25, 50, 100];
const CSV_PAGE = 500;

const isOutstanding = (o: Office) =>
  o.billing.effective === 'past_due' || (o.billing.effective === 'expired' && !!(o.paid_until || o.last_paid_at));
const isUpcoming = (o: Office) =>
  o.billing.effective === 'active' && o.billing.days_left !== null && o.billing.days_left >= 0 && o.billing.days_left <= UPCOMING_DAYS;
const isComplimentary = (o: Office) => o.billing.effective === 'manual';

export default function BillingModule() {
  const { api, nav, t, fmt } = useAdmin();
  const tx = useTexts(billingTexts);
  const p = nav.params;
  const period = readPeriod(p);
  const tab: Tab = TABS.includes(p.tab as Tab) ? (p.tab as Tab) : 'transactions';
  const tenant = p.tenant || '';
  const size = SIZES.includes(Number(p.size)) ? Number(p.size) : 25;
  const page = Math.max(1, Number(p.page) || 1);

  const summary = useLoad(() => api.overview({ from: period.from, to: period.to }), [period.from, period.to]);
  const payQuery = { tenantId: tenant || undefined, from: period.from, to: period.to };
  const payments = useLoad(
    () => api.payments({ ...payQuery, limit: size, offset: (page - 1) * size }),
    [tenant, period.from, period.to, size, page],
  );
  const offices = useLoad(() => api.offices({ status: 'active' }), []);
  const tc = useTexts(chargeTexts);
  const cstatus: ChargeStatusFilter = (CHARGE_STATUSES as readonly string[]).includes(p.cstatus || '') ? (p.cstatus as ChargeStatusFilter) : '';
  const charges = useLoad(
    () => api.charges({ tenantId: tenant || undefined, status: cstatus || 'all', limit: size, offset: (page - 1) * size }),
    [tenant, cstatus, size, page],
  );
  const [charging, setCharging] = useState(false);
  const refresh = () => {
    summary.reload();
    payments.reload();
    offices.reload();
    charges.reload();
  };
  const actions = useOfficeActions({ onDone: refresh });

  // "Record a payment" from the page header: choose the office, then the shared payment dialog.
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState('');
  const payable = (offices.data?.offices || []).filter((o) => actions.can('payment', o));
  const startPayment = () => {
    const office = payable.find((o) => o.id === picked);
    if (!office) return;
    setPicking(false);
    actions.open('payment', office);
  };

  const open = offices.data ? offices.data.offices.filter(hasSubscription) : null;
  const lists: Record<Exclude<Tab, 'transactions' | 'charges'>, Office[] | null> = {
    outstanding: open && sortRows(open.filter(isOutstanding), { key: 'd', dir: 'asc' }, { d: (o) => o.billing.days_left }),
    upcoming: open && sortRows(open.filter(isUpcoming), { key: 'd', dir: 'asc' }, { d: (o) => o.billing.days_left }),
    complimentary: open && sortRows(open.filter(isComplimentary), { key: 'n', dir: 'asc' }, { n: (o) => o.name }),
  };

  const d = summary.data;
  const n = (value: number) => isolateLtr(fmt.count(value));

  /** every payment matching the period and the office filter, for the export */
  const allPayments = async (): Promise<Payment[]> => {
    const out: Payment[] = [];
    for (;;) {
      const res = await api.payments({ ...payQuery, limit: CSV_PAGE, offset: out.length });
      out.push(...res.payments);
      if (res.payments.length === 0 || out.length >= res.totals.count) return out;
    }
  };

  const payColumns: Column<Payment>[] = [
    { id: 'date', header: tx.cols.date, hideable: false, cell: (r) => <Tech>{fmt.dateTime(r.created_at)}</Tech>, csv: (r) => r.created_at },
    {
      id: 'office',
      header: tx.cols.office,
      minWidth: '13rem',
      wrap: true,
      cell: (r) =>
        r.office_name ? (
          <button type="button" className="sa-link" onClick={() => nav.openOffice(r.tenant_id, 'billing')}>
            <Name>{r.office_name}</Name>
          </button>
        ) : (
          <span className="sa-muted">{tx.officeGone}</span>
        ),
      csv: (r) => r.office_name ?? '',
    },
    { id: 'officeId', header: tx.cols.officeId, defaultHidden: true, cell: (r) => <Tech mono truncate={14}>{r.tenant_id}</Tech>, csv: (r) => r.tenant_id },
    {
      id: 'amount',
      header: tx.cols.amount,
      csvHeader: tx.cols.amountCsv,
      numeric: true,
      cell: (r) => <Money minor={r.amount} currency={r.currency} className="sa-strong" />,
      csv: (r) => r.amount / 100,
    },
    { id: 'currency', header: tx.cols.currency, cell: (r) => <Tech>{r.currency}</Tech>, csv: (r) => r.currency },
    {
      id: 'period',
      header: tx.cols.period,
      cell: (r) =>
        r.period_start && r.period_end ? (
          <Tech>{t.period.range(fmt.date(r.period_start), fmt.date(r.period_end))}</Tech>
        ) : (
          <Dash reason={tx.noPeriod} quiet />
        ),
    },
    { id: 'pstart', header: tx.cols.periodStart, defaultHidden: true, cell: (r) => (r.period_start ? <Tech>{fmt.date(r.period_start)}</Tech> : <Dash />), csv: (r) => r.period_start ?? '' },
    { id: 'pend', header: tx.cols.periodEnd, defaultHidden: true, cell: (r) => (r.period_end ? <Tech>{fmt.date(r.period_end)}</Tech> : <Dash />), csv: (r) => r.period_end ?? '' },
    { id: 'reference', header: tx.cols.reference, cell: (r) => <Tech empty={tx.noReference}>{r.reference}</Tech>, csv: (r) => r.reference ?? '' },
    { id: 'note', header: tx.cols.note, wrap: true, minWidth: '11rem', cell: (r) => <Name>{r.note}</Name>, csv: (r) => r.note ?? '' },
    { id: 'method', header: tx.cols.method, cell: (r) => (r.method === 'manual' ? tx.methodManual : <Tech mono>{r.method}</Tech>), csv: (r) => r.method },
    { id: 'id', header: tx.cols.id, defaultHidden: true, cell: (r) => <Tech mono truncate={14}>{r.id}</Tech>, csv: (r) => r.id },
  ];

  const totals = payments.data?.totals;
  const others = (totals?.by_currency || []).filter((c) => c.currency !== 'ILS');
  const officeOptions = (offices.data?.offices || []).filter((o) => !o.is_operator).map((o) => ({ value: o.id, label: o.name }));
  if (tenant && !officeOptions.some((o) => o.value === tenant)) officeOptions.push({ value: tenant, label: tenant });

  return (
    <div className="sa-stack">
      <PageHeader
        title={t.nav.billing}
        subtitle={tx.subtitle}
        onRefresh={refresh}
        refreshing={summary.loading || payments.loading || offices.loading}
        updatedAt={payments.loadedAt}
      >
        <DateRangeSelector value={period} onChange={(next) => nav.set({ ...periodParams(next), page: null })} />
        <button
          type="button"
          className="sa-btn sa-btn-primary"
          onClick={() => {
            setPicked(tenant && payable.some((o) => o.id === tenant) ? tenant : '');
            setPicking(true);
          }}
        >
          <Icon name="fa-plus" /> {tx.record}
        </button>
        <button type="button" className="sa-btn" onClick={() => setCharging(true)}>
          <Icon name="fa-file-invoice" /> {tc.add}
        </button>
      </PageHeader>
      {charging && (
        <ChargeCreateDialog
          open
          offices={payable}
          initialOffice={tenant && payable.some((o) => o.id === tenant) ? tenant : ''}
          onClose={() => setCharging(false)}
          onDone={() => {
            charges.reload();
            if (tab !== 'charges') nav.set({ tab: 'charges', page: null });
          }}
        />
      )}
      <Dialog
        open={picking}
        title={tx.record}
        onClose={() => setPicking(false)}
        footer={
          <>
            <button type="button" className="sa-btn" onClick={() => setPicking(false)}>
              {t.cancel}
            </button>
            <button type="button" className="sa-btn sa-btn-primary" disabled={!picked} onClick={startPayment}>
              {tx.recordContinue}
            </button>
          </>
        }
      >
        <div className="sa-stack">
          <Note>{tx.recordHelp}</Note>
          <Field label={tx.recordOffice}>
            {(id) => (
              <select id={id} className="sa-select" value={picked} onChange={(e) => setPicked(e.target.value)}>
                <option value="">{tx.recordChoose}</option>
                {payable.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.name}
                  </option>
                ))}
              </select>
            )}
          </Field>
        </div>
      </Dialog>
      <Note icon="fa-pen-to-square">{tx.manualNote}</Note>

      {summary.error && !d ? (
        <ErrorState error={summary.error} onRetry={summary.reload} compact />
      ) : (
        <div className="sa-kpi-grid">
          <KpiCard
            label={tx.kCollected}
            icon="fa-shekel-sign"
            loading={!d}
            value={d && <Money ils={d.revenue.collected} />}
            sub={d && d.revenue.collected_ex_vat !== d.revenue.collected ? tx.kCollectedExVat(isolateLtr(fmt.ils(d.revenue.collected_ex_vat))) : undefined}
            delta={d ? { current: d.revenue.collected, previous: d.revenue.collected_previous, goodWhen: 'up', previousText: isolateLtr(fmt.ils(d.revenue.collected_previous)) } : undefined}
          />
          <KpiCard
            label={tx.kPayments}
            icon="fa-receipt"
            loading={!d}
            value={d && fmt.count(d.revenue.payments_count)}
            delta={d ? { current: d.revenue.payments_count, previous: d.revenue.payments_count_previous, goodWhen: 'up', previousText: n(d.revenue.payments_count_previous) } : undefined}
          />
          <KpiCard label={tx.kMrr} icon="fa-arrows-rotate" loading={!d} value={d && <Money ils={d.revenue.mrr} />} sub={tx.kMrrSub} />
          <KpiCard
            label={tx.kOutstanding}
            icon="fa-triangle-exclamation"
            basis="estimated"
            loading={!d}
            tone={d && d.offices.outstanding > 0 ? 'warning' : undefined}
            value={d && <Money ils={d.revenue.outstanding_amount} basis="estimated" hideBasisTag />}
            sub={d ? tx.kOutstandingSub(n(d.offices.outstanding)) : undefined}
            onClick={() => nav.set({ tab: 'outstanding', page: null })}
          />
          <KpiCard
            label={tx.kComplimentary}
            icon="fa-hand"
            loading={!d}
            value={d && fmt.count(d.offices.complimentary)}
            sub={tx.kComplimentarySub}
            onClick={() => nav.set({ tab: 'complimentary', page: null })}
          />
        </div>
      )}
      {d && d.revenue.non_ils_payments > 0 && <Note tone="warning">{tx.nonIls(n(d.revenue.non_ils_payments))}</Note>}

      <Tabs
        ariaLabel={tx.tabsAria}
        idPrefix="billing"
        active={tab}
        onChange={(id) => nav.set({ tab: id === 'transactions' ? null : id, page: null })}
        tabs={[
          { id: 'transactions', label: tx.tabs.transactions, icon: 'fa-list', count: totals?.count ?? null },
          { id: 'charges', label: tc.tab, icon: 'fa-file-invoice', count: charges.data?.totals.open_count ?? null },
          { id: 'outstanding', label: tx.tabs.outstanding, icon: 'fa-triangle-exclamation', count: lists.outstanding?.length ?? null },
          { id: 'upcoming', label: tx.tabs.upcoming, icon: 'fa-calendar-day', count: lists.upcoming?.length ?? null },
          { id: 'complimentary', label: tx.tabs.complimentary, icon: 'fa-hand', count: lists.complimentary?.length ?? null },
        ]}
      />
      <TabPanel idPrefix="billing" id={tab}>
        {tab === 'charges' ? (
          <ChargesTab
            data={charges.data}
            loading={charges.loading}
            error={charges.error}
            onRetry={charges.reload}
            onChanged={charges.reload}
            offices={offices.data?.offices || []}
            officeOptions={officeOptions}
            actions={actions}
            status={cstatus}
            tenant={tenant}
            onFilter={(patch) => nav.set({ ...patch, page: null })}
            paging={{
              page,
              pageSize: size,
              pageSizes: SIZES,
              onPage: (next) => nav.set({ page: next > 1 ? next : null }),
              onPageSize: (next) => nav.set({ size: next === 25 ? null : next, page: null }),
            }}
          />
        ) : tab === 'transactions' ? (
          <div className="sa-stack">
            <FilterToolbar onReset={() => nav.set({ tenant: null, page: null })} canReset={!!tenant}>
              <FilterSelect label={tx.filterOffice} value={tenant} onChange={(value) => nav.set({ tenant: value || null, page: null })} options={officeOptions} />
            </FilterToolbar>
            <DataTable
              caption={tx.tabs.transactions}
              columns={payColumns}
              rows={payments.data?.payments}
              rowKey={(r) => r.id}
              paging={{
                page,
                pageSize: size,
                total: totals?.count ?? 0,
                pageSizes: SIZES,
                onPage: (next) => nav.set({ page: next > 1 ? next : null }),
                onPageSize: (next) => nav.set({ size: next === 25 ? null : next, page: null }),
              }}
              toolbar={
                totals ? (
                  <span className="sa-muted">
                    {tx.totalLine(n(totals.count), isolateLtr(fmt.ils(totals.amount_ils)))}
                    {others.map((c) => ` · ${tx.totalOther(n(c.count), isolateLtr(fmt.money(c.amount, c.currency)))}`).join('')}
                  </span>
                ) : undefined
              }
              storageKey="billing-payments"
              csv={{ filename: `payments-${period.from}-${period.to}`, rows: allPayments }}
              loading={payments.loading}
              error={payments.error}
              onRetry={payments.reload}
              filtered={!!tenant}
              empty={tenant ? undefined : <EmptyState compact icon="fa-receipt" title={tx.noPayments} />}
            />
          </div>
        ) : (
          <OfficeList
            kind={tab}
            rows={lists[tab]}
            loading={offices.loading}
            error={offices.error}
            onRetry={offices.reload}
            actions={actions}
            tx={tx}
          />
        )}
      </TabPanel>
      {actions.dialogs}
    </div>
  );
}

// ---------------------------------------------------------------------------

function OfficeList({
  kind,
  rows,
  loading,
  error,
  onRetry,
  actions,
  tx,
}: {
  kind: Exclude<Tab, 'transactions' | 'charges'>;
  rows: Office[] | null;
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  actions: ReturnType<typeof useOfficeActions>;
  tx: BillingTexts;
}) {
  const { nav, t, fmt } = useAdmin();

  const office: Column<Office> = {
    id: 'office',
    header: tx.oCols.office,
    hideable: false,
    minWidth: '13rem',
    wrap: true,
    cell: (o) => (
      <span className="sa-cell-2">
        <Name className="sa-strong">{o.name}</Name>
        <Tech className="sa-muted">{o.owner_email}</Tech>
      </span>
    ),
    csv: (o) => o.name,
  };
  const state: Column<Office> = { id: 'state', header: tx.oCols.state, cell: (o) => <SubscriptionBadge office={o} />, csv: (o) => o.billing.effective };
  const paidUntil: Column<Office> = {
    id: 'paidUntil',
    header: tx.oCols.paidUntil,
    cell: (o) => (o.paid_until ? <Tech>{fmt.date(o.paid_until)}</Tech> : <Dash reason={tx.neverPaid} quiet />),
    csv: (o) => o.paid_until ?? '',
  };
  const days: Column<Office> = {
    id: 'days',
    header: tx.oCols.days,
    csvHeader: tx.oCols.daysCsv,
    cell: (o) =>
      o.billing.days_left === null ? <Dash /> : <span className={o.billing.days_left < 0 ? 'sa-text-danger' : undefined}>{t.daysPhrase(o.billing.days_left)}</span>,
    csv: (o) => o.billing.days_left,
  };
  const price: Column<Office> = {
    id: 'price',
    header: tx.oCols.price,
    csvHeader: tx.oCols.priceCsv,
    numeric: true,
    cell: (o) => <Money minor={o.billing.price_amount} currency={o.billing.price_currency} />,
    csv: (o) => o.billing.price_amount / 100,
  };
  const due: Column<Office> = {
    id: 'due',
    header: tx.oCols.due,
    csvHeader: tx.oCols.dueCsv,
    numeric: true,
    cell: (o) => <Money minor={o.billing.price_amount} currency={o.billing.price_currency} basis="estimated" />,
    csv: (o) => o.billing.price_amount / 100,
  };
  const lastPaid: Column<Office> = {
    id: 'lastPaid',
    header: tx.oCols.lastPaid,
    cell: (o) => (o.last_paid_at ? <Tech>{fmt.date(o.last_paid_at)}</Tech> : <Dash reason={tx.neverPaid} quiet />),
    csv: (o) => o.last_paid_at ?? '',
  };
  const access: Column<Office> = {
    id: 'access',
    header: tx.oCols.access,
    cell: (o) =>
      o.billing.blocked ? (
        <StatusBadge tone="danger" icon="fa-lock" quiet>
          {t.readOnly}
        </StatusBadge>
      ) : (
        <span className="sa-muted">{tx.accessFull}</span>
      ),
    csv: (o) => (o.billing.blocked ? 'read_only' : 'full'),
  };
  const note: Column<Office> = {
    id: 'note',
    header: tx.oCols.note,
    wrap: true,
    minWidth: '14rem',
    cell: (o) => <Name empty={tx.noNote}>{o.billing_note}</Name>,
    csv: (o) => o.billing_note ?? '',
  };

  const record: Column<Office> = {
    id: 'record',
    header: tx.record,
    hideable: false,
    minWidth: '8rem',
    cell: (o) =>
      actions.can('payment', o) ? (
        <button
          type="button"
          className="sa-btn sa-btn-sm"
          onClick={(e) => {
            e.stopPropagation();
            actions.open('payment', o);
          }}
        >
          {tx.record}
        </button>
      ) : null,
  };

  const columns: Record<typeof kind, Column<Office>[]> = {
    outstanding: [office, state, paidUntil, days, due, lastPaid, access, record],
    upcoming: [office, state, paidUntil, days, price, lastPaid, record],
    complimentary: [office, state, price, lastPaid, note],
  };
  const help = { outstanding: tx.outstandingHelp, upcoming: tx.upcomingHelp(UPCOMING_DAYS), complimentary: tx.complimentaryHelp }[kind];
  const emptyText = { outstanding: tx.noOutstanding, upcoming: tx.noUpcoming(UPCOMING_DAYS), complimentary: tx.noComplimentary }[kind];

  const menu = (o: Office) => [
    ...actions.groups(o, { only: 'main', omit: ['editDetails', 'approve', 'restore', 'unarchive'] }),
    ...actions.groups(o, { only: 'subscription', omit: ['plan', 'budget'] }),
    ...actions.groups(o, { only: 'sensitive', omit: ['reset', 'suspend', 'archive', 'reject'] }),
  ];

  return (
    <div className="sa-stack">
      <Note>
        {help} {tx.asOfNow}
      </Note>
      <DataTable
        caption={tx.tabs[kind]}
        columns={columns[kind]}
        rows={rows}
        rowKey={(o) => o.id}
        storageKey={`billing-${kind}`}
        onRowClick={(o) => nav.openOffice(o.id, 'billing')}
        rowActions={(o) => <ActionMenu label={t.table.rowActions(isolate(o.name))} groups={menu(o)} />}
        csv={{ filename: `billing-${kind}` }}
        loading={loading}
        error={error}
        onRetry={onRetry}
        maxHeight="none"
        empty={<EmptyState compact icon="fa-circle-check" title={emptyText} />}
      />
    </div>
  );
}
