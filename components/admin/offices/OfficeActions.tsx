'use client';

// Everything that can be DONE to an office, in one place: the menu entries and the dialogs behind
// them. Used by the Law Firms table and the office profile; any other module that lists offices
// (Subscriptions) uses the same hook, so an action looks and behaves the same everywhere.
//
//   const actions = useOfficeActions({ onDone: () => reload() });
//   …
//   <ActionMenu label={t.table.rowActions(isolate(o.name))} groups={actions.groups(o)} />
//   <ActionMenu … groups={actions.groups(o, { only: 'subscription' })} />       // subscription matters only
//   <button className="sa-btn" onClick={() => actions.open('payment', o)}>…</button>
//   {actions.dialogs}                       // render ONCE, anywhere in the module
//
// useOfficeActions({ onDone })
//   onDone(kind, office)   called after an action succeeded — reload your data there.
//                          The sidebar counters are refreshed by the hook itself.
// returns
//   groups(office, { only?, omit? })   ActionGroup[] for <ActionMenu>, already filtered by what the
//                                      office's state allows. only: 'subscription' | 'sensitive' | 'main';
//                                      omit: action ids to leave out (e.g. ['view'] inside the profile)
//   open(kind, office)                 open one action's dialog directly
//   can(kind, office)                  is the action available for this office now?
//   dialogs                            the dialog element
//
// Every action goes through ConfirmDialog. A reason is REQUIRED for: reject, suspend, archive, manual
// activation, price change, trial extension, a payment whose amount differs from the default, and a
// plan change that also applies the plan's price — exactly what the API refuses without one.

import { useEffect, useState, type ReactNode } from 'react';
import type { Lang } from '@/types';
import type { AdminApi, Office, PlansResponse } from '@/lib/admin/api';
import { isolate, isolateLtr } from '@/lib/admin/format';
import { officesTexts, type OfficesTexts } from '@/lib/admin/i18n/offices';
import { useAdmin, useTexts } from '../AdminContext';
import { ConfirmDialog, Field, Note, type ActionGroup, type ActionItem } from '../ui';

export type OfficeActionKind =
  | 'view'
  | 'editDetails'
  | 'audit'
  | 'approve'
  | 'restore'
  | 'reject'
  | 'suspend'
  | 'archive'
  | 'unarchive'
  | 'reset'
  | 'manualOn'
  | 'manualOff'
  | 'cancel'
  | 'reactivate'
  | 'payment'
  | 'price'
  | 'trial'
  | 'plan'
  | 'budget';

/** What the office's state allows. The API enforces the same rules; this only hides what would fail. */
export function canOfficeAction(kind: OfficeActionKind, o: Office): boolean {
  const archived = !!o.archived_at;
  const billable = !o.is_operator && !archived && o.status !== 'pending';
  switch (kind) {
    case 'view':
    case 'editDetails':
    case 'audit':
      return true;
    case 'approve':
      return o.status === 'pending' && !archived;
    case 'restore':
      return o.status === 'suspended' && !archived;
    case 'reject':
      return o.status === 'pending' && !o.is_operator;
    case 'suspend':
      return o.status === 'active' && !o.is_operator && !archived;
    case 'archive':
      return (o.status === 'suspended' || o.status === 'pending') && !o.is_operator && !archived;
    case 'unarchive':
      return archived;
    case 'reset':
      return !archived && o.status !== 'pending';
    case 'manualOn':
      return billable && o.billing.status !== 'manual';
    case 'manualOff':
      return billable && o.billing.status === 'manual';
    case 'cancel':
      return billable && (o.billing.status === 'trialing' || o.billing.status === 'active');
    case 'reactivate':
      return billable && o.billing.status === 'canceled';
    case 'payment':
    case 'price':
      return billable;
    case 'trial':
      return billable && o.billing.status === 'trialing';
    case 'plan':
    case 'budget':
      return !o.is_operator && !archived;
    default:
      return false;
  }
}

interface Current {
  kind: OfficeActionKind;
  office: Office;
}

