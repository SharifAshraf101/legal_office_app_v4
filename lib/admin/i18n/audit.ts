// Wording of the audit log's actions, targets and field names — shared by the
// Overview (recent activity), the office profile (Activity, Subscription
// history) and the Audit Log module.
//
// Usage:
//   const ta = useTexts(auditTexts);
//   auditActionLabel(ta, row.action)        // "הושעה משרד"; an unknown action comes back as its code
//   ta.actor(row.actor) is not needed: show the actor with <Tech>, except
//   'system' / 'admin-token' -> ta.actors.system / ta.actors.token.

import type { Dict } from './common';

const he = {
  actions: {
    'office.approve': 'אישור משרד',
    'office.restore': 'החזרת גישה למשרד',
    'office.reject': 'דחיית בקשת הרשמה',
    'office.suspend': 'השעיית משרד',
    'office.archive': 'העברה לארכיון',
    'office.unarchive': 'הוצאה מהארכיון',
    'office.update': 'עדכון פרטי משרד',
    'office.ai_budget': 'שינוי תקציב AI למשרד',
    'office.plan_assign': 'שיוך מסלול',
    'office.password_reset_link': 'שליחת קישור לאיפוס סיסמה',
    'billing.price_change': 'שינוי מחיר',
    'billing.trial_extend': 'הארכת תקופת ניסיון',
    'billing.payment_recorded': 'רישום תשלום',
    'billing.manual_on': 'הפעלה ידנית (פטור מתשלום)',
    'billing.manual_off': 'סיום הפעלה ידנית',
    'billing.cancel': 'עצירת מנוי',
    'billing.reactivate': 'הפעלת מנוי מחדש',
    'billing.plan_label': 'שינוי סוג המינוי',
    'billing.note': 'עדכון הערת חיוב',
    'plan.create': 'יצירת מסלול',
    'plan.update': 'עדכון מסלול',
    'model_price.create': 'הוספת גרסת מחיר למודל',
    'model_price.status': 'שינוי מצב של גרסת מחיר',
    'fx.set': 'הזנת שער דולר–שקל',
    'settings.update': 'שינוי הגדרת מערכת',
    'alert.acknowledge': 'התראה סומנה בטיפול',
    'alert.resolve': 'התראה נסגרה',
    'alert.reopen': 'התראה נפתחה מחדש',
    'system.migrate': 'יצירת טבלאות המערכת',
  },
  targets: {
    office: 'משרד',
    user: 'משתמש',
    plan: 'מסלול',
    model_price: 'מחיר מודל',
    fx_rate: 'שער חליפין',
    setting: 'הגדרה',
    alert: 'התראה',
    system: 'מערכת',
  },
  actors: { system: 'המערכת', token: 'טוקן הניהול' },
  colTime: 'מועד',
  colActor: 'מבצע',
  colAction: 'פעולה',
  colTarget: 'יעד',
  colOffice: 'משרד',
  colReason: 'סיבה',
  colResult: 'תוצאה',
  noReason: 'לא נכתבה סיבה',
  before: 'לפני',
  after: 'אחרי',
  changes: 'הערכים שהשתנו',
  noChanges: 'לא נרשמו ערכים.',
  officeGone: 'משרד שנמחק',
  empty: 'עדיין לא נרשמו פעולות.',
};

export type AuditTexts = typeof he;

