'use client';

// AI Model Pricing: the price versions of GET /api/admin/model-prices (current + full history,
// add a version, switch a version off / on / to the archive), the models that have usage and no
// price, and the USD→ILS rate table of GET /api/admin/fx with its add-rate form.
// URL parameters: tab ('fx' = the rate table) · model · status (filters of the history).
//
// Prices are shown exactly as the API gives them (USD per million tokens, four prices); a cache
// price that is null is shown as "same as input", never as a number.

import { useState } from 'react';
import { AdminApiError, type FxRate, type ModelPricesResponse, type PriceVersionStatus } from '@/lib/admin/api';
import { isolateLtr } from '@/lib/admin/format';
import { modelPricesTexts } from '@/lib/admin/i18n/modelPrices';
import { useLoad } from '@/lib/admin/useLoad';
import { useAdmin, useTexts } from '../AdminContext';
import {
  ActionMenu,
  Card,
  ConfirmDialog,
  Dash,
  DataTable,
  EmptyState,
  ErrorState,
  Field,
  FilterSelect,
  FilterToolbar,
  Icon,
  LoadingSkeleton,
  Note,
  PageHeader,
  StatusBadge,
  TabPanel,
  Tabs,
  Tech,
  type Column,
  type Tone,
} from '../ui';
import './modelPrices.css';

type Version = ModelPricesResponse['versions'][number];
const STATUSES: PriceVersionStatus[] = ['active', 'disabled', 'archived'];
const STATUS_TONE: Record<PriceVersionStatus, Tone> = { active: 'success', disabled: 'warning', archived: 'neutral' };
const STATUS_ICON: Record<PriceVersionStatus, string> = { active: 'fa-circle-check', disabled: 'fa-circle-pause', archived: 'fa-box-archive' };
const PROVIDERS = ['anthropic', 'openai', 'google', 'other'] as const;

interface PriceForm {
  model: string;
  provider: string;
  input: string;
  output: string;
  cacheRead: string;
  cacheWrite: string;
  effectiveFrom: string;
  sourceUrl: string;
  note: string;
  backdateOk: boolean;
  /** set when the server refused the date: its newest version's date */
  serverLatest: string | null;
}

interface FxForm {
  day: string;
  rate: string;
  source: string;
}

/** '' -> null (not entered); a number ≥ 0 -> the number; anything else -> undefined (invalid). */
const price = (text: string): number | null | undefined => {
  const s = text.trim();
  if (!s) return null;
  const v = Number(s);
  return Number.isFinite(v) && v >= 0 ? v : undefined;
};

const isLegacy = (v: { id: string }) => v.id.startsWith('legacy:');
const isHttp = (url: string) => /^https?:\/\//i.test(url);

