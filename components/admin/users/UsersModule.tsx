'use client';

// Users: every user of every office, read-only (GET /api/admin/users).
// URL parameters: q, page, size.

import type { AdminUser } from '@/lib/admin/api';
import { isolate } from '@/lib/admin/format';
import { usersTexts } from '@/lib/admin/i18n/users';
import { useLoad } from '@/lib/admin/useLoad';
import { useAdmin, useTexts } from '../AdminContext';
import { Dash, DataTable, EmptyState, FilterToolbar, Name, Note, PageHeader, Tech, type Column } from '../ui';

const SIZES = [25, 50, 100];
const CSV_PAGE = 500;

export default function UsersModule() {
  const { api, nav, t, fmt } = useAdmin();
  const tx = useTexts(usersTexts);
  const p = nav.params;
  const q = p.q || '';
  const size = SIZES.includes(Number(p.size)) ? Number(p.size) : 50;
  const page = Math.max(1, Number(p.page) || 1);

  const { data, error, loading, reload, loadedAt } = useLoad(
    () => api.users({ q: q || undefined, limit: size, offset: (page - 1) * size }),
    [q, size, page],
  );

  /** every user matching the search, for the export (the API gives 500 at most per request) */
  const allRows = async (): Promise<AdminUser[]> => {
    const out: AdminUser[] = [];
    for (;;) {
      const res = await api.users({ q: q || undefined, limit: CSV_PAGE, offset: out.length });
      out.push(...res.users);
      if (res.users.length === 0 || out.length >= res.total) return out;
    }
  };

  const columns: Column<AdminUser>[] = [
    {
      id: 'name',
      header: tx.cols.name,
      hideable: false,
      minWidth: '10rem',
      wrap: true,
      cell: (u) => <Name className="sa-strong" empty={tx.noName}>{u.name}</Name>,
      csv: (u) => u.name ?? '',
    },
    { id: 'email', header: tx.cols.email, cell: (u) => <Tech>{u.email}</Tech>, csv: (u) => u.email ?? '' },
    {
      id: 'office',
      header: tx.cols.office,
      minWidth: '13rem',
      wrap: true,
      cell: (u) =>
        u.office_name ? (
          <button type="button" className="sa-link" title={tx.openOffice(isolate(u.office_name))} onClick={() => nav.openOffice(u.tenant_id)}>
            <Name>{u.office_name}</Name>
          </button>
        ) : (
          <Dash reason={tx.officeGone} />
        ),
      csv: (u) => u.office_name ?? '',
    },
    { id: 'officeId', header: tx.cols.officeId, defaultHidden: true, cell: (u) => <Tech mono truncate={14}>{u.tenant_id}</Tech>, csv: (u) => u.tenant_id },
    {
      id: 'role',
      header: tx.cols.role,
      cell: (u) => (t.role as Record<string, string>)[u.role] ?? <Tech mono>{u.role}</Tech>,
      csv: (u) => u.role,
    },
    {
      id: 'joined',
      header: tx.cols.joined,
      cell: (u) => (u.created_at ? <Tech>{fmt.date(u.created_at)}</Tech> : <Dash />),
      csv: (u) => u.created_at ?? '',
    },
    {
      id: 'lastSignIn',
      header: tx.cols.lastSignIn,
      cell: (u) => (u.last_sign_in_at ? <Tech>{fmt.dateTime(u.last_sign_in_at)}</Tech> : <Dash reason={t.missing.noSession} />),
      csv: (u) => u.last_sign_in_at ?? '',
    },
    { id: 'id', header: tx.cols.id, defaultHidden: true, cell: (u) => <Tech mono truncate={14}>{u.id}</Tech>, csv: (u) => u.id },
  ];

  return (
    <div className="sa-stack">
      <PageHeader title={t.nav.users} subtitle={tx.subtitle} onRefresh={reload} refreshing={loading} updatedAt={loadedAt} />
      <FilterToolbar
        search={{ value: q, onChange: (value) => nav.set({ q: value || null, page: null }), placeholder: tx.searchPlaceholder }}
        onReset={() => nav.set({ q: null, page: null })}
        canReset={!!q}
      />
      <DataTable
        caption={t.nav.users}
        columns={columns}
        rows={data?.users}
        rowKey={(u) => `${u.tenant_id}:${u.id}`}
        paging={{
          page,
          pageSize: size,
          total: data?.total ?? 0,
          pageSizes: SIZES,
          onPage: (next) => nav.set({ page: next > 1 ? next : null }),
          onPageSize: (next) => nav.set({ size: next === 50 ? null : next, page: null }),
        }}
        storageKey="users"
        csv={{ filename: 'users', rows: allRows }}
        loading={loading}
        error={error}
        onRetry={reload}
        filtered={!!q}
        empty={q ? undefined : <EmptyState compact icon="fa-users" title={tx.noUsers} />}
      />
      <Note>{tx.help}</Note>
    </div>
  );
}
