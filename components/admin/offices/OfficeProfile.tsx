'use client';

// The profile of one office (`?m=offices&office=<id>&tab=<tab>`): header with the three state
// badges and the actions, then tabs — all from GET /api/admin/office.

import { useState } from 'react';
import type { AdminUser, AiCategory, OfficeDetail, OfficeLang, Payment, UsageTotals } from '@/lib/admin/api';
import { isolate, isolateLtr } from '@/lib/admin/format';
import { officesTexts } from '@/lib/admin/i18n/offices';
import { useLoad } from '@/lib/admin/useLoad';
import { useAdmin, useTexts } from '../AdminContext';
import { AuditTable } from '../AuditTable';
import {
  ActionMenu,
  BarChart,
  Card,
  Dash,
  DataTable,
  ErrorState,
  Field,
  Icon,
  KeyValue,
  KpiCard,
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
import { OfficeBadges, PlanName, SubscriptionBadge, hasSubscription } from './OfficeBadges';
import { useOfficeActions, type OfficeActionKind } from './OfficeActions';

const TAB_IDS = ['overview', 'users', 'subscription', 'billing', 'ai', 'limits', 'activity', 'settings'] as const;
type TabId = (typeof TAB_IDS)[number];
const TAB_ICONS: Record<TabId, string> = {
  overview: 'fa-gauge',
  users: 'fa-users',
  subscription: 'fa-id-card',
  billing: 'fa-receipt',
  ai: 'fa-microchip',
  limits: 'fa-gauge-high',
  activity: 'fa-clock-rotate-left',
  settings: 'fa-sliders',
};

type Reload = () => void;
type Actions = ReturnType<typeof useOfficeActions>;

export default function OfficeProfile({ tenantId }: { tenantId: string }) {
  const { api, nav, t, fmt } = useAdmin();
  const tx = useTexts(officesTexts);
  const { data, error, loading, reload, loadedAt } = useLoad(() => api.office(tenantId), [tenantId]);
  const toList = () => nav.set({ office: null, tab: null }, { push: true });
  const actions = useOfficeActions({
    onDone: (kind: OfficeActionKind) => (kind === 'reject' ? toList() : reload()),
  });
  const tab: TabId = TAB_IDS.includes(nav.params.tab as TabId) ? (nav.params.tab as TabId) : 'overview';
  const back = { label: tx.backToList, onClick: toList };

  if (!data) {
    return (
      <div className="sa-stack">
        <PageHeader title={<Tech mono>{tenantId}</Tech>} back={back} onRefresh={error ? reload : undefined} />
        {error ? <ErrorState error={error} onRetry={reload} /> : <LoadingSkeleton variant="cards" count={6} />}
      </div>
    );
  }

  const o = data.office;
  const primary: Array<{ kind: OfficeActionKind; label: string; icon: string }> = [
    { kind: 'approve', label: tx.act.approve, icon: 'fa-circle-check' },
    { kind: 'restore', label: tx.act.restore, icon: 'fa-rotate-left' },
    { kind: 'plan', label: tx.act.changePlan, icon: 'fa-layer-group' },
    { kind: 'payment', label: tx.act.recordPayment, icon: 'fa-receipt' },
    { kind: 'budget', label: tx.act.setBudget, icon: 'fa-gauge-high' },
  ];
  const primaryKinds = primary.map((x) => x.kind);

  return (
    <div className="sa-stack">
      <PageHeader
        back={back}
        title={<Name>{o.name}</Name>}
        subtitle={
          <div className="sa-stack-sm">
            <OfficeBadges office={o} />
            <div className="sa-meta">
              <span>
                <span className="sa-muted">{tx.cols.id}</span> <Tech mono>{o.id}</Tech>
              </span>
              <span>
                <span className="sa-muted">{tx.headPlan}</span> <PlanName office={o} />
              </span>
              <span>
                <span className="sa-muted">{tx.headRegistered}</span> <Tech>{fmt.date(o.created_at)}</Tech>
              </span>
              <span>
                <span className="sa-muted">{tx.headLastActivity}</span>{' '}
                {o.last_activity_at ? <Tech>{fmt.dateTime(o.last_activity_at)}</Tech> : <Dash reason={t.missing.notSeen} />}
              </span>
            </div>
          </div>
        }
        onRefresh={reload}
        refreshing={loading}
        updatedAt={loadedAt}
      >
        {primary
          .filter((x) => actions.can(x.kind, o))
          .map((x, i) => (
            <button key={x.kind} type="button" className={i === 0 && (x.kind === 'approve' || x.kind === 'restore') ? 'sa-btn sa-btn-primary' : 'sa-btn'} onClick={() => actions.open(x.kind, o)}>
              <Icon name={x.icon} /> {x.label}
            </button>
          ))}
        <ActionMenu
          variant="button"
          label={tx.act.moreMenu}
          buttonLabel={tx.act.moreMenu}
          groups={actions.groups(o, { omit: ['view', 'editDetails', 'audit', ...primaryKinds] }).filter((g) => !g.sensitive)}
        />
        <ActionMenu
          variant="button"
          label={tx.act.sensitiveMenu}
          buttonLabel={tx.act.sensitiveMenu}
          buttonIcon="fa-shield-halved"
          groups={actions.groups(o, { only: 'sensitive' })}
        />
      </PageHeader>

      {error !== null && <ErrorState error={error} onRetry={reload} compact />}

      <Tabs
        ariaLabel={tx.tabsAria}
        idPrefix="sa-office"
        active={tab}
        onChange={(id) => nav.set({ tab: id === 'overview' ? null : id })}
        tabs={TAB_IDS.map((id) => ({
          id,
          label: tx.tabs[id],
          icon: TAB_ICONS[id],
          count: id === 'users' ? data.users.length : undefined,
        }))}
      />
      <TabPanel idPrefix="sa-office" id={tab}>
        {tab === 'overview' && <OverviewTab d={data} />}
        {tab === 'users' && <UsersTab users={data.users} />}
        {tab === 'subscription' && <SubscriptionTab d={data} actions={actions} />}
        {tab === 'billing' && <BillingTab d={data} actions={actions} reload={reload} />}
        {tab === 'ai' && <AiTab d={data} />}
        {tab === 'limits' && <LimitsTab d={data} actions={actions} />}
        {tab === 'activity' && (
          <div className="sa-stack">
            <Note>{tx.activityHelp}</Note>
            <AuditTable rows={data.audit} caption={tx.tabs.activity} csvName={`office-audit-${o.id}`} maxHeight="none" />
          </div>
        )}
        {tab === 'settings' && <SettingsTab d={data} reload={reload} />}
      </TabPanel>
      {actions.dialogs}
    </div>
  );
}

// ---------------------------------------------------------------------------

function OverviewTab({ d }: { d: OfficeDetail }) {
  const { t, fmt } = useAdmin();
  const tx = useTexts(officesTexts);
  const o = d.office;
  const m = d.ai.month;
  const billed = hasSubscription(o);
  const terms = d.terms[0];
  const date = (iso: string | null) => (iso ? <Tech>{fmt.dateTime(iso)}</Tech> : <Dash />);
  return (
    <div className="sa-stack">
      <div className="sa-kpi-grid">
        <KpiCard label={tx.kUsers} icon="fa-users" value={fmt.count(o.users_count)} />
        <KpiCard
          label={tx.kPrice}
          icon="fa-tag"
          value={o.is_operator ? <Dash reason={t.subscription.operator} /> : <Money minor={o.billing.price_amount} currency={o.billing.price_currency} />}
        />
        <KpiCard
          label={tx.kAccess}
          icon="fa-calendar-check"
          value={
            !billed ? (
              <Dash reason={o.is_operator ? t.subscription.operator : t.subscription.none} />
            ) : o.billing.entitled_until ? (
              <Tech>{fmt.date(o.billing.entitled_until)}</Tech>
            ) : (
              <Dash reason={tx.kNoEnd} />
            )
          }
          sub={billed && o.billing.days_left !== null ? t.daysPhrase(o.billing.days_left) : undefined}
          tone={billed && o.billing.blocked ? 'danger' : billed && o.billing.in_grace ? 'warning' : undefined}
        />
        <KpiCard
          label={tx.kAiCost}
          icon="fa-microchip"
          value={<Money usd={m.cost_usd} partial={m.unpriced} reason={m.calls > 0 ? t.missing.unpriced : undefined} />}
          sub={
            m.cost_usd !== null ? (
              <Money ils={m.cost_ils} basis="estimated" reason={m.fx_missing ? t.missing.fx : undefined} />
            ) : undefined
          }
        />
        <KpiCard label={tx.kAiCalls} icon="fa-bolt" value={fmt.count(m.calls)} />
        <KpiCard
          label={tx.kLastPayment}
          icon="fa-receipt"
          value={o.last_paid_at ? <Tech>{fmt.date(o.last_paid_at)}</Tech> : <Dash reason={tx.kNeverPaid} />}
        />
      </div>
      <div className="sa-grid-2">
        <Card title={tx.detailsTitle}>
          <KeyValue
            columns={2}
            items={[
              { label: tx.dOwner, value: <Name empty={t.missing.notSet}>{o.owner_name}</Name> },
              { label: tx.dEmail, value: <Tech empty={t.missing.notSet}>{o.owner_email}</Tech> },
              { label: tx.dPhone, value: <Tech empty={t.missing.notSet}>{o.phone}</Tech> },
              { label: tx.dLang, value: o.preferred_lang ? t.langName[o.preferred_lang] : <Dash reason={t.missing.notSet} /> },
              { label: tx.dId, value: <Tech mono>{o.id}</Tech> },
              { label: tx.dDb, value: <Tech mono empty={t.missing.notSet}>{o.data_db_name}</Tech> },
              o.slug ? { label: tx.dSlug, value: <Tech mono>{o.slug}</Tech> } : null,
              { label: tx.dCreated, value: date(o.created_at) },
              { label: tx.dApproved, value: date(o.approved_at) },
              o.suspended_at ? { label: tx.dSuspended, value: date(o.suspended_at) } : null,
              o.suspend_reason ? { label: tx.dSuspendReason, value: <Name>{o.suspend_reason}</Name>, wide: true } : null,
              o.archived_at ? { label: tx.dArchived, value: date(o.archived_at) } : null,
              {
                label: tx.dTerms,
                wide: true,
                value: terms ? (
                  tx.termsLine(isolateLtr(terms.version), isolateLtr(fmt.dateTime(terms.accepted_at)), isolateLtr(terms.email))
                ) : (
                  <Dash reason={tx.noTerms} />
                ),
              },
              o.admin_note ? { label: tx.dAdminNote, value: <Name className="sa-pre">{o.admin_note}</Name>, wide: true } : null,
            ]}
          />
        </Card>
        <Card title={tx.quotaTitle} subtitle={fmt.month(m.month)}>
          <BudgetBlock d={d} />
        </Card>
      </div>
    </div>
  );
}

function BudgetBlock({ d }: { d: OfficeDetail }) {
  const { t, fmt } = useAdmin();
  const tx = useTexts(officesTexts);
  const m = d.ai.month;
  if (d.office.is_operator) return <Note>{tx.lOperator}</Note>;
  if (m.budget_usd === null) return <Note>{tx.lNoLimit}</Note>;
  return (
    <QuotaBar
      pct={m.used_pct}
      detail={t.quota.usedOf(isolateLtr(fmt.usd(m.cost_usd ?? 0)), isolateLtr(fmt.usd(m.budget_usd)))}
    />
  );
}

function UsersTab({ users }: { users: AdminUser[] }) {
  const { t, fmt } = useAdmin();
  const tx = useTexts(officesTexts);
  const columns: Column<AdminUser>[] = [
    { id: 'name', header: tx.uName, hideable: false, cell: (u) => <Name empty={t.missing.notSet}>{u.name}</Name>, csv: (u) => u.name ?? '' },
    { id: 'email', header: tx.uEmail, cell: (u) => <Tech>{u.email}</Tech>, csv: (u) => u.email ?? '' },
    { id: 'role', header: tx.uRole, cell: (u) => (t.role as Record<string, string>)[u.role] ?? <Tech>{u.role}</Tech>, csv: (u) => u.role },
    { id: 'joined', header: tx.uJoined, cell: (u) => (u.created_at ? <Tech>{fmt.date(u.created_at)}</Tech> : <Dash />), csv: (u) => u.created_at ?? '' },
    {
      id: 'last',
      header: tx.uLastSignIn,
      cell: (u) => (u.last_sign_in_at ? <Tech>{fmt.dateTime(u.last_sign_in_at)}</Tech> : <Dash reason={t.missing.noSession} />),
      csv: (u) => u.last_sign_in_at ?? '',
    },
  ];
  return (
    <div className="sa-stack">
      <Note icon="fa-key">
        {tx.usersHelp} {tx.resetNote}
      </Note>
      <DataTable caption={tx.tabs.users} columns={columns} rows={users} rowKey={(u) => u.id} maxHeight="none" />
    </div>
  );
}

const SUBSCRIPTION_HISTORY = ['office.plan_assign', 'office.approve', 'office.restore', 'office.suspend'];

function SubscriptionTab({ d, actions }: { d: OfficeDetail; actions: Actions }) {
  const { t, fmt } = useAdmin();
  const tx = useTexts(officesTexts);
  const o = d.office;
  const b = o.billing;
  const day = (iso: string | null) => (iso ? <Tech>{fmt.date(iso)}</Tech> : <Dash />);
  const history = d.audit.filter((r) => r.action.startsWith('billing.') || SUBSCRIPTION_HISTORY.includes(r.action));
  const kinds: OfficeActionKind[] = ['plan', 'price', 'trial', 'payment', 'reactivate', 'manualOn', 'manualOff', 'cancel'];
  const labels: Partial<Record<OfficeActionKind, string>> = {
    plan: tx.act.changePlan,
    price: tx.act.changePrice,
    trial: tx.act.extendTrial,
    payment: tx.act.recordPayment,
    reactivate: tx.act.reactivateSub,
    manualOn: tx.act.manualOn,
    manualOff: tx.act.manualOff,
    cancel: tx.act.cancelSub,
  };
  const available = kinds.filter((k) => actions.can(k, o));
  return (
    <div className="sa-stack">
      <Card
        title={tx.sTitle}
        actions={
          available.length > 0 ? (
            <div className="sa-row">
              {available.map((k) => (
                <button key={k} type="button" className="sa-btn sa-btn-sm" onClick={() => actions.open(k, o)}>
                  {labels[k]}
                </button>
              ))}
            </div>
          ) : undefined
        }
      >
        {o.is_operator ? (
          <Note>{tx.sOperator}</Note>
        ) : (
          <div className="sa-stack">
            {!hasSubscription(o) && <Note>{tx.sNotOpen}</Note>}
            {hasSubscription(o) && b.blocked && <Note tone="warning">{tx.sReadOnly}</Note>}
            <KeyValue
              columns={3}
              items={[
                { label: tx.sPlan, value: <PlanName office={o} /> },
                { label: tx.sType, value: (tx.sTypes as Record<string, string>)[b.plan] ?? <Tech>{b.plan}</Tech> },
                { label: tx.sState, value: <SubscriptionBadge office={o} /> },
                { label: tx.sStart, value: day(o.approved_at) },
                { label: tx.sTrialEnd, value: day(o.trial_ends_at) },
                { label: tx.sPaidUntil, value: day(o.paid_until) },
                { label: tx.sAccessUntil, value: b.entitled_until ? day(b.entitled_until) : <Dash reason={tx.kNoEnd} /> },
                {
                  label: tx.sDaysLeft,
                  value: b.days_left === null ? <Dash reason={tx.kNoEnd} /> : <span className={b.days_left < 0 ? 'sa-text-danger' : undefined}>{t.daysPhrase(b.days_left)}</span>,
                },
                { label: tx.sPrice, value: <Money minor={b.price_amount} currency={b.price_currency} /> },
                { label: tx.sExempt, value: b.status === 'manual' ? t.yes : t.no },
              ]}
            />
          </div>
        )}
      </Card>
      <Card title={tx.historyTitle} subtitle={tx.historyHelp} flush>
        <AuditTable rows={history} caption={tx.historyTitle} maxHeight="none" />
      </Card>
    </div>
  );
}

function BillingTab({ d, actions, reload }: { d: OfficeDetail; actions: Actions; reload: Reload }) {
  const { api, t, fmt, notify, notifyError } = useAdmin();
  const tx = useTexts(officesTexts);
  const o = d.office;
  const [note, setNote] = useState(o.billing_note || '');
  const [saving, setSaving] = useState(false);
  const name = isolate(o.name);

  const columns: Column<Payment>[] = [
    { id: 'date', header: tx.pDate, hideable: false, cell: (p) => <Tech>{fmt.dateTime(p.created_at)}</Tech>, csv: (p) => p.created_at },
    { id: 'amount', header: tx.pAmount, csvHeader: tx.pAmountCsv, numeric: true, cell: (p) => <Money minor={p.amount} currency={p.currency} />, csv: (p) => p.amount / 100 },
    { id: 'currency', header: tx.pCurrency, defaultHidden: true, cell: (p) => <Tech>{p.currency}</Tech>, csv: (p) => p.currency },
    {
      id: 'period',
      header: tx.pPeriod,
      cell: (p) =>
        p.period_start && p.period_end ? (
          <Tech>{t.period.range(fmt.date(p.period_start), fmt.date(p.period_end))}</Tech>
        ) : (
          <Dash />
        ),
    },
    { id: 'pstart', header: tx.pPeriodStart, defaultHidden: true, cell: (p) => (p.period_start ? <Tech>{fmt.date(p.period_start)}</Tech> : <Dash />), csv: (p) => p.period_start ?? '' },
    { id: 'pend', header: tx.pPeriodEnd, defaultHidden: true, cell: (p) => (p.period_end ? <Tech>{fmt.date(p.period_end)}</Tech> : <Dash />), csv: (p) => p.period_end ?? '' },
    { id: 'reference', header: tx.pReference, cell: (p) => <Tech>{p.reference}</Tech>, csv: (p) => p.reference ?? '' },
    { id: 'note', header: tx.pNote, wrap: true, cell: (p) => <Name>{p.note}</Name>, csv: (p) => p.note ?? '' },
    { id: 'method', header: tx.pMethod, cell: (p) => (p.method === 'manual' ? tx.methodManual : <Tech>{p.method}</Tech>), csv: (p) => p.method },
  ];

  const saveNote = async () => {
    setSaving(true);
    try {
      await api.billing({ tenantId: o.id, billingNote: note });
      notify('ok', (l) => officesTexts[l].billingNoteSaved(name));
      reload();
    } catch (err) {
      notifyError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="sa-stack">
      <Note>{tx.ledgerHelp}</Note>
      <Card
        title={tx.ledgerTitle}
        subtitle={d.payments.length >= 100 ? tx.ledgerLimit : undefined}
        flush
        actions={
          actions.can('payment', o) ? (
            <button type="button" className="sa-btn sa-btn-primary sa-btn-sm" onClick={() => actions.open('payment', o)}>
              <Icon name="fa-plus" /> {tx.act.recordPayment}
            </button>
          ) : undefined
        }
      >
        <DataTable
          caption={tx.ledgerTitle}
          columns={columns}
          rows={d.payments}
          rowKey={(p) => p.id}
          storageKey="office-payments"
          csv={{ filename: `payments-${o.id}` }}
          maxHeight="none"
          empty={<div className="sa-state sa-state-compact"><p className="sa-state-text">{tx.noPayments}</p></div>}
        />
      </Card>
      {!o.is_operator && (
        <Card title={tx.billingNoteTitle}>
          <form
            className="sa-stack-sm"
            onSubmit={(e) => {
              e.preventDefault();
              void saveNote();
            }}
          >
            <textarea className="sa-textarea" rows={2} value={note} aria-label={tx.billingNoteTitle} placeholder={tx.billingNotePlaceholder} onChange={(e) => setNote(e.target.value)} />
            <div className="sa-row">
              <button type="submit" className="sa-btn sa-btn-primary" disabled={saving || note === (o.billing_note || '')}>
                {saving ? t.saving : t.save}
              </button>
            </div>
          </form>
        </Card>
      )}
    </div>
  );
}

function AiTab({ d }: { d: OfficeDetail }) {
  const { t, fmt } = useAdmin();
  const tx = useTexts(officesTexts);
  const ai = d.ai;

  function usageColumns<R extends UsageTotals>(first: Column<R>[]): Column<R>[] {
    return [
      ...first,
      { id: 'calls', header: tx.aCalls, numeric: true, sortable: true, sortValue: (r) => r.calls, cell: (r) => fmt.count(r.calls) },
      { id: 'in', header: tx.aInput, numeric: true, sortable: true, sortValue: (r) => r.input_tokens, cell: (r) => fmt.count(r.input_tokens) },
      { id: 'out', header: tx.aOutput, numeric: true, sortable: true, sortValue: (r) => r.output_tokens, cell: (r) => fmt.count(r.output_tokens) },
      {
        id: 'cache',
        header: tx.aCache,
        numeric: true,
        cell: (r) => <Tech>{`${fmt.count(r.cache_read_tokens)} / ${fmt.count(r.cache_write_tokens)}`}</Tech>,
      },
      {
        id: 'usd',
        header: tx.aCostUsd,
        numeric: true,
        sortable: true,
        sortValue: (r) => r.cost_usd,
        cell: (r) => <Money usd={r.cost_usd} partial={r.unpriced} reason={t.missing.unpriced} />,
      },
      {
        id: 'ils',
        header: tx.aCostIls,
        numeric: true,
        cell: (r) => (
          <Money ils={r.cost_ils} basis="estimated" hideBasisTag reason={r.cost_usd === null ? t.missing.unpriced : r.fx_missing ? t.missing.fx : undefined} />
        ),
      },
    ];
  }

  const empty = <div className="sa-state sa-state-compact"><p className="sa-state-text">{tx.noUsage}</p></div>;
  const months = [...ai.by_month].sort((a, b) => a.month.localeCompare(b.month));

  return (
    <div className="sa-stack">
      <Note>
        {tx.aiRange(isolateLtr(fmt.day(ai.from)), isolateLtr(fmt.day(ai.to)))}. {tx.aiPerOffice}
      </Note>
      <Card>
        <BarChart
          title={tx.aiChart}
          labels={months.map((m) => fmt.month(m.month, 'short'))}
          series={[{ id: 'usd', label: tx.aCostUsd, values: months.map((m) => m.cost_usd) }]}
          formatValue={(n) => fmt.usd(n)}
          nullText={t.missing.unpriced}
          emptyText={tx.noUsage}
        />
      </Card>
      <Card title={tx.aiByMonth} flush>
        <DataTable
          caption={tx.aiByMonth}
          maxHeight="none"
          rows={ai.by_month}
          rowKey={(r) => r.month}
          empty={empty}
          columns={usageColumns<(typeof ai.by_month)[number]>([
            { id: 'month', header: tx.aMonth, hideable: false, sortable: true, sortValue: (r) => r.month, cell: (r) => fmt.month(r.month) },
          ])}
          defaultSort={{ key: 'month', dir: 'desc' }}
        />
      </Card>
      <Card title={tx.aiByModel} flush>
        <DataTable
          caption={tx.aiByModel}
          maxHeight="none"
          rows={ai.by_model}
          rowKey={(r) => r.model}
          empty={empty}
          columns={usageColumns<(typeof ai.by_model)[number]>([
            { id: 'model', header: tx.aModel, hideable: false, cell: (r) => <Tech mono>{r.model}</Tech> },
          ])}
        />
      </Card>
      <Card title={tx.aiByOperation} flush>
        <DataTable
          caption={tx.aiByOperation}
          maxHeight="none"
          rows={ai.by_feature}
          rowKey={(r) => r.feature}
          empty={empty}
          columns={usageColumns<(typeof ai.by_feature)[number]>([
            {
              id: 'category',
              header: tx.aCategory,
              hideable: false,
              cell: (r) => (t.aiCategory as Record<AiCategory, string>)[r.category] ?? <Tech>{r.category}</Tech>,
            },
            { id: 'feature', header: tx.aFeature, cell: (r) => <Tech mono>{r.feature}</Tech> },
          ])}
        />
      </Card>
    </div>
  );
}

function LimitsTab({ d, actions }: { d: OfficeDetail; actions: Actions }) {
  const { t, fmt } = useAdmin();
  const tx = useTexts(officesTexts);
  const o = d.office;
  const m = d.ai.month;
  return (
    <div className="sa-stack">
      <Card
        title={tx.lTitle(fmt.month(m.month))}
        actions={
          actions.can('budget', o) ? (
            <button type="button" className="sa-btn sa-btn-sm" onClick={() => actions.open('budget', o)}>
              <Icon name="fa-pen" /> {tx.lChange}
            </button>
          ) : undefined
        }
      >
        <div className="sa-stack">
          <BudgetBlock d={d} />
          {!o.is_operator && (
            <KeyValue
              columns={3}
              items={[
                { label: tx.lBudget, value: <Money usd={m.budget_usd} reason={t.missing.noLimit} /> },
                { label: tx.lSource, value: m.budget_source ? t.budgetSource[m.budget_source] : <Dash /> },
                { label: tx.lOwn, value: <Money usd={o.ai_budget_override_usd} reason={t.budgetSource.plan} /> },
                {
                  label: tx.lUsed,
                  value: <Money usd={m.cost_usd} partial={m.unpriced} reason={m.calls > 0 ? t.missing.unpriced : undefined} />,
                },
                {
                  label: tx.lRemaining,
                  value: <span className={m.remaining_usd !== null && m.remaining_usd < 0 ? 'sa-text-danger' : undefined}><Money usd={m.remaining_usd} reason={t.missing.noBudget} /></span>,
                },
                {
                  label: tx.lPolicy,
                  value: m.overage_policy ? (
                    <StatusBadge tone={m.overage_policy === 'block' ? 'warning' : 'neutral'} icon={m.overage_policy === 'block' ? 'fa-ban' : 'fa-forward'} quiet>
                      {t.policy[m.overage_policy]}
                    </StatusBadge>
                  ) : (
                    <Dash />
                  ),
                },
              ]}
            />
          )}
        </div>
      </Card>
      {!o.is_operator && <Note>{tx.lNotes}</Note>}
    </div>
  );
}

function SettingsTab({ d, reload }: { d: OfficeDetail; reload: Reload }) {
  const { api, t, notify, errorText } = useAdmin();
  const tx = useTexts(officesTexts);
  const o = d.office;
  const [name, setName] = useState(o.name);
  const [phone, setPhone] = useState(o.phone || '');
  const [lang, setLang] = useState<OfficeLang | ''>(o.preferred_lang || '');
  const [note, setNote] = useState(o.admin_note || '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const phoneOk = /^[0-9+\-(). ]{0,40}$/.test(phone);
  const nameOk = name.trim().length >= 1 && name.trim().length <= 120;
  const dirty = name.trim() !== o.name || phone.trim() !== (o.phone || '') || lang !== (o.preferred_lang || '') || note !== (o.admin_note || '');

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      const res = await api.officeUpdate({
        tenantId: o.id,
        ...(name.trim() !== o.name ? { name: name.trim() } : {}),
        ...(phone.trim() !== (o.phone || '') ? { phone: phone.trim() || null } : {}),
        ...(lang !== (o.preferred_lang || '') ? { preferredLang: lang || null } : {}),
        ...(note !== (o.admin_note || '') ? { adminNote: note || null } : {}),
      });
      const saved = isolate(res.office.name);
      notify('ok', (l) => (res.changed ? officesTexts[l].settingsSaved(saved) : officesTexts[l].nothingChanged));
      reload();
    } catch (err) {
      setError(err);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card title={tx.setTitle}>
      <form
        className="sa-stack sa-form-narrow"
        onSubmit={(e) => {
          e.preventDefault();
          if (dirty && nameOk && phoneOk) void save();
        }}
      >
        <div className="sa-grid-2">
          <Field label={tx.fName}>{(id) => <input id={id} className="sa-input" value={name} maxLength={120} required onChange={(e) => setName(e.target.value)} />}</Field>
          <Field label={tx.fPhone} hint={tx.fPhoneHint} error={!phoneOk ? t.errors.bad_value : undefined}>
            {(id) => <input id={id} className="sa-input" dir="ltr" type="tel" value={phone} maxLength={40} onChange={(e) => setPhone(e.target.value)} />}
          </Field>
          <Field label={tx.fLang}>
            {(id) => (
              <select id={id} className="sa-select" value={lang} onChange={(e) => setLang(e.target.value as OfficeLang | '')}>
                <option value="">{tx.fLangNone}</option>
                <option value="he">{t.langName.he}</option>
                <option value="ar">{t.langName.ar}</option>
                <option value="en">{t.langName.en}</option>
              </select>
            )}
          </Field>
        </div>
        <Field label={tx.fNote} hint={tx.fNoteHint}>
          {(id) => <textarea id={id} className="sa-textarea" rows={4} maxLength={4000} value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
        {error !== null && <Note tone="danger">{errorText(error)}</Note>}
        <div className="sa-row">
          <button type="submit" className="sa-btn sa-btn-primary" disabled={saving || !dirty || !nameOk || !phoneOk}>
            {saving ? t.saving : t.save}
          </button>
        </div>
      </form>
    </Card>
  );
}
