// The module registry of the Super Admin console.
//
// ADDING A MODULE = one line in ADMIN_MODULES below + the module's own files:
//   1. components/admin/<module>/<Module>Module.tsx   — a client component, default export, no props.
//      It reads everything from useAdmin() (api, nav, t, fmt…) and its own dictionary.
//   2. lib/admin/i18n/<module>.ts                      — its texts ({ he, ar, en }, ar/en typed against he).
//   3. the line here:   users: { icon: 'fa-users', component: UsersModule },
//
// The sidebar shows the registered modules only, in the fixed order of MODULE_ORDER; a module that
// is not registered is simply absent (and `nav.has(id)` is false, so nothing links to it).
// The sidebar label is `t.nav[id]` (lib/admin/i18n/common.ts — all twelve are already there).
// `counter` puts a number beside the label: 'pendingOffices' | 'openAlerts' (kept by the shell;
// call refreshCounters() from useAdmin() after an action that changes one).
// The URL is `/admin/?m=<id>&…`; each module owns the names of its other parameters.

import type { ComponentType } from 'react';
import type { AdminModuleId } from '@/lib/admin/i18n/common';
import type { AdminCounters } from './AdminContext';
import AiModule from './ai/AiModule';
import AlertsModule from './alerts/AlertsModule';
import AuditModule from './audit/AuditModule';
import BillingModule from './billing/BillingModule';
import OfficesModule from './offices/OfficesModule';
import ModelPricesModule from './modelPrices/ModelPricesModule';
import OverviewModule from './overview/OverviewModule';
import PlansModule from './plans/PlansModule';
import ProfitabilityModule from './profitability/ProfitabilityModule';
import SettingsModule from './settings/SettingsModule';
import SubscriptionsModule from './subscriptions/SubscriptionsModule';
import UsersModule from './users/UsersModule';

export interface AdminModuleEntry {
  /** Font Awesome 6 solid icon name, e.g. 'fa-users' */
  icon: string;
  component: ComponentType;
  counter?: keyof AdminCounters;
}

/** The order of the sidebar. Do not reorder. */
export const MODULE_ORDER: AdminModuleId[] = [
  'overview',
  'offices',
  'users',
  'subscriptions',
  'plans',
  'billing',
  'ai',
  'model-prices',
  'profitability',
  'alerts',
  'audit',
  'settings',
];

export const ADMIN_MODULES: Partial<Record<AdminModuleId, AdminModuleEntry>> = {
  overview: { icon: 'fa-gauge', component: OverviewModule },
  offices: { icon: 'fa-building', component: OfficesModule, counter: 'pendingOffices' },
  users: { icon: 'fa-users', component: UsersModule },
  subscriptions: { icon: 'fa-id-card', component: SubscriptionsModule },
  plans: { icon: 'fa-layer-group', component: PlansModule },
  billing: { icon: 'fa-receipt', component: BillingModule },
  ai: { icon: 'fa-microchip', component: AiModule },
  'model-prices': { icon: 'fa-tags', component: ModelPricesModule },
  profitability: { icon: 'fa-scale-balanced', component: ProfitabilityModule },
  alerts: { icon: 'fa-bell', component: AlertsModule, counter: 'openAlerts' },
  audit: { icon: 'fa-clock-rotate-left', component: AuditModule },
  settings: { icon: 'fa-sliders', component: SettingsModule },
};

export const DEFAULT_MODULE: AdminModuleId = 'overview';
