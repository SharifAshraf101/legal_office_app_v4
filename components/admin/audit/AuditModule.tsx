'use client';

// Audit Log: GET /api/admin/audit with its filters, server paged. Read-only — the log is
// append-only and no endpoint changes a row. Each row expands to the values before → after.
// The module has its own columns (the shared <AuditTable> has no target column and is built for
// the narrower lists of the Overview and the office profile); the wording is the shared ./audit.ts.
// URL parameters: tenant, action, actor, from, to, page, size.

import type { AuditQuery, AuditRow } from '@/lib/admin/api';
import { auditTargetLabel, auditTexts, type AuditTexts } from '@/lib/admin/i18n/audit';
import { auditLogTexts } from '@/lib/admin/i18n/auditLog';
import { todayIL } from '@/lib/admin/period';
import { useLoad } from '@/lib/admin/useLoad';
import { useAdmin, useTexts } from '../AdminContext';
import { AuditAction, AuditActor } from '../AuditTable';
import { Dash, DataTable, EmptyState, FilterSelect, FilterToolbar, Name, Note, PageHeader, StatusBadge, Tech, useStableId, type Column } from '../ui';
import './audit.css';

const SIZES = [25, 50, 100];
const CSV_PAGE = 500;
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const ACTORS = { token: 'admin-token', system: 'system' } as const;

export default function AuditModule() {
  const { api, nav, t, fmt } = useAdmin();
  const tx = useTexts(auditLogTexts);
  const ta = useTexts(auditTexts);
  const fromId = useStableId('sa-audit-from');
  const toId = useStableId('sa-audit-to');
  const p = nav.params;
  const tenant = p.tenant || '';
  const action = p.action || '';
  const actor = p.actor || '';
  const from = DAY.test(p.from || '') ? p.from : '';
  const to = DAY.test(p.to || '') ? p.to : '';
  const badDates = !!from && !!to && from > to;
  const size = SIZES.includes(Number(p.size)) ? Number(p.size) : 50;
  const page = Math.max(1, Number(p.page) || 1);

  const query: AuditQuery = {
    tenantId: tenant || undefined,
    action: action || undefined,
    actor: actor || undefined,
    from: badDates ? undefined : from || undefined,
    to: badDates ? undefined : to || undefined,
  };
  const { data, error, loading, reload, loadedAt } = useLoad(
    () => api.audit({ ...query, limit: size, offset: (page - 1) * size }),
    [tenant, action, actor, from, to, badDates, size, page],
  );
  const offices = useLoad(() => api.offices(), []);
  const filtered = !!(tenant || action || actor || from || to);

  /** every row matching the filters, for the export */
  const allRows = async (): Promise<AuditRow[]> => {
    const out: AuditRow[] = [];
    for (;;) {
      const res = await api.audit({ ...query, limit: CSV_PAGE, offset: out.length });
      out.push(...res.audit);
      if (res.audit.length === 0 || out.length >= res.total) return out;
    }
  };

  const officeOptions = (offices.data?.offices || []).map((o) => ({ value: o.id, label: o.name }));
  if (tenant && !officeOptions.some((o) => o.value === tenant)) officeOptions.push({ value: tenant, label: tenant });
  const actionOptions = [
    ...Object.entries(tx.groups).map(([value, label]) => ({ value, label })),
    ...Object.entries(ta.actions).map(([value, label]) => ({ value, label })),
  ];
  if (action && !actionOptions.some((o) => o.value === action)) actionOptions.push({ value: action, label: action });

  const json = (value: Record<string, unknown> | null) => (value ? JSON.stringify(value) : '');
  const columns: Column<AuditRow>[] = [
    { id: 'at', header: ta.colTime, hideable: false, cell: (r) => <Tech>{fmt.dateTime(r.at)}</Tech>, csv: (r) => r.at },
    { id: 'actor', header: ta.colActor, cell: (r) => <AuditActor actor={r.actor} />, csv: (r) => r.actor },
    { id: 'action', header: ta.colAction, wrap: true, minWidth: '11rem', cell: (r) => <AuditAction action={r.action} />, csv: (r) => r.action },
    {
      id: 'target',
      header: ta.colTarget,
      cell: (r) => auditTargetLabel(ta, r.target_type) ?? <Tech mono>{r.target_type}</Tech>,
      csv: (r) => r.target_type,
    },
    { id: 'targetId', header: tx.cols.targetId, defaultHidden: true, cell: (r) => <Tech mono truncate={24}>{r.target_id}</Tech>, csv: (r) => r.target_id },
    {
      id: 'office',
      header: ta.colOffice,
      wrap: true,
      minWidth: '12rem',
      cell: (r) =>
        r.tenant_id ? (
          r.office_name ? (
            <button type="button" className="sa-link" onClick={() => nav.openOffice(r.tenant_id as string, 'activity')}>
              <Name>{r.office_name}</Name>
            </button>
          ) : (
            <span className="sa-muted">{ta.officeGone}</span>
          )
        ) : (
          <Dash />
        ),
      csv: (r) => r.office_name ?? '',
    },
    { id: 'officeId', header: tx.cols.officeId, defaultHidden: true, cell: (r) => <Tech mono truncate={14}>{r.tenant_id}</Tech>, csv: (r) => r.tenant_id ?? '' },
    {
      id: 'reason',
      header: ta.colReason,
      wrap: true,
      minWidth: '12rem',
      cell: (r) => (r.reason ? <Name>{r.reason}</Name> : <Dash reason={ta.noReason} quiet />),
      csv: (r) => r.reason ?? '',
    },
    {
      id: 'result',
      header: ta.colResult,
      cell: (r) => <StatusBadge tone={r.result === 'ok' ? 'success' : 'danger'}>{t.result[r.result] ?? r.result}</StatusBadge>,
      csv: (r) => r.result,
    },
    { id: 'before', header: tx.cols.before, defaultHidden: true, cell: (r) => <Tech mono truncate={40}>{json(r.prev)}</Tech>, csv: (r) => json(r.prev) },
    { id: 'after', header: tx.cols.after, defaultHidden: true, cell: (r) => <Tech mono truncate={40}>{json(r.next)}</Tech>, csv: (r) => json(r.next) },
    { id: 'ip', header: tx.cols.ip, defaultHidden: true, cell: (r) => <Tech mono>{r.ip}</Tech>, csv: (r) => r.ip },
  ];

  const actorChip = actor === ACTORS.token ? 'token' : actor === ACTORS.system ? 'system' : actor ? '' : 'all';
  const today = todayIL();

  return (
    <div className="sa-stack">
      <PageHeader title={t.nav.audit} subtitle={tx.subtitle} onRefresh={reload} refreshing={loading} updatedAt={loadedAt} />
      <FilterToolbar
        chips={[
          { id: 'all', label: tx.actorChips.all },
          { id: 'token', label: tx.actorChips.token },
          { id: 'system', label: tx.actorChips.system },
        ]}
        activeChip={actorChip}
        onChip={(id) => nav.set({ actor: id === 'all' ? null : ACTORS[id as keyof typeof ACTORS], page: null })}
        search={{
          value: actorChip === '' ? actor : '',
          onChange: (value) => nav.set({ actor: value.trim().toLowerCase() || null, page: null }),
          placeholder: tx.actorPlaceholder,
          ariaLabel: tx.actorAria,
        }}
        onReset={() => nav.set({ tenant: null, action: null, actor: null, from: null, to: null, page: null })}
        canReset={filtered}
      >
        <FilterSelect label={tx.filterOffice} value={tenant} onChange={(value) => nav.set({ tenant: value || null, page: null })} options={officeOptions} />
        <FilterSelect label={tx.filterAction} value={action} onChange={(value) => nav.set({ action: value || null, page: null })} options={actionOptions} />
        <div className="sa-auditlog-dates">
          <div className="sa-filter-select">
            <label htmlFor={fromId}>{tx.filterFrom}</label>
            <input id={fromId} type="date" className="sa-input" value={from} max={to || today} onChange={(e) => nav.set({ from: e.target.value || null, page: null })} />
          </div>
          <div className="sa-filter-select">
            <label htmlFor={toId}>{tx.filterTo}</label>
            <input id={toId} type="date" className="sa-input" value={to} min={from || undefined} max={today} onChange={(e) => nav.set({ to: e.target.value || null, page: null })} />
          </div>
        </div>
      </FilterToolbar>
      {badDates && <Note tone="danger">{tx.badDates}</Note>}
      <DataTable
        caption={t.nav.audit}
        columns={columns}
        rows={data?.audit}
        rowKey={(r) => r.id}
        renderExpanded={(r) => <Changes row={r} ta={ta} />}
        paging={{
          page,
          pageSize: size,
          total: data?.total ?? 0,
          pageSizes: SIZES,
          onPage: (next) => nav.set({ page: next > 1 ? next : null }),
          onPageSize: (next) => nav.set({ size: next === 50 ? null : next, page: null }),
        }}
        storageKey="audit-log"
        csv={{ filename: 'audit', rows: allRows }}
        loading={loading}
        error={error}
        onRetry={reload}
        filtered={filtered}
        empty={filtered ? undefined : <EmptyState compact icon="fa-clock-rotate-left" title={ta.empty} />}
      />
      <Note icon="fa-lock">{tx.appendOnly}</Note>
    </div>
  );
}

