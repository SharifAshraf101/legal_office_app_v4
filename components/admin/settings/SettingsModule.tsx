'use client';

// System Settings: the eight settings of GET /api/admin/settings, each with what it affects, its
// value, its default and who last saved it; a change is one POST /api/admin/settings (one key).
// Units, as the API holds them — the editors convert only what a person types:
//   other_direct_cost_per_office_ils   AGOROT (despite the name) — typed and shown in shekels
//   vat_rate                           a fraction (0.18)          — typed and shown as a percentage
// The emergency AI switch is the same setting the AI Control Center shows (`ai_emergency_off`);
// both directions go through the reason dialog.
// URL parameters: none.

import { useState, type ReactNode } from 'react';
import type { SettingKey, Settings, SettingsResponse } from '@/lib/admin/api';
import { fromMinor, toMinor, toNumber } from '@/lib/admin/clientRows';
import { isolateLtr, type AdminFormat } from '@/lib/admin/format';
import { auditTexts } from '@/lib/admin/i18n/audit';
import { settingsTexts, type SettingsTexts } from '@/lib/admin/i18n/settings';
import { useLoad } from '@/lib/admin/useLoad';
import { useAdmin, useTexts } from '../AdminContext';
import { BasisTag, Card, ConfirmDialog, ErrorState, Field, Icon, LoadingSkeleton, Note, PageHeader, StatusBadge, type Basis } from '../ui';
import './settings.css';

const GROUPS: Array<{ id: keyof SettingsTexts['groups']; keys: SettingKey[] }> = [
  { id: 'ai', keys: ['ai_emergency_off', 'platform_ai_monthly_budget_usd', 'quota_thresholds'] },
  { id: 'profit', keys: ['margin_thresholds', 'other_direct_cost_per_office_ils', 'payment_fee_percent'] },
  { id: 'vat', keys: ['prices_include_vat', 'vat_rate'] },
];

const TEXT_OF = {
  ai_emergency_off: 'emergency',
  platform_ai_monthly_budget_usd: 'platformBudget',
  quota_thresholds: 'quotaThresholds',
  margin_thresholds: 'marginThresholds',
  other_direct_cost_per_office_ils: 'otherCost',
  payment_fee_percent: 'feePercent',
  prices_include_vat: 'includeVat',
  vat_rate: 'vatRate',
} as const satisfies Record<SettingKey, keyof SettingsTexts>;

const BASIS: Partial<Record<SettingKey, Basis>> = {
  other_direct_cost_per_office_ils: 'allocated',
  payment_fee_percent: 'estimated',
};

/** 0.18 -> 18 (without the float noise of 0.18 * 100) */
const rateToPct = (rate: number) => Number((rate * 100).toFixed(4));
const pctToRate = (pct: number) => Number((pct / 100).toFixed(6));

const labelOf = (tx: SettingsTexts, key: SettingKey): string => tx[TEXT_OF[key]].label;

/** A setting's value as one line of text (used for the current value and for the default). */
function describe(key: SettingKey, s: Settings, tx: SettingsTexts, fmt: AdminFormat): string {
  switch (key) {
    case 'ai_emergency_off':
      return s.ai_emergency_off ? tx.emergency.stateOn : tx.emergency.stateOff;
    case 'platform_ai_monthly_budget_usd':
      return s.platform_ai_monthly_budget_usd === null ? tx.notSet : isolateLtr(fmt.usd(s.platform_ai_monthly_budget_usd));
    case 'quota_thresholds':
      return s.quota_thresholds.map((n) => isolateLtr(fmt.pct(n))).join(' · ');
    case 'margin_thresholds':
      return tx.marginThresholds.value(isolateLtr(fmt.pct(s.margin_thresholds.green)), isolateLtr(fmt.pct(s.margin_thresholds.amber)));
    case 'other_direct_cost_per_office_ils':
      return tx.otherCost.perMonth(isolateLtr(fmt.ils(s.other_direct_cost_per_office_ils)));
    case 'payment_fee_percent':
      return isolateLtr(fmt.pct(s.payment_fee_percent, 2));
    case 'prices_include_vat':
      return s.prices_include_vat ? tx.on : tx.off;
    case 'vat_rate':
      return isolateLtr(fmt.pct(rateToPct(s.vat_rate), 2));
  }
}

