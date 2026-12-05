'use client';

// The console's table: sticky header, sticky first column, sortable columns, paging, a column
// chooser that remembers itself, CSV export, row actions, expandable rows, and the loading /
// empty / error states.
//
//   const columns: Column<Office>[] = [
//     { id: 'name', header: tx.colName, cell: (o) => <Name>{o.name}</Name>, sortable: true, hideable: false,
//       csv: (o) => o.name },
//     { id: 'price', header: tx.colPrice, csvHeader: tx.colPriceCsv, numeric: true,
//       cell: (o) => <Money ils={o.billing.price_amount} />, csv: (o) => o.billing.price_amount / 100 },
//     { id: 'created', header: tx.colCreated, defaultHidden: true, sortable: true, sortDirs: ['desc', 'asc'],
//       cell: (o) => <Tech>{fmt.date(o.created_at)}</Tech>, csv: (o) => o.created_at },
//   ];
//
//   // server sorting and paging
//   <DataTable caption={t.nav.offices} columns={columns} rows={data.offices} rowKey={(o) => o.id}
//              sort={sort} onSort={setSort}
//              paging={{ page, pageSize, total: data.total, onPage, onPageSize }}
//              storageKey="offices" onRowClick={(o) => nav.openOffice(o.id)}
//              rowLabel={(o) => o.name} rowActions={(o) => <ActionMenu … />}
//              csv={{ filename: 'offices', rows: () => fetchEveryMatchingRow() }}
//              loading={loading} error={error} onRetry={reload} filtered={hasFilters} />
//
//   // everything in memory: give sortable columns a `sortValue` and leave out sort / onSort / paging
//   <DataTable … columns={[{ id: 'cost', …, sortable: true, sortValue: (r) => r.cost_usd }]}
//              defaultSort={{ key: 'cost', dir: 'desc' }} clientPageSize={25} />
//
// Column<T>
//   id            stable id (column chooser, sort key)
//   header        header text — also the chooser's label and the CSV header
//   csvHeader     a different CSV header (e.g. with the unit: "Monthly price (₪)")
//   cell(row)     what the cell shows
//   csv(row)      the raw value for the export; a column without it is not exported.
//                 Raw means: numbers as numbers, ISO dates, API codes — see lib/admin/csv.ts.
//   numeric       end-aligned, tabular digits (amounts, counts)
//   align         'start' | 'center' | 'end'
//   sortable      the header is a sort button. sortDirs limits / orders the directions
//                 (default ['asc','desc']; ['desc'] for a column the server sorts one way only).
//   sortValue     (row) => string | number | null — needed only for in-memory sorting; nulls go last
//   hideable      false keeps it out of the chooser (the first, identifying column)
//   defaultHidden hidden until chosen
//   minWidth      CSS length ('13rem'), for a column whose content must not be squeezed (set through --sa-col-min)
//   wrap          allow the cell to wrap (default: one line)
//
// DataTable<T> props
//   caption            accessible name of the table (required)
//   columns, rows, rowKey
//   sort, onSort       controlled sort { key, dir } — for server sorting
//   defaultSort        initial sort when the table sorts in memory
//   paging             { page (from 1), pageSize, total, onPage, onPageSize?, pageSizes? } — server paging
//   clientPageSize     page in memory
//   storageKey         turns on the column chooser; the choice is kept in localStorage `sa_cols_<key>`
//   onRowClick         the row becomes clickable (and focusable: Enter opens it)
//   rowLabel(row)      a name for the row, used in aria-labels
//   rowActions(row)    the last cell — an <ActionMenu>
//   renderExpanded(row)  makes rows expandable; return the detail (null = this row has none)
//   rowClass(row)      extra class for a row: 'sa-row-muted' | 'sa-row-warn'
//   toolbar            content for the start of the table's own bar (a title, a note)
//   csv                { filename, rows? } — adds the export button. Exports the VISIBLE columns that have
//                      `csv`. `rows` returns every row matching the active filters (may be async);
//                      without it the rows on screen are exported.
//   loading, error, onRetry   states; stale rows stay visible while reloading
//   empty              node shown when there are no rows (default: a standard empty state)
//   filtered           true when filters are active — the empty text then says so
//   maxHeight          CSS max-height of the scrolling area (default fills the window; 'none' to
//                      let the table grow)

import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { downloadCsv, type CsvValue } from '@/lib/admin/csv';
import { todayIL } from '@/lib/admin/period';
import { useAdmin } from '../AdminContext';
import { EmptyState, ErrorState, LoadingSkeleton } from './States';
import { cx, Icon, useStableId } from './util';

export type SortDir = 'asc' | 'desc';
export interface SortState {
  key: string;
  dir: SortDir;
}

