'use client';

// Plans and Pricing: the plans table (GET /api/admin/plans) and create / edit / activate /
// deactivate / archive (POST /api/admin/plan — an edit sends only the fields that changed).
// A plan is never deleted; it is archived. Changing a plan's price changes no office's price.
// URL parameters: none (the table is short and sorts in memory).

import { useState } from 'react';
import type { Lang } from '@/types';
import type { OveragePolicy, Plan, PlanBody, PlanStatus } from '@/lib/admin/api';
import { fromMinor, toMinor, toNumber, toWhole } from '@/lib/admin/clientRows';
import { isolate, isolateLtr } from '@/lib/admin/format';
import { plansTexts } from '@/lib/admin/i18n/plans';
import { useLoad } from '@/lib/admin/useLoad';
import { useAdmin, useTexts } from '../AdminContext';
import {
  ActionMenu,
  ConfirmDialog,
  Dash,
  DataTable,
  EmptyState,
  Field,
  Icon,
  Money,
  Name,
  Note,
  PageHeader,
  StatusBadge,
  Tech,
  type ActionGroup,
  type Column,
  type Tone,
} from '../ui';

type PlanRow = Plan & { offices_count: number };

type Current =
  | { kind: 'create' }
  | { kind: 'edit'; plan: PlanRow }
  | { kind: 'status'; plan: PlanRow; status: PlanStatus };

const STATUS_TONE: Record<PlanStatus, { tone: Tone; icon: string }> = {
  active: { tone: 'success', icon: 'fa-circle-check' },
  inactive: { tone: 'neutral', icon: 'fa-circle-pause' },
  archived: { tone: 'neutral', icon: 'fa-box-archive' },
};

const planLabel = (p: Plan, lang: Lang): string =>
  ({ he: p.name_he, ar: p.name_ar, en: p.name_en })[lang] || p.name_he || p.name_en || p.name_ar || p.id;