const show = (value: unknown): string =>
  value === null || value === undefined ? '—' : typeof value === 'object' ? JSON.stringify(value) : String(value);

/** The expanded row: the target and each recorded value, before → after. */
function Changes({ row, ta }: { row: AuditRow; ta: AuditTexts }) {
  const keys = Array.from(new Set([...Object.keys(row.prev || {}), ...Object.keys(row.next || {})]));
  return (
    <div className="sa-audit-detail">
      <div className="sa-row">
        <span className="sa-muted">{ta.colTarget}:</span>
        {auditTargetLabel(ta, row.target_type) ?? <Tech mono>{row.target_type}</Tech>}
        <Tech mono>{row.target_id}</Tech>
      </div>
      {keys.length === 0 ? (
        <div className="sa-muted">{ta.noChanges}</div>
      ) : (
        <table className="sa-mini-table">
          <caption className="sa-sr-only">{ta.changes}</caption>
          <thead>
            <tr>
              <th scope="col">{ta.changes}</th>
              <th scope="col">{ta.before}</th>
              <th scope="col">{ta.after}</th>
            </tr>
          </thead>
          <tbody>
            {keys.map((key) => (
              <tr key={key}>
                <th scope="row">
                  <Tech mono>{key}</Tech>
                </th>
                <td>
                  <Tech mono>{show(row.prev?.[key])}</Tech>
                </td>
                <td>
                  <Tech mono>{show(row.next?.[key])}</Tech>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}