export default function ModelPricesModule() {
  const { api, nav, t, fmt, notify } = useAdmin();
  const tx = useTexts(modelPricesTexts);
  const tab = nav.params.tab === 'fx' ? 'fx' : 'prices';

  const prices = useLoad(() => api.modelPrices(), []);
  const fx = useLoad(() => api.fx(), []);
  const [form, setForm] = useState<PriceForm | null>(null);
  const [statusOf, setStatusOf] = useState<{ version: Version; status: PriceVersionStatus } | null>(null);
  const [fxForm, setFxForm] = useState<FxForm | null>(null);

  const reload = () => {
    prices.reload();
    fx.reload();
  };

  /** A price per million tokens: two decimals, more (up to four) only when the price has them. */
  const usd = (v: number) => fmt.usd(v, [2, 3].find((k) => Math.abs(v * 10 ** k - Math.round(v * 10 ** k)) < 1e-7) ?? 4);
  const providerName = (p: string) => (tx.provider as Record<string, string>)[p] ?? isolateLtr(p);
  const n = (v: number) => isolateLtr(fmt.count(v));
  const day = (d: string) => isolateLtr(fmt.day(d));

  const openForm = (model = '', effectiveFrom?: string) =>
    setForm({
      model,
      provider: '',
      input: '',
      output: '',
      cacheRead: '',
      cacheWrite: '',
      effectiveFrom: effectiveFrom || prices.data?.today || '',
      sourceUrl: '',
      note: '',
      backdateOk: false,
      serverLatest: null,
    });
  const patch = (part: Partial<PriceForm>) => setForm((f) => (f ? { ...f, ...part } : f));

  // ---- cells shared by the two price tables ------------------------------------
  const cachePrice = (v: number | null) => (v === null ? <Dash reason={tx.asInput} /> : <Tech>{usd(v)}</Tech>);
  const sourceCell = (v: Version) =>
    v.source_url ? (
      isHttp(v.source_url) ? (
        <a className="sa-link" href={v.source_url} target="_blank" rel="noopener noreferrer" title={tx.sourceLink} onClick={(e) => e.stopPropagation()}>
          <Tech truncate={28}>{v.source_url.replace(/^https?:\/\//i, '')}</Tech>
        </a>
      ) : (
        <Tech truncate={28}>{v.source_url}</Tech>
      )
    ) : (
      <Dash />
    );
  /** The history shows the note under the source, so the table fits a desktop without scrolling. */
  const sourceAndNote = (v: Version) =>
    v.note ? (
      <span className="sa-cell-2">
        {v.source_url ? sourceCell(v) : null}
        <bdi className="sa-muted sa-mp-note">{v.note}</bdi>
      </span>
    ) : (
      sourceCell(v)
    );
  const priceColumns: Column<Version>[] = [
    { id: 'input', header: tx.cInput, csvHeader: tx.cInputCsv, numeric: true, sortable: true, sortValue: (v) => v.input_usd, cell: (v) => <Tech>{usd(v.input_usd)}</Tech>, csv: (v) => v.input_usd },
    { id: 'output', header: tx.cOutput, csvHeader: tx.cOutputCsv, numeric: true, sortable: true, sortValue: (v) => v.output_usd, cell: (v) => <Tech>{usd(v.output_usd)}</Tech>, csv: (v) => v.output_usd },
    { id: 'cacheRead', header: tx.cCacheRead, csvHeader: tx.cCacheReadCsv, numeric: true, cell: (v) => cachePrice(v.cache_read_usd), csv: (v) => v.cache_read_usd },
    { id: 'cacheWrite', header: tx.cCacheWrite, csvHeader: tx.cCacheWriteCsv, numeric: true, cell: (v) => cachePrice(v.cache_write_usd), csv: (v) => v.cache_write_usd },
  ];
  const modelColumn = (withTags: boolean): Column<Version> => ({
    id: 'model',
    header: tx.cModel,
    hideable: false,
    sortable: true,
    sortValue: (v) => v.model,
    cell: (v) => (
      <span className="sa-mp-tags">
        <Tech mono className="sa-strong">
          {v.model}
        </Tech>
        {withTags && v.current && (
          <StatusBadge tone="gold" quiet icon="fa-check">
            {tx.currentTag}
          </StatusBadge>
        )}
        {withTags && v.status === 'active' && prices.data && v.effective_from > prices.data.today && (
          <StatusBadge tone="info" quiet icon="fa-clock">
            {tx.futureTag}
          </StatusBadge>
        )}
        {isLegacy(v) && (
          <StatusBadge tone="neutral" quiet icon="fa-clock-rotate-left" title={tx.legacyTagHelp}>
            {tx.legacyTag}
          </StatusBadge>
        )}
      </span>
    ),
    csv: (v) => v.model,
  });
  const providerColumn: Column<Version> = { id: 'provider', header: tx.cProvider, cell: (v) => providerName(v.provider), csv: (v) => v.provider };
  const effectiveColumn: Column<Version> = {
    id: 'effective',
    header: tx.cEffective,
    sortable: true,
    sortDirs: ['desc', 'asc'],
    sortValue: (v) => v.effective_from,
    cell: (v) => <Tech>{fmt.day(v.effective_from)}</Tech>,
    csv: (v) => v.effective_from,
  };

  // ---- prices tab ------------------------------------------------------------
  const pricesView = () => {
    const d = prices.data;
    if (!d) return prices.error ? <ErrorState error={prices.error} onRetry={prices.reload} /> : <LoadingSkeleton variant="table" rows={8} />;
    const fModel = nav.params.model || '';
    const fStatus = STATUSES.includes(nav.params.status as PriceVersionStatus) ? (nav.params.status as PriceVersionStatus) : '';
    const models = Array.from(new Set(d.versions.map((v) => v.model))).sort();
    const history = d.versions.filter((v) => (!fModel || v.model === fModel) && (!fStatus || v.status === fStatus));
    const filtered = !!(fModel || fStatus);

    const currentColumns: Column<Version>[] = [
      modelColumn(false),
      providerColumn,
      ...priceColumns,
      effectiveColumn,
      { id: 'source', header: tx.cSource, cell: sourceCell, csv: (v) => v.source_url ?? '' },
    ];
    const historyColumns: Column<Version>[] = [
      modelColumn(true),
      providerColumn,
      ...priceColumns,
      effectiveColumn,
      {
        id: 'status',
        header: tx.cStatus,
        cell: (v) => (
          <StatusBadge tone={STATUS_TONE[v.status]} icon={STATUS_ICON[v.status]}>
            {tx.status[v.status]}
          </StatusBadge>
        ),
        csv: (v) => v.status,
      },
      { id: 'source', header: tx.cSourceNote, csvHeader: tx.cSource, wrap: true, minWidth: '12rem', cell: sourceAndNote, csv: (v) => v.source_url ?? '' },
      { id: 'note', header: tx.cNote, defaultHidden: true, wrap: true, minWidth: '10rem', cell: (v) => (v.note ? <bdi>{v.note}</bdi> : <Dash />), csv: (v) => v.note ?? '' },
      { id: 'created', header: tx.cCreated, defaultHidden: true, cell: (v) => <Tech>{fmt.dateTime(v.created_at)}</Tech>, csv: (v) => v.created_at },
      { id: 'createdBy', header: tx.cCreatedBy, defaultHidden: true, cell: (v) => <Tech>{v.created_by}</Tech>, csv: (v) => v.created_by },
      { id: 'id', header: tx.cId, defaultHidden: true, cell: (v) => <Tech mono>{v.id}</Tech>, csv: (v) => v.id },
    ];

    return (
      <div className="sa-stack">
        {d.models_without_price.length > 0 && (
          <Note tone="warning">
            <strong>{tx.missingTitle}</strong>
            <div>{tx.missingBody}</div>
            <div className="sa-mp-missing">
              {d.models_without_price.map((m) => (
                <div key={m.model} className="sa-mp-missing-row">
                  <div className="sa-mp-missing-main">
                    <span>
                      <Tech mono className="sa-strong">
                        {m.model}
                      </Tech>{' '}
                      <span className="sa-muted">· {providerName(m.provider)}</span>
                    </span>
                    <span>
                      {m.reason === 'usage_before_first_version'
                        ? tx.missingReason.usage_before_first_version(m.first_version_from ? day(m.first_version_from) : '—')
                        : tx.missingReason.no_version}
                    </span>
                    <span className="sa-muted">{tx.missingUsage(n(m.calls), isolateLtr(`${fmt.day(m.first_day)} – ${fmt.day(m.last_day)}`))}</span>
                  </div>
                  <button type="button" className="sa-btn sa-btn-sm" onClick={() => openForm(m.model, m.first_day)}>
                    <Icon name="fa-plus" /> {tx.addPriceFor}
                  </button>
                </div>
              ))}
            </div>
          </Note>
        )}

        <Card title={tx.currentTitle} subtitle={tx.perMillion} flush>
          <DataTable
            caption={tx.currentTitle}
            columns={currentColumns}
            rows={d.versions.filter((v) => v.current)}
            rowKey={(v) => v.id}
            defaultSort={{ key: 'model', dir: 'asc' }}
            rowLabel={(v) => v.model}
            rowActions={(v) => (
              <button type="button" className="sa-icon-btn" title={tx.newVersionFor} aria-label={`${tx.newVersionFor}: ${isolateLtr(v.model)}`} onClick={() => openForm(v.model)}>
                <Icon name="fa-plus" />
              </button>
            )}
            csv={{ filename: 'model-prices-current' }}
            empty={<EmptyState compact icon="fa-tags" title={tx.currentEmpty} />}
            maxHeight="none"
          />
        </Card>

        <Card title={tx.historyTitle} subtitle={tx.perMillion} flush>
          <DataTable
            caption={tx.historyTitle}
            toolbar={
              <FilterToolbar onReset={() => nav.set({ model: null, status: null })} canReset={filtered}>
                <FilterSelect label={tx.filterModel} value={fModel} onChange={(v) => nav.set({ model: v || null })} options={models.map((m) => ({ value: m, label: isolateLtr(m) }))} />
                <FilterSelect label={tx.filterStatus} value={fStatus} onChange={(v) => nav.set({ status: v || null })} options={STATUSES.map((s) => ({ value: s, label: tx.status[s] }))} />
              </FilterToolbar>
            }
            columns={historyColumns}
            rows={history}
            rowKey={(v) => v.id}
            storageKey="model-prices"
            rowClass={(v) => (v.status === 'active' ? undefined : 'sa-row-muted')}
            rowLabel={(v) => v.model}
            rowActions={(v) => (
              <ActionMenu
                label={t.table.rowActions(isolateLtr(v.model))}
                groups={[
                  { id: 'main', items: [{ id: 'new', label: tx.newVersionFor, icon: 'fa-plus', onSelect: () => openForm(v.model) }] },
                  {
                    id: 'status',
                    sensitive: true,
                    items: [
                      ...(v.status !== 'active' ? [{ id: 'activate', label: tx.activate, icon: 'fa-circle-check', onSelect: () => setStatusOf({ version: v, status: 'active' as const }) }] : []),
                      ...(v.status === 'active' ? [{ id: 'disable', label: tx.disable, icon: 'fa-circle-pause', danger: true, onSelect: () => setStatusOf({ version: v, status: 'disabled' as const }) }] : []),
                      ...(v.status !== 'archived' ? [{ id: 'archive', label: tx.archive, icon: 'fa-box-archive', danger: true, onSelect: () => setStatusOf({ version: v, status: 'archived' as const }) }] : []),
                    ],
                  },
                ]}
              />
            )}
            csv={{ filename: 'model-price-versions' }}
            filtered={filtered}
            empty={filtered ? undefined : <EmptyState compact icon="fa-tags" title={tx.historyEmpty} />}
            maxHeight="none"
          />
        </Card>

        <Card title={tx.helpTitle}>
          <div className="sa-mp-help">
            <p>{tx.helpUnits}</p>
            <p>{tx.helpVersions}</p>
            <p>
              <strong>{tx.helpNoRewrite}</strong>
            </p>
            {d.versions.some(isLegacy) && <p>{tx.helpLegacy}</p>}
          </div>
        </Card>
      </div>
    );
  };

  // ---- exchange-rate tab -------------------------------------------------------
  const rateText = (rate: number) => '₪' + fmt.number(rate, 4);
  const fxView = () => {
    const d = fx.data;
    if (!d) return fx.error ? <ErrorState error={fx.error} onRetry={fx.reload} /> : <LoadingSkeleton variant="table" rows={6} />;
    const columns: Column<FxRate>[] = [
      { id: 'day', header: tx.fxDay, hideable: false, sortable: true, sortDirs: ['desc', 'asc'], sortValue: (r) => r.day, cell: (r) => <Tech className="sa-strong">{fmt.day(r.day)}</Tech>, csv: (r) => r.day },
      { id: 'rate', header: tx.fxRate, numeric: true, sortable: true, sortValue: (r) => r.usd_ils, cell: (r) => <Tech>{rateText(r.usd_ils)}</Tech>, csv: (r) => r.usd_ils },
      { id: 'source', header: tx.fxSource, wrap: true, cell: (r) => (r.source ? <bdi>{r.source}</bdi> : <Dash />), csv: (r) => r.source ?? '' },
      { id: 'created', header: tx.fxCreated, cell: (r) => <Tech>{fmt.dateTime(r.created_at)}</Tech>, csv: (r) => r.created_at },
      { id: 'by', header: tx.fxCreatedBy, cell: (r) => <Tech>{r.created_by}</Tech>, csv: (r) => r.created_by },
    ];
    const addButton = (
      <button type="button" className="sa-btn sa-btn-primary" onClick={() => setFxForm({ day: d.today, rate: '', source: '' })}>
        <Icon name="fa-plus" /> {tx.fxAdd}
      </button>
    );
    return (
      <div className="sa-stack">
        {d.current ? (
          <Card title={tx.fxCurrent}>
            <div className="sa-mp-fx-now">
              <div className="sa-mp-fx-text">
                <bdi dir="ltr" className="sa-mp-fx-rate">
                  {tx.fxCurrentValue(rateText(d.current.usd_ils))}
                </bdi>
                <span className="sa-muted">
                  {tx.fxCurrentFrom(day(d.current.day))}
                  {d.current.source && (
                    <>
                      {' · '}
                      <bdi>{d.current.source}</bdi>
                    </>
                  )}
                </span>
              </div>
              {addButton}
            </div>
          </Card>
        ) : (
          <Note tone="warning">
            <strong>{tx.fxNone}</strong>
            <div>{tx.fxNoneBody}</div>
            <div className="sa-row" style={{ marginBlockStart: 8 }}>
              {addButton}
            </div>
          </Note>
        )}
        <Card title={tx.fxTable} flush>
          <DataTable
            caption={tx.fxTable}
            columns={columns}
            rows={d.rates}
            rowKey={(r) => r.day}
            defaultSort={{ key: 'day', dir: 'desc' }}
            clientPageSize={25}
            csv={{ filename: 'usd-ils-rates' }}
            empty={<EmptyState compact icon="fa-coins" title={tx.fxEmpty} />}
            maxHeight="none"
          />
        </Card>
        <Card title={tx.fxHelpTitle}>
          <div className="sa-mp-help">
            <p>{tx.fxHelp1}</p>
            <p>{tx.fxHelp2}</p>
            <p>{tx.fxHelp3}</p>
          </div>
        </Card>
      </div>
    );
  };

  // ---- the new-version form -----------------------------------------------------
  const today = prices.data?.today || '';
  const modelId = form?.model.trim() || '';
  const sameModel = (prices.data?.versions || []).filter((v) => v.model === modelId && v.status !== 'archived');
  const latest = sameModel.reduce<string | null>((max, v) => (max === null || v.effective_from > max ? v.effective_from : max), null);
  const effective = form?.effectiveFrom || today;
  const backdated = !!form && ((latest !== null && (effective < today || effective < latest)) || form.serverLatest !== null);
  const pIn = form ? price(form.input) : null;
  const pOut = form ? price(form.output) : null;
  const pRead = form ? price(form.cacheRead) : null;
  const pWrite = form ? price(form.cacheWrite) : null;
  const formValid = !!form && !!modelId && typeof pIn === 'number' && typeof pOut === 'number' && pRead !== undefined && pWrite !== undefined;

  const fxExisting = fxForm ? fx.data?.rates.find((r) => r.day === fxForm.day) : undefined;
  const fxRate = fxForm ? Number(fxForm.rate) : NaN;
  const fxValid = !!fxForm && !!fxForm.day && fxForm.day <= (fx.data?.today || fxForm.day) && fxForm.rate.trim() !== '' && fxRate >= 1 && fxRate <= 20;

  return (
    <div className="sa-stack">
      <PageHeader
        title={t.nav['model-prices']}
        subtitle={tx.subtitle}
        onRefresh={reload}
        refreshing={prices.loading || fx.loading}
        updatedAt={tab === 'fx' ? fx.loadedAt : prices.loadedAt}
      >
        {tab === 'prices' && (
          <button type="button" className="sa-btn sa-btn-primary" onClick={() => openForm()} disabled={!prices.data}>
            <Icon name="fa-plus" /> {tx.addVersion}
          </button>
        )}
      </PageHeader>
      <Tabs
        ariaLabel={tx.tabsAria}
        idPrefix="mp"
        active={tab}
        onChange={(id) => nav.set({ tab: id === 'prices' ? null : id }, { push: true })}
        tabs={[
          { id: 'prices', label: tx.tabs.prices, icon: 'fa-tags', count: prices.data ? prices.data.models_without_price.length || null : null },
          { id: 'fx', label: tx.tabs.fx, icon: 'fa-coins' },
        ]}
      />
      <TabPanel idPrefix="mp" id={tab}>
        {tab === 'prices' ? pricesView() : fxView()}
      </TabPanel>

      <ConfirmDialog
        open={form !== null}
        tone="financial"
        size="lg"
        title={tx.formTitle}
        confirmLabel={tx.formSave}
        requireReason={backdated}
        confirmDisabled={!formValid || (backdated && !form?.backdateOk)}
        onClose={() => setForm(null)}
        onConfirm={async (reason) => {
          if (!form || !formValid) return;
          try {
            const res = await api.modelPriceCreate({
              model: modelId,
              inputUsd: pIn as number,
              outputUsd: pOut as number,
              cacheReadUsd: pRead as number | null,
              cacheWriteUsd: pWrite as number | null,
              effectiveFrom: effective || undefined,
              provider: form.provider || undefined,
              sourceUrl: form.sourceUrl.trim() || undefined,
              note: form.note.trim() || undefined,
              allowBackdate: backdated ? true : undefined,
              reason: reason || undefined,
            });
            setForm(null);
            prices.reload();
            const model = isolateLtr(res.version.model);
            notify('ok', (l) => (res.backdated ? modelPricesTexts[l].createdBackdated(model) : modelPricesTexts[l].created(model)));
          } catch (err) {
            // The server knows a version this page has not loaded yet: ask for the confirmation and the reason.
            if (err instanceof AdminApiError && err.code === 'backdate_not_allowed') {
              patch({ serverLatest: String(err.data.latest_effective_from ?? ''), backdateOk: false });
              prices.reload();
              return;
            }
            throw err;
          }
        }}
      >
        {form && (
          <div className="sa-mp-form">
            <Field label={tx.fModel} hint={tx.fModelHint} className="sa-mp-form-wide">
              {(id) => (
                <>
                  <input id={id} className="sa-input" dir="ltr" list={`${id}-list`} maxLength={80} value={form.model} onChange={(e) => patch({ model: e.target.value, serverLatest: null })} data-autofocus="" autoComplete="off" spellCheck={false} />
                  <datalist id={`${id}-list`}>
                    {Array.from(new Set([...(prices.data?.models_without_price || []).map((m) => m.model), ...(prices.data?.versions || []).map((v) => v.model)])).map((m) => (
                      <option key={m} value={m} />
                    ))}
                  </datalist>
                </>
              )}
            </Field>
            <Field label={tx.fInput} error={pIn === undefined ? t.errors.bad_price : undefined}>
              {(id) => <input id={id} className="sa-input" dir="ltr" type="number" min={0} step="any" inputMode="decimal" value={form.input} onChange={(e) => patch({ input: e.target.value })} />}
            </Field>
            <Field label={tx.fOutput} error={pOut === undefined ? t.errors.bad_price : undefined}>
              {(id) => <input id={id} className="sa-input" dir="ltr" type="number" min={0} step="any" inputMode="decimal" value={form.output} onChange={(e) => patch({ output: e.target.value })} />}
            </Field>
            <Field label={tx.fCacheRead} hint={tx.fCacheHint} error={pRead === undefined ? t.errors.bad_price : undefined}>
              {(id) => <input id={id} className="sa-input" dir="ltr" type="number" min={0} step="any" inputMode="decimal" value={form.cacheRead} onChange={(e) => patch({ cacheRead: e.target.value })} />}
            </Field>
            <Field label={tx.fCacheWrite} hint={tx.fCacheHint} error={pWrite === undefined ? t.errors.bad_price : undefined}>
              {(id) => <input id={id} className="sa-input" dir="ltr" type="number" min={0} step="any" inputMode="decimal" value={form.cacheWrite} onChange={(e) => patch({ cacheWrite: e.target.value })} />}
            </Field>
            <Field label={tx.fEffective} hint={tx.fEffectiveHint}>
              {(id) => <input id={id} className="sa-input" type="date" value={form.effectiveFrom} onChange={(e) => patch({ effectiveFrom: e.target.value, serverLatest: null })} />}
            </Field>
            <Field label={tx.fProvider}>
              {(id) => (
                <select id={id} className="sa-select" value={form.provider} onChange={(e) => patch({ provider: e.target.value })}>
                  <option value="">{tx.fProviderAuto}</option>
                  {PROVIDERS.map((p) => (
                    <option key={p} value={p}>
                      {tx.provider[p]}
                    </option>
                  ))}
                </select>
              )}
            </Field>
            <Field label={tx.fSource} hint={tx.fSourceHint} className="sa-mp-form-wide">
              {(id) => <input id={id} className="sa-input" dir="ltr" type="url" value={form.sourceUrl} onChange={(e) => patch({ sourceUrl: e.target.value })} />}
            </Field>
            <Field label={tx.fNote} className="sa-mp-form-wide">
              {(id) => <input id={id} className="sa-input" value={form.note} onChange={(e) => patch({ note: e.target.value })} />}
            </Field>
            <div className="sa-mp-form-wide sa-stack-sm">
              <Note>{tx.helpNoRewrite}</Note>
              {backdated && (
                <Note tone="warning">
                  <strong>{tx.backdateTitle}</strong>
                  <div>{tx.backdateBody(day(form.serverLatest || latest || today))}</div>
                  <label className="sa-check" style={{ marginBlockStart: 6 }}>
                    <input type="checkbox" checked={form.backdateOk} onChange={(e) => patch({ backdateOk: e.target.checked })} />
                    <span>{tx.backdateConfirm}</span>
                  </label>
                </Note>
              )}
            </div>
          </div>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={statusOf !== null}
        tone={statusOf?.status === 'active' ? 'financial' : 'sensitive'}
        title={statusOf ? tx.statusTitle[statusOf.status] : ''}
        body={
          statusOf && (
            <>
              <p>{tx.statusBody(isolateLtr(statusOf.version.model), day(statusOf.version.effective_from))}</p>
              <p>{statusOf.status === 'active' ? tx.statusWarnOn : tx.statusWarnOff}</p>
            </>
          )
        }
        confirmLabel={statusOf ? { active: tx.activate, disabled: tx.disable, archived: tx.archive }[statusOf.status] : undefined}
        requireReason
        onClose={() => setStatusOf(null)}
        onConfirm={async (reason) => {
          if (!statusOf) return;
          const { version, status } = statusOf;
          await api.modelPriceStatus({ id: version.id, status, reason });
          setStatusOf(null);
          prices.reload();
          notify('ok', (l) => modelPricesTexts[l].statusDone[status]);
        }}
      />

      <ConfirmDialog
        open={fxForm !== null}
        tone="financial"
        title={tx.fxFormTitle}
        confirmLabel={tx.fxSave}
        requireReason={!!fxExisting}
        confirmDisabled={!fxValid}
        onClose={() => setFxForm(null)}
        onConfirm={async (reason) => {
          if (!fxForm || !fxValid) return;
          const res = await api.fxSet({ day: fxForm.day, usdIls: fxRate, source: fxForm.source.trim() || undefined, reason: reason || undefined });
          setFxForm(null);
          fx.reload();
          const saved = isolateLtr(fmt.day(res.rate.day));
          notify('ok', (l) => modelPricesTexts[l].fxSaved(saved));
        }}
      >
        {fxForm && (
          <div className="sa-mp-form">
            <Field label={tx.fxFDay} hint={tx.fxFDayHint}>
              {(id) => <input id={id} className="sa-input" type="date" max={fx.data?.today} value={fxForm.day} onChange={(e) => setFxForm({ ...fxForm, day: e.target.value })} />}
            </Field>
            <Field label={tx.fxFRate} hint={tx.fxFRateHint} error={fxForm.rate.trim() !== '' && !(fxRate >= 1 && fxRate <= 20) ? t.errors.bad_value : undefined}>
              {(id) => (
                <input id={id} className="sa-input" dir="ltr" type="number" min={1} max={20} step="any" inputMode="decimal" value={fxForm.rate} onChange={(e) => setFxForm({ ...fxForm, rate: e.target.value })} data-autofocus="" />
              )}
            </Field>
            <Field label={tx.fxFSource} hint={tx.fxFSourceHint} className="sa-mp-form-wide">
              {(id) => <input id={id} className="sa-input" value={fxForm.source} onChange={(e) => setFxForm({ ...fxForm, source: e.target.value })} />}
            </Field>
            <div className="sa-mp-form-wide sa-stack-sm">
              {fxExisting ? (
                <Note tone="warning">{tx.fxCorrection(day(fxExisting.day), isolateLtr(rateText(fxExisting.usd_ils)))}</Note>
              ) : (
                fx.data && fxForm.day && fxForm.day < fx.data.today && <Note>{tx.fxPast}</Note>
              )}
            </div>
          </div>
        )}
      </ConfirmDialog>
    </div>
  );
}