export default function PlansModule() {
  const { api, t, fmt, lang } = useAdmin();
  const tx = useTexts(plansTexts);
  const { data, error, loading, reload, loadedAt } = useLoad(() => api.plans(), []);
  const [current, setCurrent] = useState<Current | null>(null);
  const defaultId = data?.default_plan_id;

  const menu = (p: PlanRow): ActionGroup[] => {
    const isDefault = p.id === defaultId;
    return [
      {
        id: 'main',
        items: [
          { id: 'edit', label: tx.act.edit, icon: 'fa-pen', onSelect: () => setCurrent({ kind: 'edit', plan: p }) },
          ...(p.status === 'inactive'
            ? [{ id: 'activate', label: tx.act.activate, icon: 'fa-play', onSelect: () => setCurrent({ kind: 'status', plan: p, status: 'active' as PlanStatus }) }]
            : []),
          ...(p.status === 'archived'
            ? [{ id: 'unarchive', label: tx.act.unarchive, icon: 'fa-box-open', onSelect: () => setCurrent({ kind: 'status', plan: p, status: 'active' as PlanStatus }) }]
            : []),
        ],
      },
      {
        id: 'sensitive',
        sensitive: true,
        // The default plan is what every unassigned office is on: it is not switched off from here.
        items: isDefault
          ? []
          : [
              ...(p.status === 'active'
                ? [{ id: 'deactivate', label: tx.act.deactivate, icon: 'fa-pause', onSelect: () => setCurrent({ kind: 'status', plan: p, status: 'inactive' as PlanStatus }) }]
                : []),
              ...(p.status !== 'archived'
                ? [{ id: 'archive', label: tx.act.archive, icon: 'fa-box-archive', danger: true, onSelect: () => setCurrent({ kind: 'status', plan: p, status: 'archived' as PlanStatus }) }]
                : []),
            ],
      },
    ];
  };

  const columns: Column<PlanRow>[] = [
    {
      id: 'name',
      header: tx.cols.name,
      hideable: false,
      sortable: true,
      sortValue: (p) => planLabel(p, lang),
      minWidth: '12rem',
      wrap: true,
      cell: (p) => (
        <span className="sa-cell-2">
          <span className="sa-row">
            <Name className="sa-strong">{planLabel(p, lang)}</Name>
            {p.id === defaultId && (
              <StatusBadge tone="gold" icon="fa-star" title={tx.defaultHelp} quiet>
                {tx.defaultTag}
              </StatusBadge>
            )}
          </span>
          <Tech mono className="sa-muted">{p.id}</Tech>
        </span>
      ),
      csv: (p) => p.id,
    },
    { id: 'nameHe', header: tx.cols.nameHe, defaultHidden: true, cell: (p) => <Name>{p.name_he}</Name>, csv: (p) => p.name_he },
    { id: 'nameAr', header: tx.cols.nameAr, defaultHidden: true, cell: (p) => <Name>{p.name_ar}</Name>, csv: (p) => p.name_ar },
    { id: 'nameEn', header: tx.cols.nameEn, defaultHidden: true, cell: (p) => <Name>{p.name_en}</Name>, csv: (p) => p.name_en },
    {
      id: 'description',
      header: tx.cols.description,
      defaultHidden: true,
      wrap: true,
      minWidth: '14rem',
      cell: (p) => <Name empty={tx.noDescription}>{p.description}</Name>,
      csv: (p) => p.description,
    },
    {
      id: 'monthly',
      header: tx.cols.monthly,
      csvHeader: tx.cols.monthlyCsv,
      numeric: true,
      sortable: true,
      sortValue: (p) => p.monthly_price,
      cell: (p) => <Money minor={p.monthly_price} currency={p.currency} />,
      csv: (p) => p.monthly_price / 100,
    },
    {
      id: 'annual',
      header: tx.cols.annual,
      csvHeader: tx.cols.annualCsv,
      numeric: true,
      sortable: true,
      sortValue: (p) => p.annual_price,
      cell: (p) => <Money minor={p.annual_price} currency={p.currency} />,
      csv: (p) => p.annual_price / 100,
    },
    { id: 'currency', header: tx.cols.currency, defaultHidden: true, cell: (p) => <Tech>{p.currency}</Tech>, csv: (p) => p.currency },
    {
      id: 'users',
      header: tx.cols.users,
      cell: (p) => (
        <span>
          {tx.usersOf(isolateLtr(fmt.count(p.included_users)), p.max_users === null ? tx.noMax : isolateLtr(fmt.count(p.max_users)))}
        </span>
      ),
    },
    { id: 'included', header: tx.cols.includedCsv, defaultHidden: true, numeric: true, cell: (p) => fmt.count(p.included_users), csv: (p) => p.included_users },
    {
      id: 'max',
      header: tx.cols.maxCsv,
      defaultHidden: true,
      numeric: true,
      cell: (p) => (p.max_users === null ? <Dash reason={tx.noMax} quiet /> : fmt.count(p.max_users)),
      csv: (p) => p.max_users,
    },
    {
      id: 'ai',
      header: tx.cols.ai,
      csvHeader: tx.cols.aiCsv,
      numeric: true,
      sortable: true,
      sortValue: (p) => p.ai_budget_usd,
      cell: (p) => <Money usd={p.ai_budget_usd} reason={tx.noAiLimit} />,
      csv: (p) => p.ai_budget_usd,
    },
    { id: 'policy', header: tx.cols.policy, cell: (p) => t.policy[p.overage_policy] ?? <Tech mono>{p.overage_policy}</Tech>, csv: (p) => p.overage_policy },
    {
      id: 'status',
      header: tx.cols.status,
      sortable: true,
      sortValue: (p) => p.status,
      cell: (p) => <StatusBadge {...(STATUS_TONE[p.status] || STATUS_TONE.inactive)}>{t.planStatus[p.status] ?? p.status}</StatusBadge>,
      csv: (p) => p.status,
    },
    {
      id: 'offices',
      header: tx.cols.offices,
      numeric: true,
      sortable: true,
      sortDirs: ['desc', 'asc'],
      sortValue: (p) => p.offices_count,
      cell: (p) => fmt.count(p.offices_count),
      csv: (p) => p.offices_count,
    },
    { id: 'updated', header: tx.cols.updated, defaultHidden: true, cell: (p) => <Tech>{fmt.date(p.updated_at)}</Tech>, csv: (p) => p.updated_at },
    { id: 'created', header: tx.cols.created, defaultHidden: true, cell: (p) => <Tech>{fmt.date(p.created_at)}</Tech>, csv: (p) => p.created_at },
  ];

  const done = () => {
    setCurrent(null);
    reload();
  };

  return (
    <div className="sa-stack">
      <PageHeader title={t.nav.plans} subtitle={tx.subtitle} onRefresh={reload} refreshing={loading} updatedAt={loadedAt}>
        <button type="button" className="sa-btn sa-btn-primary" onClick={() => setCurrent({ kind: 'create' })}>
          <Icon name="fa-plus" /> {tx.newPlan}
        </button>
      </PageHeader>
      <Note icon="fa-tag">{tx.priceNote}</Note>
      <DataTable
        caption={t.nav.plans}
        columns={columns}
        rows={data?.plans}
        rowKey={(p) => p.id}
        storageKey="plans"
        onRowClick={(p) => setCurrent({ kind: 'edit', plan: p })}
        rowClass={(p) => (p.status === 'archived' ? 'sa-row-muted' : undefined)}
        rowActions={(p) => <ActionMenu label={t.table.rowActions(isolate(planLabel(p, lang)))} groups={menu(p)} />}
        csv={{ filename: 'plans' }}
        loading={loading}
        error={error}
        onRetry={reload}
        maxHeight="none"
        empty={<EmptyState compact icon="fa-layer-group" title={tx.noPlans} />}
      />
      <Note>
        {tx.fUsersNote} {tx.defaultHelp}
      </Note>
      {current?.kind === 'create' && <PlanForm key="new" plan={null} onClose={() => setCurrent(null)} onDone={done} />}
      {current?.kind === 'edit' && <PlanForm key={current.plan.id} plan={current.plan} onClose={() => setCurrent(null)} onDone={done} />}
      {current?.kind === 'status' && <PlanStatusDialog plan={current.plan} status={current.status} onClose={() => setCurrent(null)} onDone={done} />}
    </div>
  );
}

