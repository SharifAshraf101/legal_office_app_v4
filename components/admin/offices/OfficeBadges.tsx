'use client';

// An office's three independent states, each as a badge, and the helpers behind them.
// Shared: the Law Firms table, the office profile, and any module that lists offices (Subscriptions).
//
//   <AccountBadge office={o} />        tenant.status + archived:  pending | active | suspended | archived
//   <SubscriptionBadge office={o} />   the billing `effective` state (Trial Period, Active Subscription…)
//   <PaymentBadge office={o} />        derived from what exists: paid until <date> / in grace / paid period
//                                      ended / trial not billed / trial ended unpaid / exempt / stopped.
//                                      Nothing a payment provider would say ("failed", "refunded") — there is none.
//   <OfficeBadges office={o} />        the three in a row (a state that does not apply is left out, not dashed)
//   <PlanName office={o} />            the effective plan's name in the interface language
//   accountState(o)                    'pending' | 'active' | 'suspended' | 'archived'
//   hasSubscription(o)                 false for the operator office and for an office that is not open

import type { Lang } from '@/types';
import type { Office } from '@/lib/admin/api';
import { isolateLtr } from '@/lib/admin/format';
import { useAdmin } from '../AdminContext';
import { Dash, Name, StatusBadge, type Tone } from '../ui';

export type AccountState = 'pending' | 'active' | 'suspended' | 'archived';

export const accountState = (o: Office): AccountState => (o.archived_at ? 'archived' : o.status);

/** Billing standing means something only for an open, non-operator office. */
export const hasSubscription = (o: Office): boolean => !o.is_operator && o.status === 'active' && !o.archived_at;

export function planName(o: Office, lang: Lang): string | null {
  const names = { he: o.plan_name_he, ar: o.plan_name_ar, en: o.plan_name_en };
  return names[lang] || o.plan_name_he || o.plan_name_en || o.plan_name_ar || null;
}

export function PlanName({ office }: { office: Office }) {
  const { lang, t } = useAdmin();
  if (office.is_operator) return <span>{t.operatorOffice}</span>;
  const name = planName(office, lang);
  return name ? <Name>{name}</Name> : <Dash reason={t.missing.notSet} quiet />;
}

const ACCOUNT_TONE: Record<AccountState, { tone: Tone; icon: string }> = {
  pending: { tone: 'warning', icon: 'fa-hourglass-half' },
  active: { tone: 'success', icon: 'fa-circle-check' },
  suspended: { tone: 'danger', icon: 'fa-ban' },
  archived: { tone: 'neutral', icon: 'fa-box-archive' },
};

export function AccountBadge({ office }: { office: Office }) {
  const { t } = useAdmin();
  const state = accountState(office);
  return (
    <StatusBadge {...ACCOUNT_TONE[state]} title={t.accountLabel}>
      {t.account[state]}
    </StatusBadge>
  );
}

const SUBSCRIPTION_TONE: Record<Office['billing']['effective'], { tone: Tone; icon: string }> = {
  trialing: { tone: 'info', icon: 'fa-flask' },
  active: { tone: 'success', icon: 'fa-circle-check' },
  past_due: { tone: 'warning', icon: 'fa-triangle-exclamation' },
  expired: { tone: 'danger', icon: 'fa-circle-xmark' },
  canceled: { tone: 'neutral', icon: 'fa-circle-stop' },
  manual: { tone: 'gold', icon: 'fa-hand' },
};

export function SubscriptionBadge({ office }: { office: Office }) {
  const { t } = useAdmin();
  if (office.is_operator) {
    return (
      <StatusBadge tone="neutral" icon="fa-building-shield" title={t.subscriptionLabel} quiet>
        {t.subscription.operator}
      </StatusBadge>
    );
  }
  if (!hasSubscription(office)) return <Dash reason={t.subscription.none} quiet />;
  const state = office.billing.effective;
  return (
    <StatusBadge {...SUBSCRIPTION_TONE[state]} title={t.subscriptionLabel}>
      {t.subscription[state]}
    </StatusBadge>
  );
}

export function PaymentBadge({ office }: { office: Office }) {
  const { t, fmt } = useAdmin();
  const b = office.billing;
  const label = t.paymentLabel;
  if (office.is_operator) return <Dash reason={t.payment.operator} quiet />;
  if (!hasSubscription(office)) return <Dash reason={t.payment.notStarted} quiet />;
  const day = (iso: string | null) => (iso ? isolateLtr(fmt.date(iso)) : '—');
  switch (b.effective) {
    case 'trialing':
      return (
        <StatusBadge tone="info" icon="fa-flask" title={label} quiet>
          {t.payment.trialNotBilled}
        </StatusBadge>
      );
    case 'manual':
      return (
        <StatusBadge tone="gold" icon="fa-hand" title={label} quiet>
          {t.payment.exempt}
        </StatusBadge>
      );
    case 'active':
      return (
        <StatusBadge tone="success" icon="fa-circle-check" title={label} quiet>
          {t.payment.paidUntil(day(b.entitled_until || office.paid_until))}
        </StatusBadge>
      );
    case 'past_due':
      return (
        <StatusBadge tone="warning" icon="fa-clock" title={label} quiet>
          {t.payment.inGrace(t.daysCount(Math.abs(b.days_left ?? 0)))}
        </StatusBadge>
      );
    case 'expired':
      return (
        <StatusBadge tone="danger" icon="fa-circle-xmark" title={label} quiet>
          {office.paid_until || office.last_paid_at
            ? t.payment.expiredAfterPaying(day(office.paid_until || b.entitled_until))
            : t.payment.trialEndedUnpaid}
        </StatusBadge>
      );
    case 'canceled':
    default:
      return (
        <StatusBadge tone="neutral" icon="fa-circle-stop" title={label} quiet>
          {t.payment.stopped}
        </StatusBadge>
      );
  }
}

export function OfficeBadges({ office }: { office: Office }) {
  return (
    <span className="sa-badges">
      <AccountBadge office={office} />
      {(office.is_operator || hasSubscription(office)) && <SubscriptionBadge office={office} />}
      {hasSubscription(office) && <PaymentBadge office={office} />}
    </span>
  );
}
