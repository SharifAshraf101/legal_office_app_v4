// The shared pieces of the Super Admin console. Import from here:
//   import { DataTable, KpiCard, Money, Tech, … } from '@/components/admin/ui';
// Each file starts with a usage note (props and one example).

export { cx, Icon, usePortalHost, useStableId } from './util';
export { Tech, Name, Dash } from './Tech';
export { Money, BasisTag, type Basis } from './Money';
export { StatusBadge, type Tone } from './StatusBadge';
export { KpiCard, type KpiDelta } from './KpiCard';
export { EmptyState, LoadingSkeleton, ErrorState } from './States';
export { PageHeader, Card, Field, Note, KeyValue } from './Layout';
export { Tabs, TabPanel, type TabItem } from './Tabs';
export { QuotaBar } from './QuotaBar';
export { Dialog, ConfirmDialog } from './ConfirmDialog';
export { ActionMenu, type ActionGroup, type ActionItem } from './ActionMenu';
export { FilterToolbar, FilterSelect, type FilterChip } from './FilterToolbar';
export { DateRangeSelector } from './DateRangeSelector';
export { DataTable, type Column, type Paging, type SortDir, type SortState } from './DataTable';
export { BarChart, LineChart, type ChartSeries } from './Charts';