const ar: AuditTexts = {
  actions: {
    'office.approve': 'الموافقة على مكتب',
    'office.restore': 'إعادة الوصول إلى مكتب',
    'office.reject': 'رفض طلب التسجيل',
    'office.suspend': 'تعليق مكتب',
    'office.archive': 'نقل إلى الأرشيف',
    'office.unarchive': 'إخراج من الأرشيف',
    'office.update': 'تحديث بيانات المكتب',
    'office.ai_budget': 'تغيير ميزانية الذكاء الاصطناعي للمكتب',
    'office.plan_assign': 'إسناد باقة',
    'office.password_reset_link': 'إرسال رابط إعادة تعيين كلمة المرور',
    'billing.price_change': 'تغيير السعر',
    'billing.trial_extend': 'تمديد الفترة التجريبية',
    'billing.payment_recorded': 'تسجيل دفعة',
    'billing.manual_on': 'تفعيل يدوي (إعفاء من الدفع)',
    'billing.manual_off': 'إنهاء التفعيل اليدوي',
    'billing.cancel': 'إيقاف الاشتراك',
    'billing.reactivate': 'إعادة تفعيل الاشتراك',
    'billing.plan_label': 'تغيير نوع الاشتراك',
    'billing.note': 'تحديث ملاحظة الفوترة',
    'plan.create': 'إنشاء باقة',
    'plan.update': 'تحديث باقة',
    'model_price.create': 'إضافة إصدار سعر لنموذج',
    'model_price.status': 'تغيير حالة إصدار سعر',
    'fx.set': 'إدخال سعر صرف الدولار–الشيكل',
    'settings.update': 'تغيير إعداد في النظام',
    'alert.acknowledge': 'وُضع التنبيه قيد المعالجة',
    'alert.resolve': 'أُغلق التنبيه',
    'alert.reopen': 'أُعيد فتح التنبيه',
    'system.migrate': 'إنشاء جداول النظام',
  },
  targets: {
    office: 'مكتب',
    user: 'مستخدم',
    plan: 'باقة',
    model_price: 'سعر نموذج',
    fx_rate: 'سعر صرف',
    setting: 'إعداد',
    alert: 'تنبيه',
    system: 'النظام',
  },
  actors: { system: 'النظام', token: 'رمز الإدارة' },
  colTime: 'الوقت',
  colActor: 'المنفِّذ',
  colAction: 'الإجراء',
  colTarget: 'الهدف',
  colOffice: 'المكتب',
  colReason: 'السبب',
  colResult: 'النتيجة',
  noReason: 'لم يُكتب سبب',
  before: 'قبل',
  after: 'بعد',
  changes: 'القيم التي تغيّرت',
  noChanges: 'لم تُسجَّل قيم.',
  officeGone: 'مكتب محذوف',
  empty: 'لم تُسجَّل إجراءات بعد.',
};

const en: AuditTexts = {
  actions: {
    'office.approve': 'Office approved',
    'office.restore': 'Office access restored',
    'office.reject': 'Registration rejected',
    'office.suspend': 'Office suspended',
    'office.archive': 'Office archived',
    'office.unarchive': 'Office unarchived',
    'office.update': 'Office details updated',
    'office.ai_budget': 'Office AI budget changed',
    'office.plan_assign': 'Plan assigned',
    'office.password_reset_link': 'Password reset link sent',
    'billing.price_change': 'Price changed',
    'billing.trial_extend': 'Trial extended',
    'billing.payment_recorded': 'Payment recorded',
    'billing.manual_on': 'Manual activation (payment exemption)',
    'billing.manual_off': 'Manual activation ended',
    'billing.cancel': 'Subscription stopped',
    'billing.reactivate': 'Subscription reactivated',
    'billing.plan_label': 'Subscription type changed',
    'billing.note': 'Billing note updated',
    'plan.create': 'Plan created',
    'plan.update': 'Plan updated',
    'model_price.create': 'Model price version added',
    'model_price.status': 'Model price version status changed',
    'fx.set': 'USD–ILS rate entered',
    'settings.update': 'System setting changed',
    'alert.acknowledge': 'Alert acknowledged',
    'alert.resolve': 'Alert resolved',
    'alert.reopen': 'Alert reopened',
    'system.migrate': 'System tables created',
  },
  targets: {
    office: 'Office',
    user: 'User',
    plan: 'Plan',
    model_price: 'Model price',
    fx_rate: 'Exchange rate',
    setting: 'Setting',
    alert: 'Alert',
    system: 'System',
  },
  actors: { system: 'System', token: 'Admin token' },
  colTime: 'Time',
  colActor: 'Actor',
  colAction: 'Action',
  colTarget: 'Target',
  colOffice: 'Office',
  colReason: 'Reason',
  colResult: 'Result',
  noReason: 'No reason written',
  before: 'Before',
  after: 'After',
  changes: 'Values changed',
  noChanges: 'No values recorded.',
  officeGone: 'Deleted office',
  empty: 'No actions recorded yet.',
};

export const auditTexts: Dict<AuditTexts> = { he, ar, en };

/** The label of an action, or null when the dictionary does not know it
 *  (show the code itself with <Tech> then). */
export function auditActionLabel(t: AuditTexts, action: string): string | null {
  return (t.actions as Record<string, string>)[action] ?? null;
}

export function auditTargetLabel(t: AuditTexts, target: string): string | null {
  return (t.targets as Record<string, string>)[target] ?? null;
}
