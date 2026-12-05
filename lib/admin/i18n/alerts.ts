// Wording of the alerts. The API sends an alert's `type` and `params` and no
// prose; the sentences are written here — shared by the Overview ("action
// required") and the Alerts module.
//
// Usage:
//   const ta = useTexts(alertTexts);
//   const { fmt, t } = useAdmin();
//   alertTitle(ta, alert.type)                    // short name of the type
//   describeAlert(ta, t, fmt, alert)              // one sentence from type + params
//   alertTarget(alert)                            // where it is fixed: { module, params }
//
// The office's name is not part of the sentence: show it beside the text
// (`alert.office_name` in <bdi>).

import type { AdminAlert } from '../api';
import { isolateLtr, type AdminFormat } from '../format';
import { arDays, enDays, heDays, type AdminModuleId, type CommonTexts, type Dict } from './common';

const he = {
  titles: {
    pending_approval: 'ממתין לאישור',
    trial_expiring: 'תקופת ניסיון עומדת להסתיים',
    trial_expired: 'תקופת ניסיון הסתיימה',
    payment_past_due: 'חוב פתוח',
    subscription_expired: 'מנוי פג',
    subscription_expiring: 'מנוי עומד להסתיים',
    ai_quota_warning: 'מתקרב לתקציב ה-AI',
    ai_quota_exceeded: 'חריגה מתקציב ה-AI',
    ai_model_unpriced: 'מודל ללא מחיר',
    ai_cost_spike: 'קפיצה בעלות ה-AI',
    negative_contribution: 'תרומה שלילית',
    fx_missing: 'חסר שער דולר–שקל',
  },
  /** "…הניסיון מסתיימת מחר" — the subject is feminine in Hebrew and Arabic. */
  endsIn: (n: number) => (n <= 0 ? 'מסתיימת היום' : n === 1 ? 'מסתיימת מחר' : `מסתיימת בעוד ${heDays(n)}`),
  pending_approval: (since: string) => `בקשת הרשמה ממתינה לאישור מאז ${since}.`,
  trial_expiring: (when: string, date: string) => `תקופת הניסיון ${when} (${date}).`,
  trial_expired: (ago: string, date: string) => `תקופת הניסיון הסתיימה לפני ${ago} (${date}) ולא נרשם תשלום.`,
  payment_past_due: (late: string, date: string, price: string) =>
    `התקופה ששולמה הסתיימה ב-${date} — ${late} באיחור, בתוך תקופת החסד. מחיר חודשי: ${price}.`,
  subscription_expired: (late: string, date: string, price: string) =>
    `התקופה ששולמה הסתיימה ב-${date} — ${late} באיחור, אחרי תקופת החסד. המשרד בקריאה בלבד. מחיר חודשי: ${price}.`,
  subscription_expiring: (when: string, date: string) => `התקופה ששולמה ${when} (${date}).`,
  ai_quota_warning: (pct: string, used: string, budget: string, month: string) =>
    `נוצלו ${pct} מתקציב ה-AI של ${month}: ${used} מתוך ${budget}.`,
  ai_quota_exceeded: (pct: string, used: string, budget: string, month: string) =>
    `תקציב ה-AI של ${month} נוצל במלואו: ${used} מתוך ${budget} (${pct}).`,
  quotaBlocked: 'קריאות AI נוספות נחסמות.',
  quotaAllowed: 'הקריאות ממשיכות — המסלול מתיר חריגה.',
  ai_model_unpriced: (model: string, calls: string, from: string, to: string) =>
    `למודל ${model} יש ${calls} קריאות (⁦${from} – ${to}⁩) בלי מחיר — העלות שלהן אינה נספרת.`,
  ai_cost_spike: (cost: string, month: string, prev: string, prevMonth: string, factor: string) =>
    `עלות ה-AI ב-${month} היא ${cost}, פי ${factor} מ-${prevMonth} (${prev}).`,
  ai_cost_spike_from_zero: (cost: string, month: string, prevMonth: string) =>
    `עלות ה-AI ב-${month} היא ${cost}; ב-${prevMonth} לא הייתה עלות.`,
  negative_contribution: (month: string, contribution: string, revenue: string, costs: string) =>
    `התרומה ב-${month} שלילית: ${contribution} (הכנסה ${revenue}, עלויות ישירות ${costs}).`,
  negativeTrial: 'המשרד בתקופת ניסיון.',
  negativeComplimentary: 'המשרד פטור מתשלום.',
  fx_missing: 'נרשם שימוש ב-AI אך לא הוזן אף שער דולר–שקל, ולכן אין עלות בשקלים.',
  unknownType: 'התראה מסוג שהממשק אינו מכיר.',
};