export interface Column<T> {
  id: string;
  header: string;
  csvHeader?: string;
  cell: (row: T) => ReactNode;
  csv?: (row: T) => CsvValue;
  numeric?: boolean;
  align?: 'start' | 'center' | 'end';
  sortable?: boolean;
  sortDirs?: SortDir[];
  sortValue?: (row: T) => string | number | null;
  hideable?: boolean;
  defaultHidden?: boolean;
  minWidth?: string;
  wrap?: boolean;
}

export interface Paging {
  page: number;
  pageSize: number;
  total: number;
  onPage: (page: number) => void;
  onPageSize?: (size: number) => void;
  pageSizes?: number[];
}

const COLS_PREFIX = 'sa_cols_';

function readHidden(storageKey: string | undefined): string[] | null {
  if (!storageKey) return null;
  try {
    const raw = window.localStorage.getItem(COLS_PREFIX + storageKey);
    const value = raw ? (JSON.parse(raw) as unknown) : null;
    return Array.isArray(value) ? value.filter((x): x is string => typeof x === 'string') : null;
  } catch {
    return null;
  }
}

export function DataTable<T>({
  caption,
  columns,
  rows,
  rowKey,
  sort,
  onSort,
  defaultSort,
  paging,
  clientPageSize,
  storageKey,
  onRowClick,
  rowLabel,
  rowActions,
  renderExpanded,
  rowClass,
  toolbar,
  csv,
  loading,
  error,
  onRetry,
  empty,
  filtered,
  maxHeight,
}: {
  caption: string;
  columns: Column<T>[];
  rows: T[] | null | undefined;
  rowKey: (row: T) => string;
  sort?: SortState | null;
  onSort?: (sort: SortState) => void;
  defaultSort?: SortState;
  paging?: Paging;
  clientPageSize?: number;
  storageKey?: string;
  onRowClick?: (row: T) => void;
  rowLabel?: (row: T) => string;
  rowActions?: (row: T) => ReactNode;
  renderExpanded?: (row: T) => ReactNode;
  rowClass?: (row: T) => string | undefined;
  toolbar?: ReactNode;
  csv?: { filename: string; rows?: () => T[] | Promise<T[]> };
  loading?: boolean;
  error?: unknown;
  onRetry?: () => void;
  empty?: ReactNode;
  filtered?: boolean;
  maxHeight?: string;
}) {
  const { t, fmt, notifyError } = useAdmin();

  // -- columns shown ---------------------------------------------------------
  const defaultHidden = useMemo(() => columns.filter((c) => c.defaultHidden).map((c) => c.id), [columns]);
  const [hidden, setHidden] = useState<string[]>(defaultHidden);
  useEffect(() => {
    const stored = readHidden(storageKey);
    if (stored) setHidden(stored);
  }, [storageKey]);
  const saveHidden = (next: string[]) => {
    setHidden(next);
    if (!storageKey) return;
    try {
      window.localStorage.setItem(COLS_PREFIX + storageKey, JSON.stringify(next));
    } catch {
      /* the choice just is not remembered */
    }
  };
  const visible = columns.filter((c) => c.hideable === false || !hidden.includes(c.id));
  const choosable = columns.filter((c) => c.hideable !== false);

  // -- sorting ---------------------------------------------------------------
  const [localSort, setLocalSort] = useState<SortState | null>(defaultSort ?? null);
  const serverSort = !!onSort;
  const activeSort = serverSort ? sort ?? null : localSort;
  const clickSort = (col: Column<T>) => {
    const dirs = col.sortDirs && col.sortDirs.length ? col.sortDirs : (['asc', 'desc'] as SortDir[]);
    let dir = dirs[0];
    if (activeSort?.key === col.id) {
      const at = dirs.indexOf(activeSort.dir);
      dir = dirs[(at + 1) % dirs.length];
    }
    const next = { key: col.id, dir };
    if (serverSort) onSort?.(next);
    else {
      setLocalSort(next);
      setLocalPage(1);
    }
  };

  const sorted = useMemo(() => {
    const list = rows || [];
    if (serverSort || !activeSort) return list;
    const col = columns.find((c) => c.id === activeSort.key);
    if (!col?.sortValue) return list;
    const value = col.sortValue;
    const sign = activeSort.dir === 'asc' ? 1 : -1;
    return [...list].sort((a, b) => {
      const x = value(a);
      const y = value(b);
      if (x === null && y === null) return 0;
      if (x === null) return 1;
      if (y === null) return -1;
      if (typeof x === 'number' && typeof y === 'number') return (x - y) * sign;
      return String(x).localeCompare(String(y), fmt.locale, { numeric: true }) * sign;
    });
  }, [rows, serverSort, activeSort, columns, fmt.locale]);

  // -- paging ----------------------------------------------------------------
  const [localPage, setLocalPage] = useState(1);
  const local = !paging && clientPageSize ? clientPageSize : 0;
  const total = paging ? paging.total : sorted.length;
  const pageSize = paging ? paging.pageSize : local || sorted.length || 1;
  const pages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(paging ? paging.page : localPage, pages);
  const shown = local ? sorted.slice((page - 1) * local, page * local) : sorted;
  const setPage = (next: number) => (paging ? paging.onPage(next) : setLocalPage(next));

  // -- expanded rows, column chooser, export ----------------------------------
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [chooser, setChooser] = useState(false);
  const chooserRef = useRef<HTMLDivElement>(null);
  const chooserId = useStableId('sa-cols');
  useEffect(() => {
    if (!chooser) return;
    const onDown = (e: MouseEvent) => {
      if (!chooserRef.current?.contains(e.target as Node)) setChooser(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [chooser]);

  const [exporting, setExporting] = useState(false);
  const exportCsv = async () => {
    if (!csv || exporting) return;
    setExporting(true);
    try {
      const all = csv.rows ? await csv.rows() : sorted;
      const cols = visible.filter((c) => c.csv);
      downloadCsv(
        `${csv.filename}-${todayIL()}.csv`,
        cols.map((c) => c.csvHeader || c.header),
        all.map((row) => cols.map((c) => (c.csv ? c.csv(row) : ''))),
      );
    } catch (err) {
      notifyError(err);
    } finally {
      setExporting(false);
    }
  };

  const hasBar = !!toolbar || !!csv || (!!storageKey && choosable.length > 0);
  const span = visible.length + (rowActions ? 1 : 0) + (renderExpanded ? 1 : 0);
  const firstLoad = loading && !rows;
  const failed = error !== null && error !== undefined;

  return (
    <div className="sa-table-card" aria-busy={loading || undefined}>
      {hasBar && (
        <div className="sa-table-bar">
          <div className="sa-table-bar-start">{toolbar}</div>
          <div className="sa-table-bar-end">
            {csv && (
              <button type="button" className="sa-btn sa-btn-sm" onClick={() => void exportCsv()} disabled={exporting || firstLoad}>
                <Icon name="fa-file-csv" /> {exporting ? t.exporting : t.exportCsv}
              </button>
            )}
            {storageKey && choosable.length > 0 && (
              <div className="sa-cols" ref={chooserRef}>
                <button
                  type="button"
                  className="sa-btn sa-btn-sm"
                  aria-expanded={chooser}
                  aria-controls={chooser ? chooserId : undefined}
                  aria-label={t.table.columnsAria}
                  onClick={() => setChooser((v) => !v)}
                >
                  <Icon name="fa-table-columns" /> {t.table.columns}
                </button>
                {chooser && (
                  <div
                    className="sa-cols-pop"
                    id={chooserId}
                    role="group"
                    aria-label={t.table.columnsAria}
                    onKeyDown={(e) => {
                      if (e.key === 'Escape') setChooser(false);
                    }}
                  >
                    {choosable.map((c) => (
                      <label key={c.id} className="sa-check">
                        <input
                          type="checkbox"
                          checked={!hidden.includes(c.id)}
                          onChange={(e) =>
                            saveHidden(e.target.checked ? hidden.filter((x) => x !== c.id) : [...hidden, c.id])
                          }
                        />
                        <span>{c.header}</span>
                      </label>
                    ))}
                    <button type="button" className="sa-link" onClick={() => saveHidden(defaultHidden)}>
                      {t.table.columnsReset}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {failed && rows && (
        <div className="sa-table-stale" role="alert">
          <ErrorState error={error} onRetry={onRetry} compact />
        </div>
      )}

      {firstLoad ? (
        <div className="sa-table-state">
          <LoadingSkeleton variant="table" rows={8} />
        </div>
      ) : failed && !rows ? (
        <div className="sa-table-state">
          <ErrorState error={error} onRetry={onRetry} />
        </div>
      ) : shown.length === 0 ? (
        <div className="sa-table-state">
          {empty || <EmptyState title={filtered ? t.table.noRowsFiltered : t.table.noRows} icon={filtered ? 'fa-filter' : 'fa-inbox'} compact />}
        </div>
      ) : (
        <div className={cx('sa-table-wrap', loading && 'sa-table-loading')} style={maxHeight ? ({ '--sa-table-max': maxHeight } as React.CSSProperties) : undefined}>
          <table className="sa-table">
            <caption className="sa-sr-only">{caption}</caption>
            <thead>
              <tr>
                {renderExpanded && (
                  <th scope="col" className="sa-th-narrow">
                    <span className="sa-sr-only">{t.table.expandRow}</span>
                  </th>
                )}
                {visible.map((col) => {
                  const on = activeSort?.key === col.id;
                  const align = col.align || (col.numeric ? 'end' : 'start');
                  return (
                    <th
                      key={col.id}
                      scope="col"
                      className={cx(`sa-al-${align}`)}
                      style={col.minWidth ? ({ '--sa-col-min': col.minWidth } as React.CSSProperties) : undefined}
                      aria-sort={on ? (activeSort?.dir === 'asc' ? 'ascending' : 'descending') : undefined}
                    >
                      {col.sortable ? (
                        <button
                          type="button"
                          className={cx('sa-th-sort', on && 'sa-th-sort-on')}
                          title={t.table.sortBy(col.header)}
                          onClick={() => clickSort(col)}
                        >
                          <span>{col.header}</span>
                          <Icon name={on ? (activeSort?.dir === 'asc' ? 'fa-arrow-up' : 'fa-arrow-down') : 'fa-sort'} />
                          {on && (
                            <span className="sa-sr-only">{activeSort?.dir === 'asc' ? t.table.sortedAsc : t.table.sortedDesc}</span>
                          )}
                        </button>
                      ) : (
                        col.header
                      )}
                    </th>
                  );
                })}
                {rowActions && (
                  <th scope="col" className="sa-th-actions">
                    <span className="sa-sr-only">{t.table.actions}</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody>
              {shown.map((row) => {
                const key = rowKey(row);
                const detail = renderExpanded && open[key] ? renderExpanded(row) : null;
                return (
                  <FragmentRow key={key}>
                    <tr
                      className={cx(onRowClick && 'sa-tr-click', rowClass?.(row))}
                      tabIndex={onRowClick ? 0 : undefined}
                      onClick={onRowClick ? () => onRowClick(row) : undefined}
                      onKeyDown={
                        onRowClick
                          ? (e) => {
                              if (e.key === 'Enter' && e.target === e.currentTarget) onRowClick(row);
                            }
                          : undefined
                      }
                    >
                      {renderExpanded && (
                        <td className="sa-th-narrow">
                          <button
                            type="button"
                            className="sa-icon-btn"
                            aria-expanded={!!open[key]}
                            aria-label={open[key] ? t.table.collapseRow : t.table.expandRow}
                            onClick={(e) => {
                              e.stopPropagation();
                              setOpen((m) => ({ ...m, [key]: !m[key] }));
                            }}
                          >
                            <Icon name={open[key] ? 'fa-chevron-down' : 'fa-chevron-right'} flip={!open[key]} />
                          </button>
                        </td>
                      )}
                      {visible.map((col, i) => {
                        const align = col.align || (col.numeric ? 'end' : 'start');
                        const className = cx(`sa-al-${align}`, col.numeric && 'sa-num', col.wrap && 'sa-wrap');
                        return i === 0 ? (
                          <th key={col.id} scope="row" className={className}>
                            {col.cell(row)}
                          </th>
                        ) : (
                          <td key={col.id} className={className}>
                            {col.cell(row)}
                          </td>
                        );
                      })}
                      {rowActions && (
                        <td className="sa-th-actions" onClick={(e) => e.stopPropagation()}>
                          {rowActions(row)}
                        </td>
                      )}
                    </tr>
                    {detail && (
                      <tr className="sa-tr-detail">
                        <td colSpan={span}>{detail}</td>
                      </tr>
                    )}
                  </FragmentRow>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      {(paging || local > 0) && total > 0 && !firstLoad && (
        <div className="sa-pager">
          <span className="sa-pager-range">
            {t.table.range(
              `⁦${fmt.count((page - 1) * pageSize + 1)}⁩`,
              `⁦${fmt.count(Math.min(page * pageSize, total))}⁩`,
              `⁦${fmt.count(total)}⁩`,
            )}
          </span>
          {paging?.onPageSize && (
            <label className="sa-pager-size">
              <span>{t.table.rowsPerPage}</span>
              <select className="sa-select" value={pageSize} onChange={(e) => paging.onPageSize?.(Number(e.target.value))}>
                {(paging.pageSizes || [25, 50, 100]).map((n) => (
                  <option key={n} value={n}>
                    {n}
                  </option>
                ))}
              </select>
            </label>
          )}
          <div className="sa-pager-nav">
            <button type="button" className="sa-icon-btn" disabled={page <= 1} onClick={() => setPage(page - 1)} aria-label={t.table.prevPage} title={t.table.prevPage}>
              <Icon name="fa-chevron-left" flip />
            </button>
            <bdi dir="ltr" className="sa-pager-page">
              {page} / {pages}
            </bdi>
            <button type="button" className="sa-icon-btn" disabled={page >= pages} onClick={() => setPage(page + 1)} aria-label={t.table.nextPage} title={t.table.nextPage}>
              <Icon name="fa-chevron-right" flip />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function FragmentRow({ children }: { children: ReactNode }) {
  return <>{children}</>;
}
