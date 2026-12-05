'use client';

// Alerts: the list of GET /api/admin/alerts, with acknowledge / resolve / reopen (POST /api/admin/alert).
// URL parameters: state ('open' by default; 'all' | 'acknowledged' | 'resolved') · severity · type · q.
//
// The API sends an alert's `type` and `params` and no prose: the title and the sentence come from
// lib/admin/i18n/alerts.ts, shared with the Overview. Each alert links to where it is fixed —
// only when that module is registered; otherwise to the office it is about.

import { useState } from 'react';
import type { AdminAlert, AlertSeverity, AlertState } from '@/lib/admin/api';
import { isolate, isolateLtr } from '@/lib/admin/format';
import { alertTarget, alertTexts, alertTitle, describeAlert } from '@/lib/admin/i18n/alerts';
import { alertsPageTexts } from '@/lib/admin/i18n/alertsPage';
import { useLoad } from '@/lib/admin/useLoad';
import { useAdmin, useTexts } from '../AdminContext';
import {
  ActionMenu,
  ConfirmDialog,
  Dash,
  DataTable,
  EmptyState,
  Field,
  FilterSelect,
  FilterToolbar,
  Icon,
  KeyValue,
  KpiCard,
  Name,
  PageHeader,
  StatusBadge,
  Tech,
  type ActionItem,
  type Column,
  type Tone,
} from '../ui';
import './alerts.css';

const STATES: AlertState[] = ['open', 'acknowledged', 'resolved'];
const SEVERITIES: AlertSeverity[] = ['critical', 'warning', 'info'];
const SEVERITY_TONE: Record<AlertSeverity, Tone> = { critical: 'danger', warning: 'warning', info: 'info' };
const SEVERITY_RANK: Record<AlertSeverity, number> = { critical: 0, warning: 1, info: 2 };
const STATE_TONE: Record<AlertState, Tone> = { open: 'warning', acknowledged: 'info', resolved: 'success' };
const STATE_ICON: Record<AlertState, string> = { open: 'fa-circle-exclamation', acknowledged: 'fa-eye', resolved: 'fa-circle-check' };
const sum = (c: { info: number; warning: number; critical: number }) => c.info + c.warning + c.critical;