export type AlertTexts = typeof he;

const ar: AlertTexts = {
  titles: {
    pending_approval: 'بانتظار الموافقة',
    trial_expiring: 'الفترة التجريبية توشك على الانتهاء',
    trial_expired: 'انتهت الفترة التجريبية',
    payment_past_due: 'دفعة مستحقة',
    subscription_expired: 'انتهى الاشتراك',
    subscription_expiring: 'الاشتراك يوشك على الانتهاء',
    ai_quota_warning: 'اقتراب من ميزانية الذكاء الاصطناعي',
    ai_quota_exceeded: 'تجاوز ميزانية الذكاء الاصطناعي',
    ai_model_unpriced: 'نموذج بلا سعر',
    ai_cost_spike: 'قفزة في تكلفة الذكاء الاصطناعي',
    negative_contribution: 'مساهمة سالبة',
    fx_missing: 'سعر صرف الدولار–الشيكل ناقص',
  },
  endsIn: (n) => (n <= 0 ? 'تنتهي اليوم' : n === 1 ? 'تنتهي غدًا' : `تنتهي بعد ${arDays(n)}`),
  pending_approval: (since) => `طلب تسجيل بانتظار الموافقة منذ ${since}.`,
  trial_expiring: (when, date) => `الفترة التجريبية ${when} (${date}).`,
  trial_expired: (ago, date) => `انتهت الفترة التجريبية قبل ${ago} (${date}) ولم تُسجَّل دفعة.`,
  payment_past_due: (late, date, price) =>
    `انتهت الفترة المدفوعة في ${date} — متأخر ${late}، ضمن فترة السماح. السعر الشهري: ${price}.`,
  subscription_expired: (late, date, price) =>
    `انتهت الفترة المدفوعة في ${date} — متأخر ${late}، بعد فترة السماح. المكتب للقراءة فقط. السعر الشهري: ${price}.`,
  subscription_expiring: (when, date) => `الفترة المدفوعة ${when} (${date}).`,
  ai_quota_warning: (pct, used, budget, month) =>
    `استُخدم ${pct} من ميزانية الذكاء الاصطناعي لشهر ${month}: ${used} من ${budget}.`,
  ai_quota_exceeded: (pct, used, budget, month) =>
    `استُنفدت ميزانية الذكاء الاصطناعي لشهر ${month}: ${used} من ${budget} (${pct}).`,
  quotaBlocked: 'الطلبات الإضافية محظورة.',
  quotaAllowed: 'الطلبات مستمرة — الباقة تسمح بالتجاوز.',
  ai_model_unpriced: (model, calls, from, to) =>
    `للنموذج ${model} ${calls} طلبًا (⁦${from} – ${to}⁩) بلا سعر — تكلفتها غير محسوبة.`,
  ai_cost_spike: (cost, month, prev, prevMonth, factor) =>
    `تكلفة الذكاء الاصطناعي في ${month} هي ${cost}، أي ${factor} أضعاف ${prevMonth} (${prev}).`,
  ai_cost_spike_from_zero: (cost, month, prevMonth) =>
    `تكلفة الذكاء الاصطناعي في ${month} هي ${cost}؛ في ${prevMonth} لم تكن هناك تكلفة.`,
  negative_contribution: (month, contribution, revenue, costs) =>
    `المساهمة في ${month} سالبة: ${contribution} (الإيرادات ${revenue}، التكاليف المباشرة ${costs}).`,
  negativeTrial: 'المكتب في فترة تجريبية.',
  negativeComplimentary: 'المكتب معفى من الدفع.',
  fx_missing: 'سُجّل استخدام للذكاء الاصطناعي ولم يُدخَل أي سعر صرف للدولار–الشيكل، ولذلك لا توجد تكلفة بالشيكل.',
  unknownType: 'تنبيه من نوع لا تعرفه الواجهة.',
};