// ---------------------------------------------------------------------------

function PlanStatusDialog({ plan, status, onClose, onDone }: { plan: PlanRow; status: PlanStatus; onClose: () => void; onDone: () => void }) {
  const { api, notify, fmt, lang } = useAdmin();
  const tx = useTexts(plansTexts);
  const name = isolate(planLabel(plan, lang));
  const offices = isolateLtr(fmt.count(plan.offices_count));
  const archive = status === 'archived';
  const title =
    status === 'archived' ? tx.act.archive : status === 'inactive' ? tx.act.deactivate : plan.status === 'archived' ? tx.act.unarchive : tx.act.activate;
  const body =
    status === 'archived'
      ? tx.archiveBody(name, offices)
      : status === 'inactive'
        ? tx.deactivateBody(name, offices)
        : plan.status === 'archived'
          ? tx.unarchiveBody(name)
          : tx.activateBody(name);
  return (
    <ConfirmDialog
      open
      title={title}
      tone={archive ? 'sensitive' : 'default'}
      requireReason={archive}
      confirmLabel={title}
      body={body}
      onClose={onClose}
      onConfirm={async (reason) => {
        await api.plan({ id: plan.id, status, ...(reason ? { reason } : {}) });
        notify('ok', (l) => plansTexts[l].statusDone(isolate(planLabel(plan, l))));
        onDone();
      }}
    />
  );
}

const ID_OK = /^[a-z0-9][a-z0-9_-]{1,39}$/;

