'use client';

// The charges tab of Billing and Payments, and the "record a charge" dialog.
//
// A charge is a hand-typed request for payment. It is a record only — it never changes an
// office's access; recording a payment (useOfficeActions 'payment') is what extends a
// subscription. Charges are closed as paid, canceled with a reason, or reopened; never deleted.

import { useState } from 'react';
import type { Charge, ChargesResponse, Office } from '@/lib/admin/api';
import { isolate, isolateLtr } from '@/lib/admin/format';
import { chargeTexts } from '@/lib/admin/i18n/charges';
import { todayIL } from '@/lib/admin/period';
import { useAdmin, useTexts } from '../AdminContext';
import type { useOfficeActions } from '../offices/OfficeActions';
import {
  ActionMenu,
  ConfirmDialog,
  Dash,
  DataTable,
  EmptyState,
  Field,
  FilterSelect,
  FilterToolbar,
  Money,
  Name,
  Note,
  StatusBadge,
  Tech,
  type Column,
} from '../ui';

export const CHARGE_STATUSES = ['open', 'overdue', 'paid', 'canceled'] as const;
export type ChargeStatusFilter = (typeof CHARGE_STATUSES)[number] | '';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

/** The dialog that records a new charge. `offices` = the offices a charge may be recorded for. */
export function ChargeCreateDialog({
  open,
  offices,
  initialOffice,
  onClose,
  onDone,
}: {
  open: boolean;
  offices: Office[];
  initialOffice?: string;
  onClose: () => void;
  onDone: () => void;
}) {
  const { api, fmt, notify, notifyError } = useAdmin();
  const tx = useTexts(chargeTexts);
  const [officeId, setOfficeId] = useState(initialOffice || '');
  const [amount, setAmount] = useState('');
  const [due, setDue] = useState(todayIL());
  const [description, setDescription] = useState('');
  const [start, setStart] = useState('');
  const [end, setEnd] = useState('');
  const [touched, setTouched] = useState(false);

  const office = offices.find((o) => o.id === officeId) || null;
  const agorot = Math.round(Number(amount) * 100);
  const amountOk = amount.trim() !== '' && Number.isFinite(agorot) && agorot > 0;
  const periodOk = (!start && !end) || (DAY.test(start) && DAY.test(end) && start <= end);
  const ready = !!office && amountOk && DAY.test(due) && periodOk;

  const pickOffice = (id: string) => {
    setOfficeId(id);
    const o = offices.find((x) => x.id === id);
    // Offer the office's monthly price as the amount until the admin types one.
    if (o && !touched && o.billing.price_currency === 'ILS') setAmount(String(o.billing.price_amount / 100));
  };

  return (
    <ConfirmDialog
      open={open}
      title={tx.createTitle}
      tone="financial"
      confirmLabel={tx.createConfirm}
      confirmDisabled={!ready}
      onClose={onClose}
      onConfirm={async (reason) => {
        if (!office) return;
        try {
          await api.charge({
            action: 'create',
            tenantId: office.id,
            amount: agorot,
            dueDate: due,
            description: description.trim(),
            periodStart: start || undefined,
            periodEnd: end || undefined,
            reason: reason || undefined,
          });
          notify('ok', (l) => chargeTexts[l].created(isolate(office.name)));
          onDone();
          onClose();
        } catch (err) {
          notifyError(err);
        }
      }}
    >
      <Note>{tx.createIntro}</Note>
      <Field label={tx.fOffice}>
        {(id) => (
          <select id={id} className="sa-select" value={officeId} onChange={(e) => pickOffice(e.target.value)}>
            <option value="">{tx.fChoose}</option>
            {offices.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name}
              </option>
            ))}
          </select>
        )}
      </Field>
      <div className="sa-grid-2">
        <Field
          label={tx.fAmount}
          hint={office ? tx.fAmountHint(isolateLtr(fmt.money(office.billing.price_amount, office.billing.price_currency))) : undefined}
          error={touched && !amountOk ? tx.fAmountBad : undefined}
        >
          {(id) => (
            <input
              id={id}
              className="sa-input"
              type="number"
              inputMode="decimal"
              min="0"
              step="0.01"
              dir="ltr"
              value={amount}
              onChange={(e) => {
                setTouched(true);
                setAmount(e.target.value);
              }}
            />
          )}
        </Field>
        <Field label={tx.fDue}>
          {(id) => <input id={id} className="sa-input" type="date" dir="ltr" value={due} onChange={(e) => setDue(e.target.value)} />}
        </Field>
      </div>
      <Field label={tx.fDescription}>
        {(id) => (
          <input
            id={id}
            className="sa-input"
            maxLength={300}
            value={description}
            placeholder={tx.fDescriptionPlaceholder}
            onChange={(e) => setDescription(e.target.value)}
          />
        )}
      </Field>
      <div className="sa-grid-2">
        <Field label={tx.fPeriodStart}>
          {(id) => <input id={id} className="sa-input" type="date" dir="ltr" value={start} onChange={(e) => setStart(e.target.value)} />}
        </Field>
        <Field label={tx.fPeriodEnd} error={!periodOk ? tx.fPeriodBad : undefined}>
          {(id) => <input id={id} className="sa-input" type="date" dir="ltr" value={end} onChange={(e) => setEnd(e.target.value)} />}
        </Field>
      </div>
    </ConfirmDialog>
  );
}