const en: AlertTexts = {
  titles: {
    pending_approval: 'Pending approval',
    trial_expiring: 'Trial ending soon',
    trial_expired: 'Trial ended',
    payment_past_due: 'Outstanding payment',
    subscription_expired: 'Subscription expired',
    subscription_expiring: 'Subscription ending soon',
    ai_quota_warning: 'Near the AI budget',
    ai_quota_exceeded: 'AI budget exceeded',
    ai_model_unpriced: 'Model without a price',
    ai_cost_spike: 'AI cost spike',
    negative_contribution: 'Negative contribution',
    fx_missing: 'USD–ILS rate missing',
  },
  endsIn: (n) => (n <= 0 ? 'ends today' : n === 1 ? 'ends tomorrow' : `ends in ${enDays(n)}`),
  pending_approval: (since) => `A registration has been waiting for approval since ${since}.`,
  trial_expiring: (when, date) => `The trial ${when} (${date}).`,
  trial_expired: (ago, date) => `The trial ended ${ago} ago (${date}) and no payment was recorded.`,
  payment_past_due: (late, date, price) =>
    `The paid period ended on ${date} — ${late} overdue, inside the grace period. Monthly price: ${price}.`,
  subscription_expired: (late, date, price) =>
    `The paid period ended on ${date} — ${late} overdue, past the grace period. The office is read-only. Monthly price: ${price}.`,
  subscription_expiring: (when, date) => `The paid period ${when} (${date}).`,
  ai_quota_warning: (pct, used, budget, month) =>
    `${pct} of the AI budget for ${month} is used: ${used} of ${budget}.`,
  ai_quota_exceeded: (pct, used, budget, month) =>
    `The AI budget for ${month} is used up: ${used} of ${budget} (${pct}).`,
  quotaBlocked: 'Further AI calls are refused.',
  quotaAllowed: 'Calls continue — the plan allows going over.',
  ai_model_unpriced: (model, calls, from, to) =>
    `Model ${model} has ${calls} calls (⁦${from} – ${to}⁩) without a price — their cost is not counted.`,
  ai_cost_spike: (cost, month, prev, prevMonth, factor) =>
    `AI cost in ${month} is ${cost}, ${factor}× that of ${prevMonth} (${prev}).`,
  ai_cost_spike_from_zero: (cost, month, prevMonth) =>
    `AI cost in ${month} is ${cost}; there was no cost in ${prevMonth}.`,
  negative_contribution: (month, contribution, revenue, costs) =>
    `Contribution in ${month} is negative: ${contribution} (revenue ${revenue}, direct costs ${costs}).`,
  negativeTrial: 'The office is on a trial.',
  negativeComplimentary: 'The office is exempt from payment.',
  fx_missing: 'AI usage is recorded but no USD–ILS rate was ever entered, so there is no cost in shekels.',
  unknownType: 'An alert of a type this interface does not know.',
};

export const alertTexts: Dict<AlertTexts> = { he, ar, en };

/** Short name of an alert type; an unknown type comes back as its code. */
export function alertTitle(ta: AlertTexts, type: string): string {
  return (ta.titles as Record<string, string>)[type] ?? isolateLtr(type);
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null);

/** One sentence for an alert, written from its `type` and `params`. Values
 *  are formatted here and isolated so they cannot reorder the sentence. */