export default function SettingsModule() {
  const { api, t, fmt } = useAdmin();
  const tx = useTexts(settingsTexts);
  const ta = useTexts(auditTexts);
  const actorName = (actor: string) => (actor === 'system' ? ta.actors.system : actor === 'admin-token' ? ta.actors.token : isolateLtr(actor));
  const { data, error, loading, reload, loadedAt } = useLoad(() => api.settings(), []);
  const [editing, setEditing] = useState<SettingKey | null>(null);

  const header = <PageHeader title={t.nav.settings} subtitle={tx.subtitle} onRefresh={reload} refreshing={loading} updatedAt={loadedAt} />;
  if (!data) {
    return (
      <div className="sa-stack">
        {header}
        {error ? <ErrorState error={error} onRetry={reload} /> : <LoadingSkeleton variant="text" rows={8} />}
      </div>
    );
  }
  const s = data.settings;

  const row = (key: SettingKey) => {
    const texts = tx[TEXT_OF[key]];
    const saved = data.saved[key];
    const emergency = key === 'ai_emergency_off';
    let value: ReactNode = <span>{describe(key, s, tx, fmt)}</span>;
    if (emergency) {
      value = s.ai_emergency_off ? (
        <StatusBadge tone="danger" icon="fa-power-off">
          {tx.emergency.stateOn}
        </StatusBadge>
      ) : (
        <StatusBadge tone="success" icon="fa-circle-check">
          {tx.emergency.stateOff}
        </StatusBadge>
      );
    }
    return (
      <div key={key} className="sa-settings-row">
        <div className="sa-settings-text">
          <span className="sa-settings-label">{texts.label}</span>
          <span className="sa-settings-help">{texts.help}</span>
        </div>
        <div className="sa-settings-state">
          <span className="sa-settings-value">
            {value}
            {BASIS[key] && <BasisTag basis={BASIS[key] as Basis} />}
            {key === 'vat_rate' && !s.prices_include_vat && <span className="sa-settings-meta">({tx.vatRate.unused})</span>}
          </span>
          <span className="sa-settings-meta">{tx.defaultValue(describe(key, data.defaults, tx, fmt))}</span>
          <span className="sa-settings-meta">
            {saved ? tx.savedBy(isolateLtr(fmt.dateTime(saved.updated_at)), actorName(saved.updated_by)) : tx.isDefault}
          </span>
        </div>
        <div className="sa-settings-action">
          {emergency ? (
            <button type="button" className={s.ai_emergency_off ? 'sa-btn sa-btn-primary' : 'sa-btn sa-btn-danger'} onClick={() => setEditing(key)}>
              <Icon name="fa-power-off" /> {s.ai_emergency_off ? tx.emergency.turnOff : tx.emergency.turnOn}
            </button>
          ) : (
            <button type="button" className="sa-btn" onClick={() => setEditing(key)} aria-label={tx.editTitle(texts.label)}>
              <Icon name="fa-pen" /> {tx.change}
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="sa-stack">
      {header}
      {error ? <ErrorState error={error} onRetry={reload} compact /> : null}
      {s.ai_emergency_off && (
        <Note tone="danger" icon="fa-power-off">
          {tx.emergency.banner}
        </Note>
      )}
      {GROUPS.map((group) => (
        <Card key={group.id} title={tx.groups[group.id].title} subtitle={tx.groups[group.id].sub} flush>
          {group.keys.map(row)}
        </Card>
      ))}
      {editing && (
        <SettingDialog
          key={editing}
          settingKey={editing}
          data={data}
          onClose={() => setEditing(null)}
          onDone={() => {
            setEditing(null);
            reload();
          }}
        />
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------

/** What the editor's text fields start with for a key. */
function initial(key: SettingKey, s: Settings): { a: string; b: string; flag: boolean } {
  switch (key) {
    case 'quota_thresholds':
      return { a: s.quota_thresholds.join(', '), b: '', flag: false };
    case 'margin_thresholds':
      return { a: String(s.margin_thresholds.green), b: String(s.margin_thresholds.amber), flag: false };
    case 'platform_ai_monthly_budget_usd':
      return { a: s.platform_ai_monthly_budget_usd === null ? '' : String(s.platform_ai_monthly_budget_usd), b: '', flag: false };
    case 'other_direct_cost_per_office_ils':
      return { a: fromMinor(s.other_direct_cost_per_office_ils), b: '', flag: false };
    case 'payment_fee_percent':
      return { a: String(s.payment_fee_percent), b: '', flag: false };
    case 'vat_rate':
      return { a: String(rateToPct(s.vat_rate)), b: '', flag: false };
    case 'prices_include_vat':
      return { a: '', b: '', flag: s.prices_include_vat };
    case 'ai_emergency_off':
      return { a: '', b: '', flag: !s.ai_emergency_off };
  }
}

/** The typed fields as the value the API takes for the key; `undefined` = not valid. */
function parse(key: SettingKey, a: string, b: string, flag: boolean): Settings[SettingKey] | undefined {
  switch (key) {
    case 'quota_thresholds': {
      const parts = a.split(/[,\s;]+/).filter(Boolean).map(Number);
      const ok = parts.length >= 1 && parts.every((n) => Number.isFinite(n) && n >= 1 && n <= 100);
      const unique = Array.from(new Set(parts)).sort((x, y) => x - y);
      return ok && unique.length <= 6 ? unique : undefined;
    }
    case 'margin_thresholds': {
      const green = toNumber(a);
      const amber = toNumber(b);
      return green !== null && amber !== null && amber < green && green <= 100 ? { green, amber } : undefined;
    }
    case 'platform_ai_monthly_budget_usd':
      return a.trim() === '' ? null : toNumber(a) ?? undefined;
    case 'other_direct_cost_per_office_ils':
      return toMinor(a) ?? undefined;
    case 'payment_fee_percent': {
      const n = toNumber(a);
      return n !== null && n <= 100 ? n : undefined;
    }
    case 'vat_rate': {
      const n = toNumber(a);
      return n !== null && n < 100 ? pctToRate(n) : undefined;
    }
    case 'prices_include_vat':
    case 'ai_emergency_off':
      return flag;
  }
}

function SettingDialog({
  settingKey: key,
  data,
  onClose,
  onDone,
}: {
  settingKey: SettingKey;
  data: SettingsResponse;
  onClose: () => void;
  onDone: () => void;
}) {
  const { api, notify, t } = useAdmin();
  const tx = useTexts(settingsTexts);
  const start = initial(key, data.settings);
  const [a, setA] = useState(start.a);
  const [b, setB] = useState(start.b);
  const [flag, setFlag] = useState(start.flag);

  const value = parse(key, a, b, flag);
  const same = value !== undefined && JSON.stringify(value) === JSON.stringify(data.settings[key]);
  const save = async (reason: string) => {
    if (value === undefined) return;
    // `value` was built for this key by parse(); the API checks it again.
    await api.settingSet({ key, value: value as never, ...(reason ? { reason } : {}) });
  };
  const toDefault = () => {
    const d = initial(key, data.defaults);
    setA(d.a);
    setB(d.b);
    setFlag(d.flag);
  };

  if (key === 'ai_emergency_off') {
    const turnOn = flag;
    return (
      <ConfirmDialog
        open
        title={turnOn ? tx.emergency.onTitle : tx.emergency.offTitle}
        tone={turnOn ? 'sensitive' : 'default'}
        requireReason
        confirmLabel={turnOn ? tx.emergency.turnOn : tx.emergency.turnOff}
        body={turnOn ? tx.emergency.onBody : tx.emergency.offBody}
        onClose={onClose}
        onConfirm={async (reason) => {
          await save(reason);
          notify('ok', (l) => (turnOn ? settingsTexts[l].emergency.doneOn : settingsTexts[l].emergency.doneOff));
          onDone();
        }}
      >
        <Note tone={turnOn ? 'warning' : 'info'}>{tx.emergency.help}</Note>
      </ConfirmDialog>
    );
  }

  const financial = key === 'other_direct_cost_per_office_ils' || key === 'payment_fee_percent' || key === 'prices_include_vat' || key === 'vat_rate' || key === 'margin_thresholds';
  const number = (label: string, text: string, set: (v: string) => void, opts: { hint?: string; error?: string; max?: number; step?: string; focus?: boolean } = {}) => (
    <Field label={label} hint={opts.hint} error={opts.error}>
      {(id) => (
        <input
          id={id}
          className="sa-input"
          type="number"
          min={0}
          max={opts.max}
          step={opts.step || 'any'}
          dir="ltr"
          value={text}
          data-autofocus={opts.focus ? '' : undefined}
          onChange={(e) => set(e.target.value)}
        />
      )}
    </Field>
  );
  const bad = value === undefined;

  let fields: ReactNode = null;
  switch (key) {
    case 'quota_thresholds':
      fields = (
        <Field label={tx.quotaThresholds.field} hint={tx.quotaThresholds.fieldHint} error={bad ? tx.quotaThresholds.bad : undefined}>
          {(id) => <input id={id} className="sa-input" dir="ltr" inputMode="decimal" value={a} data-autofocus="" onChange={(e) => setA(e.target.value)} />}
        </Field>
      );
      break;
    case 'margin_thresholds':
      fields = (
        <>
          <div className="sa-grid-2">
            {number(tx.marginThresholds.green, a, setA, { max: 100, focus: true })}
            {number(tx.marginThresholds.amber, b, setB, { max: 100 })}
          </div>
          {bad && (
            <div className="sa-field-error" role="alert">
              {tx.marginThresholds.bad}
            </div>
          )}
        </>
      );
      break;
    case 'platform_ai_monthly_budget_usd':
      fields = number(tx.platformBudget.field, a, setA, { hint: tx.platformBudget.fieldHint, error: bad ? t.errors.bad_value : undefined, step: '0.01', focus: true });
      break;
    case 'other_direct_cost_per_office_ils':
      fields = number(tx.otherCost.field, a, setA, { error: bad ? t.errors.bad_value : undefined, step: '0.01', focus: true });
      break;
    case 'payment_fee_percent':
      fields = number(tx.feePercent.field, a, setA, { error: bad ? tx.feePercent.bad : undefined, max: 100, focus: true });
      break;
    case 'vat_rate':
      fields = number(tx.vatRate.field, a, setA, { error: bad ? tx.vatRate.bad : undefined, max: 99.99, focus: true });
      break;
    case 'prices_include_vat':
      fields = (
        <div className="sa-stack-sm" role="radiogroup" aria-label={tx.includeVat.label}>
          <label className="sa-check">
            <input type="radio" name="sa-setting-vat" checked={!flag} onChange={() => setFlag(false)} />
            <span>{tx.includeVat.no}</span>
          </label>
          <label className="sa-check">
            <input type="radio" name="sa-setting-vat" checked={flag} onChange={() => setFlag(true)} />
            <span>{tx.includeVat.yes}</span>
          </label>
        </div>
      );
      break;
  }

  return (
    <ConfirmDialog
      open
      title={tx.editTitle(labelOf(tx, key))}
      tone={financial ? 'financial' : 'default'}
      confirmLabel={t.save}
      confirmDisabled={bad || same}
      body={tx[TEXT_OF[key]].help}
      onClose={onClose}
      onConfirm={async (reason) => {
        await save(reason);
        notify('ok', (l) => settingsTexts[l].saved(labelOf(settingsTexts[l], key)));
        onDone();
      }}
    >
      {fields}
      <div className="sa-row">
        <button type="button" className="sa-link" onClick={toDefault}>
          <Icon name="fa-rotate-left" /> {tx.useDefault}
        </button>
        {same && <span className="sa-muted">{tx.unchanged}</span>}
      </div>
      {financial && <Note>{tx.reasonNote}</Note>}
    </ConfirmDialog>
  );
}