function PlanForm({ plan, onClose, onDone }: { plan: PlanRow | null; onClose: () => void; onDone: () => void }) {
  const { api, notify, t, fmt, lang } = useAdmin();
  const tx = useTexts(plansTexts);
  const creating = plan === null;

  // The form is mounted fresh per plan (keyed), starts from the plan as it is, and keeps what is
  // typed across a language switch.
  const [id, setId] = useState('');
  const [nameHe, setNameHe] = useState(plan?.name_he ?? '');
  const [nameAr, setNameAr] = useState(plan?.name_ar ?? '');
  const [nameEn, setNameEn] = useState(plan?.name_en ?? '');
  const [description, setDescription] = useState(plan?.description ?? '');
  const [monthly, setMonthly] = useState(plan ? fromMinor(plan.monthly_price) : '');
  const [annual, setAnnual] = useState(plan ? fromMinor(plan.annual_price) : '');
  const [currency, setCurrency] = useState(plan?.currency ?? 'ILS');
  const [included, setIncluded] = useState(String(plan?.included_users ?? 1));
  const [max, setMax] = useState(plan?.max_users === null || plan?.max_users === undefined ? '' : String(plan.max_users));
  const [ai, setAi] = useState(plan?.ai_budget_usd === null || plan?.ai_budget_usd === undefined ? '' : String(plan.ai_budget_usd));
  const [policy, setPolicy] = useState<OveragePolicy>(plan?.overage_policy ?? 'allow');
  const [status, setStatus] = useState<PlanStatus>('active');

  const idOk = id.trim() === '' || ID_OK.test(id.trim());
  const namesOk = !!(nameHe.trim() || nameAr.trim() || nameEn.trim());
  const monthlyValue = toMinor(monthly);
  const annualValue = annual.trim() === '' ? (monthlyValue === null ? null : monthlyValue * 12) : toMinor(annual);
  const annualOk = annual.trim() === '' || annualValue !== null;
  const currencyValue = currency.trim().toUpperCase();
  const currencyOk = /^[A-Z]{3}$/.test(currencyValue);
  const includedValue = toWhole(included);
  const includedOk = includedValue !== null && includedValue >= 1;
  const maxValue = max.trim() === '' ? null : toWhole(max);
  const maxOk = max.trim() === '' || (maxValue !== null && includedValue !== null && maxValue >= includedValue);
  const aiValue = ai.trim() === '' ? null : toNumber(ai);
  const aiOk = ai.trim() === '' || aiValue !== null;
  const valid = idOk && namesOk && monthlyValue !== null && annualOk && currencyOk && includedOk && maxOk && aiOk;

  /** create: every field; edit: only what differs from the plan */
  const body = (): PlanBody => {
    if (monthlyValue === null || includedValue === null) return {};
    if (!plan) {
      return {
        ...(id.trim() ? { id: id.trim() } : {}),
        nameHe: nameHe.trim(),
        nameAr: nameAr.trim(),
        nameEn: nameEn.trim(),
        description: description.trim(),
        monthlyPrice: monthlyValue,
        ...(annual.trim() !== '' && annualValue !== null ? { annualPrice: annualValue } : {}),
        currency: currencyValue,
        includedUsers: includedValue,
        maxUsers: maxValue,
        aiBudgetUsd: aiValue,
        overagePolicy: policy,
        status,
      };
    }
    const out: PlanBody = {};
    if (nameHe.trim() !== plan.name_he) out.nameHe = nameHe.trim();
    if (nameAr.trim() !== plan.name_ar) out.nameAr = nameAr.trim();
    if (nameEn.trim() !== plan.name_en) out.nameEn = nameEn.trim();
    if (description.trim() !== plan.description) out.description = description.trim();
    if (monthlyValue !== plan.monthly_price) out.monthlyPrice = monthlyValue;
    if (annualValue !== null && annualValue !== plan.annual_price) out.annualPrice = annualValue;
    if (currencyValue !== plan.currency) out.currency = currencyValue;
    if (includedValue !== plan.included_users) out.includedUsers = includedValue;
    if (maxValue !== plan.max_users) out.maxUsers = maxValue;
    if (aiValue !== plan.ai_budget_usd) out.aiBudgetUsd = aiValue;
    if (policy !== plan.overage_policy) out.overagePolicy = policy;
    return out;
  };
  const changes = valid ? body() : {};
  const changed = Object.keys(changes).length > 0;
  const priceChange = !creating && ('monthlyPrice' in changes || 'annualPrice' in changes || 'currency' in changes);
  const unit = currencyOk ? (currencyValue === 'ILS' ? '₪' : currencyValue) : '';
  const withUnit = (label: string) => (unit ? `${label} (${unit})` : label);

  return (
    <ConfirmDialog
      open
      size="lg"
      title={plan ? tx.editTitle(isolate(planLabel(plan, lang))) : tx.createTitle}
      tone={priceChange ? 'financial' : 'default'}
      requireReason={priceChange}
      confirmLabel={creating ? tx.createConfirm : t.save}
      confirmDisabled={!valid || !changed}
      onClose={onClose}
      onConfirm={async (reason) => {
        const res = await api.plan({ ...(plan ? { id: plan.id } : {}), ...changes, ...(reason ? { reason } : {}) });
        const saved = res.plan;
        notify('ok', (l) => (res.created ? plansTexts[l].created : plansTexts[l].saved)(isolate(planLabel(saved, l))));
        onDone();
      }}
    >
      <div className="sa-grid-3">
        <Field label={tx.fNameHe}>
          {(fid) => <input id={fid} className="sa-input" dir="rtl" lang="he" maxLength={80} value={nameHe} data-autofocus="" onChange={(e) => setNameHe(e.target.value)} />}
        </Field>
        <Field label={tx.fNameAr}>
          {(fid) => <input id={fid} className="sa-input" dir="rtl" lang="ar" maxLength={80} value={nameAr} onChange={(e) => setNameAr(e.target.value)} />}
        </Field>
        <Field label={tx.fNameEn}>
          {(fid) => <input id={fid} className="sa-input" dir="ltr" lang="en" maxLength={80} value={nameEn} onChange={(e) => setNameEn(e.target.value)} />}
        </Field>
      </div>
      {namesOk ? <div className="sa-field-hint">{tx.fNameHint}</div> : <div className="sa-field-error" role="alert">{tx.fNameMissing}</div>}
      {creating && (
        <Field label={tx.fId} hint={tx.fIdHint} error={!idOk ? tx.fIdBad : undefined}>
          {(fid) => <input id={fid} className="sa-input sa-mono" dir="ltr" maxLength={40} value={id} onChange={(e) => setId(e.target.value)} />}
        </Field>
      )}
      <Field label={tx.fDescription} hint={tx.fDescriptionHint}>
        {(fid) => <textarea id={fid} className="sa-textarea" rows={2} maxLength={1000} value={description} onChange={(e) => setDescription(e.target.value)} />}
      </Field>
      <div className="sa-grid-3">
        <Field label={withUnit(tx.fMonthly)} error={monthlyValue === null ? t.errors.bad_price : undefined}>
          {(fid) => <input id={fid} className="sa-input" type="number" min={0} step="0.01" dir="ltr" value={monthly} onChange={(e) => setMonthly(e.target.value)} />}
        </Field>
        <Field
          label={withUnit(tx.fAnnual)}
          hint={monthlyValue !== null && currencyOk ? tx.fAnnualHint(isolateLtr(fmt.money(monthlyValue * 12, currencyValue))) : tx.fAnnualHintPlain}
          error={!annualOk ? t.errors.bad_price : undefined}
        >
          {(fid) => <input id={fid} className="sa-input" type="number" min={0} step="0.01" dir="ltr" value={annual} onChange={(e) => setAnnual(e.target.value)} />}
        </Field>
        <Field label={tx.fCurrency} hint={tx.fCurrencyHint} error={!currencyOk ? tx.fCurrencyBad : undefined}>
          {(fid) => <input id={fid} className="sa-input sa-mono" dir="ltr" maxLength={3} value={currency} onChange={(e) => setCurrency(e.target.value)} />}
        </Field>
      </div>
      {priceChange && <Note tone="warning">{tx.priceChanged}</Note>}
      <div className="sa-grid-2">
        <Field label={tx.fIncluded} error={!includedOk ? t.errors.bad_value : undefined}>
          {(fid) => <input id={fid} className="sa-input" type="number" min={1} step={1} dir="ltr" value={included} onChange={(e) => setIncluded(e.target.value)} />}
        </Field>
        <Field label={tx.fMax} hint={tx.fMaxHint} error={!maxOk ? t.errors.bad_value : undefined}>
          {(fid) => <input id={fid} className="sa-input" type="number" min={1} step={1} dir="ltr" value={max} onChange={(e) => setMax(e.target.value)} />}
        </Field>
      </div>
      <div className="sa-field-hint">{tx.fUsersNote}</div>
      <div className="sa-grid-2">
        <Field label={tx.fAi} hint={tx.fAiHint} error={!aiOk ? t.errors.bad_value : undefined}>
          {(fid) => <input id={fid} className="sa-input" type="number" min={0} step="0.01" dir="ltr" value={ai} onChange={(e) => setAi(e.target.value)} />}
        </Field>
        <Field label={tx.fPolicy} hint={tx.fPolicyHint}>
          {(fid) => (
            <select id={fid} className="sa-select" value={policy} onChange={(e) => setPolicy(e.target.value as OveragePolicy)}>
              <option value="allow">{t.policy.allow}</option>
              <option value="block">{t.policy.block}</option>
            </select>
          )}
        </Field>
      </div>
      {creating && (
        <Field label={tx.fStatus} hint={tx.fStatusHint}>
          {(fid) => (
            <select id={fid} className="sa-select" value={status} onChange={(e) => setStatus(e.target.value as PlanStatus)}>
              <option value="active">{t.planStatus.active}</option>
              <option value="inactive">{t.planStatus.inactive}</option>
            </select>
          )}
        </Field>
      )}
    </ConfirmDialog>
  );
}