export function describeAlert(ta: AlertTexts, t: CommonTexts, fmt: AdminFormat, alert: AdminAlert): string {
  const p = alert.params || {};
  const dash = '—';
  const date = (v: unknown) => (str(v) ? isolateLtr(fmt.date(str(v) as string)) : dash);
  const month = (v: unknown) => (str(v) ? fmt.month(str(v) as string) : dash);
  const usd = (v: unknown) => (num(v) === null ? dash : isolateLtr(fmt.usd(num(v) as number)));
  const ils = (v: unknown) => (num(v) === null ? dash : isolateLtr(fmt.ils(num(v) as number)));
  const pct = (v: unknown) => (num(v) === null ? dash : isolateLtr(fmt.pct(num(v) as number)));
  const days = (v: unknown) => t.daysCount(Math.abs(num(v) ?? 0));
  const price = () =>
    num(p.price_amount) === null
      ? dash
      : isolateLtr(fmt.money(num(p.price_amount) as number, str(p.price_currency) || 'ILS'));

  switch (alert.type) {
    case 'pending_approval':
      return ta.pending_approval(date(p.created_at ?? alert.created_at));
    case 'trial_expiring':
      return ta.trial_expiring(ta.endsIn(num(p.days_left) ?? 0), date(p.trial_ends_at));
    case 'trial_expired':
      return ta.trial_expired(days(p.days_since), date(p.trial_ends_at));
    case 'payment_past_due':
      return ta.payment_past_due(days(p.days_overdue), date(p.paid_until), price());
    case 'subscription_expired':
      return ta.subscription_expired(days(p.days_overdue), date(p.paid_until), price());
    case 'subscription_expiring':
      return ta.subscription_expiring(ta.endsIn(num(p.days_left) ?? 0), date(p.paid_until));
    case 'ai_quota_warning':
      return ta.ai_quota_warning(pct(p.used_pct), usd(p.used_usd), usd(p.budget_usd), month(p.month));
    case 'ai_quota_exceeded':
      return (
        ta.ai_quota_exceeded(pct(p.used_pct), usd(p.used_usd), usd(p.budget_usd), month(p.month)) +
        ' ' +
        (p.overage_policy === 'block' ? ta.quotaBlocked : ta.quotaAllowed)
      );
    case 'ai_model_unpriced':
      return ta.ai_model_unpriced(
        isolateLtr(str(p.model) || dash),
        isolateLtr(fmt.count(num(p.calls) ?? 0)),
        date(p.first_day),
        date(p.last_day),
      );
    case 'ai_cost_spike':
      return num(p.factor) === null
        ? ta.ai_cost_spike_from_zero(usd(p.cost_usd), month(p.month), month(p.previous_month))
        : ta.ai_cost_spike(
            usd(p.cost_usd),
            month(p.month),
            usd(p.previous_cost_usd),
            month(p.previous_month),
            isolateLtr(fmt.number(num(p.factor) as number, 1)),
          );
    case 'negative_contribution': {
      const base = ta.negative_contribution(
        month(p.month),
        ils(p.contribution),
        ils(p.revenue),
        ils(p.total_direct_costs),
      );
      if (p.is_trial === true) return `${base} ${ta.negativeTrial}`;
      if (p.is_complimentary === true) return `${base} ${ta.negativeComplimentary}`;
      return base;
    }
    case 'fx_missing':
      return ta.fx_missing;
    default:
      return ta.unknownType;
  }
}

/** Where an alert is fixed: the module (and its URL parameters) that deals
 *  with it. The caller checks `nav.has(module)` — a module that is not built
 *  yet has no link — and can fall back to the office (`alert.tenant_id`). */
export function alertTarget(alert: AdminAlert): { module: AdminModuleId; params: Record<string, string> } {
  const office = alert.tenant_id ? { office: alert.tenant_id } : null;
  switch (alert.type) {
    case 'ai_model_unpriced':
      return { module: 'model-prices', params: {} };
    case 'fx_missing':
      return { module: 'model-prices', params: { tab: 'fx' } };
    case 'ai_quota_warning':
    case 'ai_quota_exceeded':
      return { module: 'offices', params: office ? { ...office, tab: 'limits' } : {} };
    case 'ai_cost_spike':
      return { module: 'offices', params: office ? { ...office, tab: 'ai' } : {} };
    case 'negative_contribution':
      return { module: 'profitability', params: {} };
    case 'payment_past_due':
    case 'subscription_expired':
    case 'subscription_expiring':
      return { module: 'offices', params: office ? { ...office, tab: 'billing' } : {} };
    case 'trial_expiring':
    case 'trial_expired':
      return { module: 'offices', params: office ? { ...office, tab: 'subscription' } : {} };
    case 'pending_approval':
    default:
      return { module: 'offices', params: office ?? {} };
  }
}