type Closing = { kind: 'paid' | 'cancel' | 'reopen'; charge: Charge };

export function ChargesTab({
  data,
  loading,
  error,
  onRetry,
  onChanged,
  offices,
  officeOptions,
  actions,
  status,
  tenant,
  onFilter,
  paging,
}: {
  data: ChargesResponse | null | undefined;
  loading: boolean;
  error: unknown;
  onRetry: () => void;
  onChanged: () => void;
  offices: Office[];
  officeOptions: Array<{ value: string; label: string }>;
  actions: ReturnType<typeof useOfficeActions>;
  status: ChargeStatusFilter;
  tenant: string;
  onFilter: (patch: { cstatus?: string | null; tenant?: string | null }) => void;
  paging: { page: number; pageSize: number; pageSizes: number[]; onPage: (n: number) => void; onPageSize: (n: number) => void };
}) {
  const { api, nav, t, fmt, notify, notifyError } = useAdmin();
  const tx = useTexts(chargeTexts);
  const [closing, setClosing] = useState<Closing | null>(null);
  const [note, setNote] = useState('');
  // "mark as paid" also records the payment (which extends the subscription) unless unticked
  const [withPayment, setWithPayment] = useState(true);
  const [months, setMonths] = useState('1');

  const stateOf = (c: Charge): 'open' | 'overdue' | 'paid' | 'canceled' =>
    c.status === 'paid' ? 'paid' : c.status === 'canceled' ? 'canceled' : c.overdue ? 'overdue' : 'open';
  const tone = { open: 'info', overdue: 'danger', paid: 'success', canceled: 'neutral' } as const;
  const officeName = (c: Charge) => c.office_name || tx.officeGone;
  const money = (c: Charge) => isolateLtr(fmt.money(c.amount, c.currency));

  const columns: Column<Charge>[] = [
    { id: 'created', header: tx.cols.created, hideable: false, cell: (c) => <Tech>{fmt.date(c.created_at)}</Tech>, csv: (c) => c.created_at },
    {
      id: 'office',
      header: tx.cols.office,
      minWidth: '12rem',
      wrap: true,
      cell: (c) =>
        c.office_name ? (
          <button type="button" className="sa-link" onClick={() => nav.openOffice(c.tenant_id, 'billing')}>
            <Name>{c.office_name}</Name>
          </button>
        ) : (
          <span className="sa-muted">{tx.officeGone}</span>
        ),
      csv: (c) => c.office_name ?? '',
    },
    {
      id: 'description',
      header: tx.cols.description,
      wrap: true,
      minWidth: '11rem',
      cell: (c) => <Name empty={tx.noDescription}>{c.description}</Name>,
      csv: (c) => c.description,
    },
    {
      id: 'amount',
      header: tx.cols.amount,
      csvHeader: tx.cols.amountCsv,
      numeric: true,
      cell: (c) => <Money minor={c.amount} currency={c.currency} className="sa-strong" />,
      csv: (c) => c.amount / 100,
    },
    { id: 'due', header: tx.cols.due, cell: (c) => <Tech>{fmt.date(c.due_date)}</Tech>, csv: (c) => c.due_date },
    {
      id: 'status',
      header: tx.cols.status,
      cell: (c) => <StatusBadge tone={tone[stateOf(c)]}>{tx.status[stateOf(c)]}</StatusBadge>,
      csv: (c) => stateOf(c),
    },
    {
      id: 'period',
      header: tx.cols.period,
      defaultHidden: true,
      cell: (c) => (c.period_start && c.period_end ? <Tech>{t.period.range(fmt.date(c.period_start), fmt.date(c.period_end))}</Tech> : <Dash />),
      csv: (c) => (c.period_start && c.period_end ? `${c.period_start}..${c.period_end}` : ''),
    },
    {
      id: 'closed',
      header: tx.cols.closed,
      defaultHidden: true,
      cell: (c) => (c.closed_at ? <Tech>{fmt.date(c.closed_at)}</Tech> : <Dash />),
      csv: (c) => c.closed_at ?? '',
    },
    { id: 'note', header: tx.cols.note, defaultHidden: true, wrap: true, cell: (c) => <Name>{c.close_note}</Name>, csv: (c) => c.close_note ?? '' },
    { id: 'by', header: tx.cols.createdBy, defaultHidden: true, cell: (c) => <Tech>{c.created_by}</Tech>, csv: (c) => c.created_by },
    { id: 'id', header: tx.cols.id, defaultHidden: true, cell: (c) => <Tech mono truncate={14}>{c.id}</Tech>, csv: (c) => c.id },
  ];

  const menu = (c: Charge) => {
    const office = offices.find((o) => o.id === c.tenant_id);
    const start = (kind: Closing['kind']) => () => {
      setNote('');
      setWithPayment(true);
      setMonths('1');
      setClosing({ kind, charge: c });
    };
    const items = [];
    if (c.status === 'open') {
      items.push({ id: 'paid', label: tx.act.paid, icon: 'fa-circle-check', onSelect: start('paid') });
      if (office && actions.can('payment', office)) {
        items.push({ id: 'payment', label: tx.act.payment, icon: 'fa-receipt', onSelect: () => actions.open('payment', office) });
      }
      items.push({ id: 'cancel', label: tx.act.cancel, icon: 'fa-ban', danger: true, onSelect: start('cancel') });
    } else {
      items.push({ id: 'reopen', label: tx.act.reopen, icon: 'fa-rotate-left', onSelect: start('reopen') });
    }
    if (c.office_name) items.push({ id: 'office', label: tx.act.office, icon: 'fa-eye', onSelect: () => nav.openOffice(c.tenant_id, 'billing') });
    return [{ id: 'charge', items }];
  };

  const totals = data?.totals;
  const n = (v: number) => isolateLtr(fmt.count(v));
  const c = closing?.charge;
  const closingOffice = c ? offices.find((o) => o.id === c.tenant_id) : undefined;
  const canPay = !!closingOffice && actions.can('payment', closingOffice);
  const monthsN = Number(months);
  const monthsOk = Number.isInteger(monthsN) && monthsN >= 1 && monthsN <= 60;
  const paying = closing?.kind === 'paid' && canPay && withPayment;
  const texts = closing && {
    paid: { title: tx.paidTitle, body: tx.paidBody, confirm: tx.paidConfirm, done: 'paidDone' as const },
    cancel: { title: tx.cancelTitle, body: tx.cancelBody, confirm: tx.cancelConfirm, done: 'cancelDone' as const },
    reopen: { title: tx.reopenTitle, body: tx.reopenBody, confirm: tx.reopenConfirm, done: 'reopenDone' as const },
  }[closing.kind];

  return (
    <div className="sa-stack">
      <Note>{tx.help}</Note>
      {totals && totals.open_count > 0 && (
        <Note tone={totals.overdue_count > 0 ? 'warning' : undefined}>
          {tx.totals(
            n(totals.open_count),
            isolateLtr(fmt.ils(totals.open_amount_ils)),
            n(totals.overdue_count),
            isolateLtr(fmt.ils(totals.overdue_amount_ils)),
          )}
          {totals.non_ils_open > 0 ? ' ' + tx.nonIls(n(totals.non_ils_open)) : ''}
        </Note>
      )}
      <FilterToolbar onReset={() => onFilter({ cstatus: null, tenant: null })} canReset={!!status || !!tenant}>
        <FilterSelect
          label={tx.filterStatus}
          value={status}
          onChange={(value) => onFilter({ cstatus: value || null })}
          options={CHARGE_STATUSES.map((s) => ({ value: s, label: tx.status[s] }))}
        />
        <FilterSelect label={tx.filterOffice} value={tenant} onChange={(value) => onFilter({ tenant: value || null })} options={officeOptions} />
      </FilterToolbar>
      <DataTable
        caption={tx.tab}
        columns={columns}
        rows={data?.charges}
        rowKey={(r) => r.id}
        storageKey="billing-charges"
        paging={{ ...paging, total: data?.count ?? 0 }}
        rowActions={(r) => <ActionMenu label={t.table.rowActions(isolate(officeName(r)))} groups={menu(r)} />}
        csv={{ filename: 'charges' }}
        loading={loading}
        error={error}
        onRetry={onRetry}
        maxHeight="none"
        empty={<EmptyState compact icon="fa-file-invoice" title={tx.empty} text={tx.emptyHint} />}
      />

      {closing && c && texts && (
        <ConfirmDialog
          open
          title={texts.title}
          tone={closing.kind === 'cancel' ? 'sensitive' : 'financial'}
          body={texts.body(isolate(officeName(c)), money(c))}
          confirmLabel={texts.confirm}
          requireReason={closing.kind !== 'paid'}
          hideReason={closing.kind === 'paid'}
          confirmDisabled={paying && !monthsOk}
          onClose={() => setClosing(null)}
          onConfirm={async (reason) => {
            try {
              if (paying) {
                // The payment first: if it is refused, the charge stays open.
                await api.billing({
                  tenantId: c.tenant_id,
                  months: monthsN,
                  amount: c.amount,
                  currency: c.currency,
                  reference: 'charge:' + c.id.slice(0, 8),
                  note: [c.description, note.trim()].filter(Boolean).join(' — ') || undefined,
                  reason: tx.paidReason(c.description || c.id.slice(0, 8)),
                });
              }
              await api.charge(
                closing.kind === 'paid'
                  ? { action: 'paid', id: c.id, note: note.trim() || undefined }
                  : { action: closing.kind, id: c.id, reason },
              );
              const done = paying ? ('paidWithPaymentDone' as const) : texts.done;
              notify('ok', (l) => chargeTexts[l][done]);
              setClosing(null);
              onChanged();
            } catch (err) {
              notifyError(err);
            }
          }}
        >
          {closing.kind === 'paid' && (
            <>
              {canPay ? (
                <>
                  <label className="sa-check">
                    <input type="checkbox" checked={withPayment} onChange={(e) => setWithPayment(e.target.checked)} />
                    <span>{tx.paidWithPayment}</span>
                  </label>
                  {withPayment ? (
                    <Field label={tx.paidMonths} hint={tx.paidMonthsHint} error={!monthsOk ? t.errors.bad_months : undefined}>
                      {(id) => (
                        <input id={id} className="sa-input" type="number" min="1" max="60" step="1" dir="ltr" value={months} onChange={(e) => setMonths(e.target.value)} />
                      )}
                    </Field>
                  ) : (
                    <Note>{tx.paidIntro}</Note>
                  )}
                </>
              ) : (
                <Note>{tx.paidNoPayment}</Note>
              )}
              <Field label={tx.paidNote}>
                {(id) => <input id={id} className="sa-input" maxLength={300} value={note} onChange={(e) => setNote(e.target.value)} />}
              </Field>
            </>
          )}
        </ConfirmDialog>
      )}
    </div>
  );
}