export function useOfficeActions({ onDone }: { onDone?: (kind: OfficeActionKind, office: Office) => void } = {}) {
  const { nav } = useAdmin();
  const tx = useTexts(officesTexts);
  const [current, setCurrent] = useState<Current | null>(null);

  const open = (kind: OfficeActionKind, office: Office) => {
    if (kind === 'view') nav.openOffice(office.id);
    else if (kind === 'editDetails') nav.openOffice(office.id, 'settings');
    else if (kind === 'audit') nav.openOffice(office.id, 'activity');
    else setCurrent({ kind, office });
  };

  const groups = (
    office: Office,
    options: { only?: 'main' | 'subscription' | 'sensitive'; omit?: OfficeActionKind[] } = {},
  ): ActionGroup[] => {
    const item = (kind: OfficeActionKind, label: string, icon: string, extra: Partial<ActionItem> = {}): ActionItem | null =>
      canOfficeAction(kind, office) && !options.omit?.includes(kind)
        ? { id: kind, label, icon, onSelect: () => open(kind, office), ...extra }
        : null;
    const keep = (items: Array<ActionItem | null>) => items.filter((x): x is ActionItem => x !== null);
    const noEmail = !office.owner_email;
    const all: ActionGroup[] = [
      {
        id: 'main',
        items: keep([
          item('view', tx.act.view, 'fa-eye'),
          item('editDetails', tx.act.editDetails, 'fa-pen'),
          item('approve', tx.act.approve, 'fa-circle-check'),
          item('restore', tx.act.restore, 'fa-rotate-left'),
          item('unarchive', tx.act.unarchive, 'fa-box-open'),
          item('audit', tx.act.audit, 'fa-clock-rotate-left'),
        ]),
      },
      {
        id: 'subscription',
        label: tx.act.groupSubscription,
        items: keep([
          item('plan', tx.act.changePlan, 'fa-layer-group'),
          item('price', tx.act.changePrice, 'fa-tag'),
          item('trial', tx.act.extendTrial, 'fa-calendar-plus'),
          item('payment', tx.act.recordPayment, 'fa-receipt'),
          item('reactivate', tx.act.reactivateSub, 'fa-play'),
          item('budget', tx.act.setBudget, 'fa-gauge-high'),
        ]),
      },
      {
        id: 'sensitive',
        sensitive: true,
        items: keep([
          item('manualOn', tx.act.manualOn, 'fa-hand'),
          item('manualOff', tx.act.manualOff, 'fa-hand'),
          item('cancel', tx.act.cancelSub, 'fa-circle-stop'),
          item('reset', tx.act.resetLink, 'fa-key', noEmail ? { disabled: true, hint: tx.act.noOwnerEmail } : {}),
          item('suspend', tx.act.suspend, 'fa-ban', { danger: true }),
          item('archive', tx.act.archive, 'fa-box-archive', { danger: true }),
          item('reject', tx.act.reject, 'fa-trash-can', { danger: true }),
        ]),
      },
    ];
    return options.only ? all.filter((g) => g.id === options.only) : all;
  };

  const dialogs: ReactNode = current ? (
    <OfficeActionDialog
      key={`${current.kind}:${current.office.id}`}
      current={current}
      onClose={() => setCurrent(null)}
      onDone={(kind, office) => {
        setCurrent(null);
        onDone?.(kind, office);
      }}
    />
  ) : null;

  return { groups, open, can: canOfficeAction, dialogs };
}

// ---------------------------------------------------------------------------

interface SimpleSpec {
  title: string;
  body: (tx: OfficesTexts, name: string, email: string) => string;
  tone: 'default' | 'sensitive' | 'financial';
  requireReason: boolean;
  run: (api: AdminApi, tenantId: string, reason: string) => Promise<unknown>;
  done: (tx: OfficesTexts, name: string, email: string) => string;
  note?: (tx: OfficesTexts) => string;
}

const opt = (reason: string) => (reason ? { reason } : {});

