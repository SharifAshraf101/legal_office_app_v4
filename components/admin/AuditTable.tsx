'use client';

// Rows of the audit log as a table: when, who, what, why, result — each row expands to the values
// before and after. Shared by the Overview (recent activity), the office profile (Activity,
// Subscription history) and the Audit Log module.
//
//   <AuditTable rows={detail.audit} caption={tx.tabs.activity} />
//   <AuditTable rows={data.audit} caption={…} showOffice paging={…} loading={…} error={…} onRetry={…}
//               csvName="audit" storageKey="audit" />
//
// Props
//   rows         AuditRow[] (null while loading)
//   caption      accessible name
//   showOffice   add the office column (name links to the office profile)
//   compact      fewer columns (time, action, office, actor) and no expansion — for a short "recent" list
//   paging, loading, error, onRetry, csvName, csvRows, storageKey, maxHeight, filtered   passed to DataTable
//
// <AuditActor actor /> and <AuditAction action /> are exported for other layouts.

import type { AuditRow } from '@/lib/admin/api';
import { auditActionLabel, auditTargetLabel, auditTexts } from '@/lib/admin/i18n/audit';
import { useAdmin, useTexts } from './AdminContext';
import { DataTable, Dash, EmptyState, Name, StatusBadge, Tech, type Column, type Paging } from './ui';

export function AuditActor({ actor }: { actor: string }) {
  const ta = useTexts(auditTexts);
  if (actor === 'system') return <span>{ta.actors.system}</span>;
  if (actor === 'admin-token') return <span>{ta.actors.token}</span>;
  return <Tech>{actor}</Tech>;
}

export function AuditAction({ action }: { action: string }) {
  const ta = useTexts(auditTexts);
  const label = auditActionLabel(ta, action);
  return label ? <span>{label}</span> : <Tech mono>{action}</Tech>;
}

const show = (value: unknown): string =>
  value === null || value === undefined ? '—' : typeof value === 'object' ? JSON.stringify(value) : String(value);

function AuditChanges({ row }: { row: AuditRow }) {
  const ta = useTexts(auditTexts);
  const keys = Array.from(new Set([...Object.keys(row.prev || {}), ...Object.keys(row.next || {})]));
  const target = auditTargetLabel(ta, row.target_type);
  return (
    <div className="sa-audit-detail">
      <div className="sa-row">
        <span className="sa-muted">{ta.colTarget}:</span>
        {target ? <span>{target}</span> : <Tech mono>{row.target_type}</Tech>}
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

export function AuditTable({
  rows,
  caption,
  showOffice,
  compact,
  paging,
  loading,
  error,
  onRetry,
  csvName,
  csvRows,
  storageKey,
  maxHeight,
  filtered,
}: {
  rows: AuditRow[] | null | undefined;
  caption: string;
  showOffice?: boolean;
  compact?: boolean;
  paging?: Paging;
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  csvName?: string;
  csvRows?: () => AuditRow[] | Promise<AuditRow[]>;
  storageKey?: string;
  maxHeight?: string;
  filtered?: boolean;
}) {
  const { t, fmt, nav } = useAdmin();
  const ta = useTexts(auditTexts);

  const office: Column<AuditRow> = {
    id: 'office',
    header: ta.colOffice,
    wrap: compact,
    minWidth: compact ? '11rem' : undefined,
    cell: (r) =>
      r.tenant_id ? (
        r.office_name ? (
          <button type="button" className="sa-link" onClick={() => nav.openOffice(r.tenant_id as string)}>
            <Name>{r.office_name}</Name>
          </button>
        ) : (
          <span className="sa-muted">{ta.officeGone}</span>
        )
      ) : (
        <Dash />
      ),
    csv: (r) => r.office_name ?? r.tenant_id ?? '',
  };
  const columns: Column<AuditRow>[] = [
    { id: 'at', header: ta.colTime, hideable: false, cell: (r) => <Tech>{fmt.dateTime(r.at)}</Tech>, csv: (r) => r.at },
    { id: 'action', header: ta.colAction, hideable: false, cell: (r) => <AuditAction action={r.action} />, csv: (r) => r.action },
    ...(showOffice ? [office] : []),
    { id: 'actor', header: ta.colActor, cell: (r) => <AuditActor actor={r.actor} />, csv: (r) => r.actor },
    ...(compact
      ? []
      : ([
          {
            id: 'reason',
            header: ta.colReason,
            wrap: true,
            minWidth: '14rem',
            cell: (r) => (r.reason ? <Name>{r.reason}</Name> : <Dash reason={ta.noReason} quiet />),
            csv: (r) => r.reason ?? '',
          },
          {
            id: 'result',
            header: ta.colResult,
            cell: (r) => <StatusBadge tone={r.result === 'ok' ? 'success' : 'danger'}>{t.result[r.result] ?? r.result}</StatusBadge>,
            csv: (r) => r.result,
          },
        ] as Column<AuditRow>[])),
  ];

  return (
    <DataTable
      caption={caption}
      columns={columns}
      rows={rows}
      rowKey={(r) => r.id}
      renderExpanded={compact ? undefined : (r) => <AuditChanges row={r} />}
      paging={paging}
      loading={loading}
      error={error}
      onRetry={onRetry}
      storageKey={storageKey}
      csv={csvName ? { filename: csvName, rows: csvRows } : undefined}
      maxHeight={maxHeight}
      filtered={filtered}
      empty={<EmptyState compact icon="fa-clock-rotate-left" title={ta.empty} />}
    />
  );
}