export default function AlertsModule() {
  const { api, nav, t, fmt, notify, refreshCounters } = useAdmin();
  const tx = useTexts(alertsPageTexts);
  const ta = useTexts(alertTexts);
  const p = nav.params;
  const state: AlertState | 'all' = p.state === 'all' ? 'all' : STATES.includes(p.state as AlertState) ? (p.state as AlertState) : 'open';
  const severity = SEVERITIES.includes(p.severity as AlertSeverity) ? (p.severity as AlertSeverity) : '';
  const type = p.type || '';
  const q = p.q || '';

  const { data, error, loading, reload, loadedAt } = useLoad(() => api.alerts('all'), []);
  const [act, setAct] = useState<{ alert: AdminAlert; status: AlertState } | null>(null);
  const [note, setNote] = useState('');

  const describe = (a: AdminAlert) => describeAlert(ta, t, fmt, a);
  const target = (a: AdminAlert) => {
    const where = alertTarget(a);
    if (nav.has(where.module)) return { label: t.nav[where.module], open: () => nav.go(where.module, where.params) };
    if (a.tenant_id && nav.has('offices')) return { label: t.nav.offices, open: () => nav.openOffice(a.tenant_id as string) };
    return null;
  };
  const start = (alert: AdminAlert, status: AlertState) => {
    setNote('');
    setAct({ alert, status });
  };

  const all = data?.alerts || [];
  const needle = q.toLowerCase();
  const rows = all.filter(
    (a) =>
      (state === 'all' || a.state === state) &&
      (!severity || a.severity === severity) &&
      (!type || a.type === type) &&
      (!needle || (a.office_name || '').toLowerCase().includes(needle) || describe(a).toLowerCase().includes(needle) || alertTitle(ta, a.type).toLowerCase().includes(needle)),
  );
  const types = Array.from(new Set(all.map((a) => a.type)));
  const filtered = !!(severity || type || q);
  const counts = data?.counts;

  const columns: Column<AdminAlert>[] = [
    {
      id: 'severity',
      header: tx.cSeverity,
      sortable: true,
      sortValue: (a) => SEVERITY_RANK[a.severity] ?? 9,
      cell: (a) => <StatusBadge tone={SEVERITY_TONE[a.severity] ?? 'neutral'}>{t.severity[a.severity] ?? a.severity}</StatusBadge>,
      csv: (a) => a.severity,
    },
    {
      id: 'type',
      header: tx.cType,
      hideable: false,
      sortable: true,
      sortValue: (a) => alertTitle(ta, a.type),
      cell: (a) => <span className="sa-strong">{alertTitle(ta, a.type)}</span>,
      csv: (a) => a.type,
    },
    {
      id: 'office',
      header: tx.cOffice,
      minWidth: '10rem',
      wrap: true,
      sortable: true,
      sortValue: (a) => a.office_name,
      cell: (a) =>
        a.office_name && a.tenant_id ? (
          <button type="button" className="sa-link" onClick={() => nav.openOffice(a.tenant_id as string)}>
            <Name>{a.office_name}</Name>
          </button>
        ) : a.tenant_id ? (
          <Tech mono>{a.tenant_id}</Tech>
        ) : (
          <span className="sa-muted">{tx.systemWide}</span>
        ),
      csv: (a) => a.office_name ?? '',
    },
    {
      id: 'description',
      header: tx.cDescription,
      wrap: true,
      minWidth: '16rem',
      cell: (a) => <div className="sa-al-desc">{describe(a)}</div>,
      csv: (a) => describe(a).replace(/[⁦-⁩]/g, ''),
    },
    {
      id: 'created',
      header: tx.cCreated,
      sortable: true,
      sortDirs: ['desc', 'asc'],
      sortValue: (a) => a.created_at,
      cell: (a) => (a.created_at ? <Tech>{fmt.date(a.created_at)}</Tech> : <Dash reason={tx.createdUnknown} quiet />),
      csv: (a) => a.created_at ?? '',
    },
    {
      id: 'state',
      header: tx.cState,
      cell: (a) => (
        <StatusBadge tone={STATE_TONE[a.state] ?? 'neutral'} icon={STATE_ICON[a.state]}>
          {t.alertState[a.state] ?? a.state}
        </StatusBadge>
      ),
      csv: (a) => a.state,
    },
    { id: 'stateBy', header: tx.cStateBy, defaultHidden: true, cell: (a) => <Tech>{a.state_by}</Tech>, csv: (a) => a.state_by ?? '' },
    { id: 'stateAt', header: tx.cStateAt, defaultHidden: true, cell: (a) => (a.state_at ? <Tech>{fmt.dateTime(a.state_at)}</Tech> : <Dash />), csv: (a) => a.state_at ?? '' },
    { id: 'note', header: tx.cNote, defaultHidden: true, wrap: true, cell: (a) => (a.state_note ? <bdi>{a.state_note}</bdi> : <Dash />), csv: (a) => a.state_note ?? '' },
    {
      id: 'fix',
      header: tx.cFix,
      cell: (a) => {
        const where = target(a);
        return where ? (
          <button type="button" className="sa-btn sa-btn-sm" title={tx.goFixIn(where.label)} onClick={where.open}>
            {tx.goFix} <Icon name="fa-arrow-right" flip />
          </button>
        ) : (
          <Dash />
        );
      },
    },
  ];

  const stateItems = (a: AdminAlert): ActionItem[] => [
    ...(a.state === 'open' ? [{ id: 'ack', label: tx.acknowledge, icon: 'fa-eye', onSelect: () => start(a, 'acknowledged') }] : []),
    ...(a.state !== 'resolved' ? [{ id: 'resolve', label: tx.resolve, icon: 'fa-circle-check', onSelect: () => start(a, 'resolved') }] : []),
    ...(a.state !== 'open' ? [{ id: 'reopen', label: tx.reopen, icon: 'fa-rotate-left', onSelect: () => start(a, 'open') }] : []),
  ];

  return (
    <div className="sa-stack">
      <PageHeader title={t.nav.alerts} subtitle={tx.subtitle} onRefresh={reload} refreshing={loading} updatedAt={loadedAt} />
      <div className="sa-kpi-grid">
        <KpiCard label={tx.kCritical} icon="fa-circle-xmark" loading={!counts} value={counts ? fmt.count(counts.open.critical) : null} tone={counts && counts.open.critical > 0 ? 'danger' : undefined} onClick={() => nav.set({ state: null, severity: 'critical' })} />
        <KpiCard label={tx.kWarning} icon="fa-triangle-exclamation" loading={!counts} value={counts ? fmt.count(counts.open.warning) : null} tone={counts && counts.open.warning > 0 ? 'warning' : undefined} onClick={() => nav.set({ state: null, severity: 'warning' })} />
        <KpiCard label={tx.kInfo} icon="fa-circle-info" loading={!counts} value={counts ? fmt.count(counts.open.info) : null} onClick={() => nav.set({ state: null, severity: 'info' })} />
        <KpiCard label={tx.kAcknowledged} icon="fa-eye" loading={!counts} value={counts ? fmt.count(sum(counts.acknowledged)) : null} onClick={() => nav.set({ state: 'acknowledged', severity: null })} />
        <KpiCard label={tx.kResolved} icon="fa-circle-check" loading={!counts} value={counts ? fmt.count(sum(counts.resolved)) : null} onClick={() => nav.set({ state: 'resolved', severity: null })} />
      </div>
      <FilterToolbar
        chips={[
          { id: 'open', label: t.alertState.open, count: counts ? sum(counts.open) : null },
          { id: 'acknowledged', label: t.alertState.acknowledged, count: counts ? sum(counts.acknowledged) : null },
          { id: 'resolved', label: t.alertState.resolved, count: counts ? sum(counts.resolved) : null },
          { id: 'all', label: tx.chipAll, count: counts ? sum(counts.open) + sum(counts.acknowledged) + sum(counts.resolved) : null },
        ]}
        activeChip={state}
        onChip={(id) => nav.set({ state: id === 'open' ? null : id })}
        search={{ value: q, onChange: (value) => nav.set({ q: value || null }), placeholder: tx.searchPlaceholder }}
        onReset={() => nav.set({ severity: null, type: null, q: null })}
        canReset={filtered}
      >
        <FilterSelect label={tx.filterSeverity} value={severity} onChange={(v) => nav.set({ severity: v || null })} options={SEVERITIES.map((s) => ({ value: s, label: t.severity[s] }))} />
        <FilterSelect
          label={tx.filterType}
          value={type}
          onChange={(v) => nav.set({ type: v || null })}
          options={(type && !types.includes(type) ? [...types, type] : types).map((x) => ({ value: x, label: alertTitle(ta, x) }))}
        />
      </FilterToolbar>
      <DataTable
        caption={tx.tableTitle}
        columns={columns}
        rows={data ? rows : undefined}
        rowKey={(a) => a.key}
        storageKey="alerts"
        clientPageSize={50}
        rowLabel={(a) => alertTitle(ta, a.type)}
        rowClass={(a) => (a.state === 'resolved' ? 'sa-row-muted' : undefined)}
        rowActions={(a) => (
          <ActionMenu
            label={t.table.rowActions(a.office_name ? `${alertTitle(ta, a.type)} — ${isolate(a.office_name)}` : alertTitle(ta, a.type))}
            groups={[{ id: 'state', items: stateItems(a) }]}
          />
        )}
        renderExpanded={(a) => (
          <div className="sa-al-detail">
            <KeyValue
              columns={4}
              items={[
                {
                  label: tx.detailState,
                  value: a.state_at ? `${t.alertState[a.state] ?? a.state} — ${tx.stateBy(isolateLtr(a.state_by || '—'), isolateLtr(fmt.dateTime(a.state_at)))}` : tx.notTouched,
                },
                { label: tx.cNote, value: a.state_note ? <bdi>{a.state_note}</bdi> : <span className="sa-muted">{tx.noNote}</span> },
                { label: tx.cCreated, value: a.created_at ? <Tech>{fmt.dateTime(a.created_at)}</Tech> : <span className="sa-muted">{tx.createdUnknown}</span> },
                { label: tx.cKey, value: <Tech mono>{a.key}</Tech> },
              ]}
            />
          </div>
        )}
        csv={{ filename: 'alerts' }}
        loading={loading}
        error={error}
        onRetry={reload}
        filtered={filtered || state !== 'all'}
        empty={
          filtered ? undefined : <EmptyState compact icon="fa-circle-check" title={state === 'open' ? tx.emptyOpen : state === 'all' ? tx.empty : t.table.noRowsFiltered} />
        }
        maxHeight="none"
      />

      <ConfirmDialog
        open={act !== null}
        title={act ? tx.actTitle[act.status] : ''}
        body={
          act && (
            <>
              <p>
                <strong>{alertTitle(ta, act.alert.type)}</strong>
                {act.alert.office_name && (
                  <>
                    {' — '}
                    <Name>{act.alert.office_name}</Name>
                  </>
                )}
              </p>
              <p>{describe(act.alert)}</p>
              <p className="sa-muted">{tx.actBody[act.status]}</p>
            </>
          )
        }
        confirmLabel={act ? { acknowledged: tx.acknowledge, resolved: tx.resolve, open: tx.reopen }[act.status] : undefined}
        hideReason
        onClose={() => setAct(null)}
        onConfirm={async () => {
          if (!act) return;
          const status = act.status;
          await api.alert({ key: act.alert.key, status, note: note.trim() || undefined });
          setAct(null);
          reload();
          refreshCounters();
          notify('ok', (l) => alertsPageTexts[l].done[status]);
        }}
      >
        <Field label={tx.noteLabel} hint={tx.noteHint}>
          {(id) => <textarea id={id} className="sa-textarea" rows={2} value={note} onChange={(e) => setNote(e.target.value)} data-autofocus="" />}
        </Field>
      </ConfirmDialog>
    </div>
  );
}