function simpleSpec(kind: OfficeActionKind, tx: OfficesTexts): SimpleSpec | null {
  switch (kind) {
    case 'approve':
      return { title: tx.act.approve, body: (x, n) => x.approveBody(n), tone: 'default', requireReason: false, run: (api, tenantId, reason) => api.approve({ tenantId, ...opt(reason) }), done: (x, n) => x.approved(n) };
    case 'restore':
      return { title: tx.act.restore, body: (x, n) => x.restoreBody(n), tone: 'default', requireReason: false, run: (api, tenantId, reason) => api.approve({ tenantId, ...opt(reason) }), done: (x, n) => x.restored(n) };
    case 'reject':
      return { title: tx.act.reject, body: (x, n) => x.rejectBody(n), tone: 'sensitive', requireReason: true, run: (api, tenantId, reason) => api.reject({ tenantId, reason }), done: (x, n) => x.rejected(n) };
    case 'suspend':
      return { title: tx.act.suspend, body: (x, n) => x.suspendBody(n), tone: 'sensitive', requireReason: true, run: (api, tenantId, reason) => api.deactivate({ tenantId, reason }), done: (x, n) => x.suspended(n) };
    case 'archive':
      return { title: tx.act.archive, body: (x, n) => x.archiveBody(n), tone: 'sensitive', requireReason: true, run: (api, tenantId, reason) => api.archive({ tenantId, reason }), done: (x, n) => x.archived(n) };
    case 'unarchive':
      return { title: tx.act.unarchive, body: (x, n) => x.unarchiveBody(n), tone: 'default', requireReason: false, run: (api, tenantId, reason) => api.unarchive({ tenantId, ...opt(reason) }), done: (x, n) => x.unarchived(n) };
    case 'reset':
      return { title: tx.act.resetLink, body: (x, n, e) => x.resetBody(n, e), tone: 'sensitive', requireReason: false, run: (api, tenantId, reason) => api.resetPassword({ tenantId, ...opt(reason) }), done: (x, _n, e) => x.resetSent(e), note: (x) => x.resetNote };
    case 'manualOn':
      return { title: tx.act.manualOn, body: (x, n) => x.manualOnBody(n), tone: 'financial', requireReason: true, run: (api, tenantId, reason) => api.billing({ tenantId, manual: true, reason }), done: (x, n) => x.manualOnDone(n) };
    case 'manualOff':
      return { title: tx.act.manualOff, body: (x, n) => x.manualOffBody(n), tone: 'financial', requireReason: false, run: (api, tenantId, reason) => api.billing({ tenantId, manual: false, ...opt(reason) }), done: (x, n) => x.manualOffDone(n) };
    case 'cancel':
      return { title: tx.act.cancelSub, body: (x, n) => x.cancelBody(n), tone: 'sensitive', requireReason: false, run: (api, tenantId, reason) => api.billing({ tenantId, cancel: true, ...opt(reason) }), done: (x, n) => x.cancelDone(n) };
    case 'reactivate':
      return { title: tx.act.reactivateSub, body: (x, n) => x.reactivateBody(n), tone: 'default', requireReason: false, run: (api, tenantId, reason) => api.billing({ tenantId, reactivate: true, ...opt(reason) }), done: (x, n) => x.reactivateDone(n) };
    default:
      return null;
  }
}

const toAgorot = (shekels: string): number | null => {
  const n = Number(shekels.replace(',', '.'));
  return shekels.trim() !== '' && Number.isFinite(n) && n >= 0 ? Math.round(n * 100) : null;
};

function OfficeActionDialog({
  current,
  onClose,
  onDone,
}: {
  current: Current;
  onClose: () => void;
  onDone: (kind: OfficeActionKind, office: Office) => void;
}) {
  const { api, notify, refreshCounters, fmt, lang, t } = useAdmin();
  const tx = useTexts(officesTexts);
  const { kind, office } = current;
  const name = isolate(office.name);
  const email = isolateLtr(office.owner_email || '—');
  const monthly = office.billing.price_amount;

  // Form state of the dialogs that have fields. Each dialog is mounted fresh (keyed), so these
  // start from the office as it is now and survive a language switch while open.
  const [period, setPeriod] = useState<'1' | '12' | 'other'>('1');
  const [monthsText, setMonthsText] = useState('3');
  const months = period === 'other' ? Number(monthsText) : Number(period);
  const monthsOk = Number.isInteger(months) && months >= 1 && months <= 60;
  const defaultAmount = monthsOk ? monthly * months : null;
  const [amountText, setAmountText] = useState<string | null>(null);
  const amountShown = amountText ?? (defaultAmount === null ? '' : String(defaultAmount / 100));
  const amount = toAgorot(amountShown);
  const [reference, setReference] = useState('');
  const [note, setNote] = useState('');
  const [priceText, setPriceText] = useState(String(monthly / 100));
  const [daysText, setDaysText] = useState('3');
  const [planId, setPlanId] = useState(office.plan_id || '');
  const [applyPrice, setApplyPrice] = useState(false);
  const [plans, setPlans] = useState<PlansResponse | null>(null);
  const [plansError, setPlansError] = useState(false);
  const [ownBudget, setOwnBudget] = useState(office.ai_budget_override_usd !== null);
  const [budgetText, setBudgetText] = useState(
    office.ai_budget_override_usd !== null ? String(office.ai_budget_override_usd) : '',
  );

  useEffect(() => {
    if (kind !== 'plan') return;
    let live = true;
    api
      .plans()
      .then((res) => live && setPlans(res))
      .catch(() => live && setPlansError(true));
    return () => {
      live = false;
    };
  }, [kind, api]);

  const finish = (text: (l: Lang) => string) => {
    notify('ok', text);
    refreshCounters();
    onDone(kind, office);
  };

  const spec = simpleSpec(kind, tx);
  if (spec) {
    return (
      <ConfirmDialog
        open
        title={spec.title}
        tone={spec.tone}
        requireReason={spec.requireReason}
        confirmLabel={spec.title}
        body={spec.body(tx, name, email)}
        onClose={onClose}
        onConfirm={async (reason) => {
          await spec.run(api, office.id, reason);
          finish((l) => spec.done(officesTexts[l], name, email));
        }}
      >
        {spec.note && <Note>{spec.note(tx)}</Note>}
      </ConfirmDialog>
    );
  }

  if (kind === 'payment') {
    const differs = amount !== null && defaultAmount !== null && amount !== defaultAmount;
    return (
      <ConfirmDialog
        open
        title={tx.paymentTitle}
        tone="financial"
        requireReason={differs}
        confirmLabel={tx.paymentConfirm}
        confirmDisabled={!monthsOk || amount === null}
        body={tx.paymentFor(name)}
        onClose={onClose}
        onConfirm={async (reason) => {
          await api.billing({
            tenantId: office.id,
            months,
            ...(differs && amount !== null ? { amount } : {}),
            ...(reference.trim() ? { reference: reference.trim() } : {}),
            ...(note.trim() ? { note: note.trim() } : {}),
            ...opt(reason),
          });
          finish((l) => officesTexts[l].paymentDone(name));
        }}
      >
        <Note>{tx.paymentIntro}</Note>
        <div className="sa-grid-2">
          <Field label={tx.paymentPeriod}>
            {(id) => (
              <select
                id={id}
                className="sa-select"
                value={period}
                data-autofocus=""
                onChange={(e) => {
                  setPeriod(e.target.value as '1' | '12' | 'other');
                  setAmountText(null);
                }}
              >
                <option value="1">{tx.paymentMonth}</option>
                <option value="12">{tx.paymentYear}</option>
                <option value="other">{tx.paymentOther}</option>
              </select>
            )}
          </Field>
          {period === 'other' && (
            <Field label={tx.paymentMonths} error={!monthsOk ? t.errors.bad_months : undefined}>
              {(id) => (
                <input
                  id={id}
                  className="sa-input"
                  type="number"
                  min={1}
                  max={60}
                  dir="ltr"
                  value={monthsText}
                  onChange={(e) => {
                    setMonthsText(e.target.value);
                    setAmountText(null);
                  }}
                />
              )}
            </Field>
          )}
          <Field
            label={tx.paymentAmount}
            hint={defaultAmount !== null ? tx.paymentDefault(isolateLtr(fmt.ils(defaultAmount))) : undefined}
            error={differs ? tx.paymentDiffers : undefined}
          >
            {(id) => (
              <input id={id} className="sa-input" type="number" min={0} step="0.01" dir="ltr" value={amountShown} onChange={(e) => setAmountText(e.target.value)} />
            )}
          </Field>
          <Field label={tx.paymentReference}>
            {(id) => <input id={id} className="sa-input" value={reference} placeholder={tx.paymentReferencePlaceholder} onChange={(e) => setReference(e.target.value)} />}
          </Field>
        </div>
        <Field label={tx.paymentNote}>
          {(id) => <input id={id} className="sa-input" value={note} onChange={(e) => setNote(e.target.value)} />}
        </Field>
      </ConfirmDialog>
    );
  }

  if (kind === 'price') {
    const price = toAgorot(priceText);
    return (
      <ConfirmDialog
        open
        title={tx.priceTitle}
        tone="financial"
        requireReason
        confirmLabel={t.save}
        confirmDisabled={price === null}
        body={tx.paymentFor(name)}
        onClose={onClose}
        onConfirm={async (reason) => {
          await api.billing({ tenantId: office.id, priceAmount: price ?? 0, reason });
          finish((l) => officesTexts[l].priceDone(name));
        }}
      >
        <Field label={tx.priceLabel} hint={tx.priceHint} error={price === null ? t.errors.bad_price : undefined}>
          {(id) => <input id={id} className="sa-input" type="number" min={0} step="0.01" dir="ltr" value={priceText} data-autofocus="" onChange={(e) => setPriceText(e.target.value)} />}
        </Field>
      </ConfirmDialog>
    );
  }

  if (kind === 'trial') {
    const days = Number(daysText);
    const ok = Number.isInteger(days) && days >= 1 && days <= 365;
    return (
      <ConfirmDialog
        open
        title={tx.trialTitle}
        tone="financial"
        requireReason
        confirmLabel={tx.act.extendTrial}
        confirmDisabled={!ok}
        body={tx.paymentFor(name)}
        onClose={onClose}
        onConfirm={async (reason) => {
          await api.billing({ tenantId: office.id, trialDays: days, reason });
          finish((l) => officesTexts[l].trialDone(name));
        }}
      >
        <Field label={tx.trialLabel} hint={tx.trialHint} error={!ok ? t.errors.bad_trial_days : undefined}>
          {(id) => <input id={id} className="sa-input" type="number" min={1} max={365} dir="ltr" value={daysText} data-autofocus="" onChange={(e) => setDaysText(e.target.value)} />}
        </Field>
      </ConfirmDialog>
    );
  }

  if (kind === 'plan') {
    const options = (plans?.plans || []).filter((p) => p.status !== 'archived' || p.id === office.plan_id);
    const chosen = options.find((p) => p.id === planId) || null;
    const planLabel = (p: (typeof options)[number]) =>
      ({ he: p.name_he, ar: p.name_ar, en: p.name_en })[lang] || p.name_he || p.name_en || p.name_ar || p.id;
    const apply = applyPrice && !!chosen;
    return (
      <ConfirmDialog
        open
        title={tx.planTitle}
        tone={apply ? 'financial' : 'default'}
        requireReason={apply}
        confirmLabel={t.save}
        confirmDisabled={!plans || (planId === (office.plan_id || '') && !apply)}
        body={tx.paymentFor(name)}
        onClose={onClose}
        onConfirm={async (reason) => {
          await api.officeUpdate({
            tenantId: office.id,
            planId: planId || null,
            ...(apply ? { applyPlanPrice: true } : {}),
            ...opt(reason),
          });
          finish((l) => officesTexts[l].planDone(name));
        }}
      >
        {plansError && <Note tone="danger">{tx.plansFailed}</Note>}
        <Field label={tx.planLabel} hint={tx.planHint}>
          {(id) => (
            <select id={id} className="sa-select" value={planId} disabled={!plans} data-autofocus="" onChange={(e) => setPlanId(e.target.value)}>
              <option value="">{plans ? tx.planDefault : t.loading}</option>
              {options.map((p) => (
                <option key={p.id} value={p.id}>
                  {`${planLabel(p)} — ${fmt.money(p.monthly_price, p.currency)}`}
                </option>
              ))}
            </select>
          )}
        </Field>
        {chosen && (
          <label className="sa-check">
            <input type="checkbox" checked={applyPrice} onChange={(e) => setApplyPrice(e.target.checked)} />
            <span>{tx.planApplyPrice(isolateLtr(fmt.money(chosen.monthly_price, chosen.currency)))}</span>
          </label>
        )}
      </ConfirmDialog>
    );
  }

  if (kind === 'budget') {
    const value = Number(budgetText);
    const ok = !ownBudget || (budgetText.trim() !== '' && Number.isFinite(value) && value >= 0);
    const planValue =
      office.ai_budget_source === 'plan' && office.ai_budget_usd !== null
        ? tx.budgetUsePlanValue(isolateLtr(fmt.usd(office.ai_budget_usd)))
        : tx.budgetUsePlan;
    return (
      <ConfirmDialog
        open
        title={tx.budgetTitle}
        confirmLabel={t.save}
        confirmDisabled={!ok}
        body={tx.paymentFor(name)}
        onClose={onClose}
        onConfirm={async (reason) => {
          await api.officeUpdate({ tenantId: office.id, aiBudgetUsd: ownBudget ? value : null, ...opt(reason) });
          finish((l) => officesTexts[l].budgetDone(name));
        }}
      >
        <div className="sa-stack-sm" role="radiogroup" aria-label={tx.budgetTitle}>
          <label className="sa-check">
            <input type="radio" name="sa-budget-mode" checked={!ownBudget} onChange={() => setOwnBudget(false)} />
            <span>{planValue}</span>
          </label>
          <label className="sa-check">
            <input type="radio" name="sa-budget-mode" checked={ownBudget} onChange={() => setOwnBudget(true)} />
            <span>{tx.budgetOwn}</span>
          </label>
        </div>
        {ownBudget && (
          <Field label={tx.budgetLabel} hint={tx.budgetHint} error={!ok ? t.errors.bad_value : undefined}>
            {(id) => <input id={id} className="sa-input" type="number" min={0} step="0.01" dir="ltr" value={budgetText} data-autofocus="" onChange={(e) => setBudgetText(e.target.value)} />}
          </Field>
        )}
        {!ownBudget && <div className="sa-field-hint">{tx.budgetHint}</div>}
      </ConfirmDialog>
    );
  }

  return null;
}
