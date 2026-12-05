// Texts of the Audit Log MODULE (its page, filters and export). The wording of the actions, targets
// and table columns is shared and lives in ./audit.ts. Pattern: see ./common.ts.

import type { Dict } from './common';

const he = {
  subtitle: 'כל פעולה ניהולית שבוצעה בקונסולה: מי, מתי, מה, למה ומה השתנה. לקריאה בלבד.',
  appendOnly:
    'היומן נכתב בלבד — אי אפשר לשנות או למחוק שורה. הוא אינו מכיל סיסמאות, אסימונים, פרטי כרטיס או תוכן משפטי. לחיצה על החץ בשורה מציגה את הערכים לפני ואחרי.',
  filterOffice: 'משרד',
  filterAction: 'פעולה',
  filterFrom: 'מתאריך',
  filterTo: 'עד תאריך',
  actorPlaceholder: 'מבצע — כתובת דוא״ל מלאה ומדויקת',
  actorAria: 'סינון לפי מבצע (התאמה מדויקת)',
  actorChips: { all: 'כל המבצעים', token: 'טוקן הניהול', system: 'המערכת' },
  badDates: 'תאריך ההתחלה מאוחר מתאריך הסיום.',
  cols: { targetId: 'מזהה היעד', officeId: 'מזהה המשרד', ip: 'כתובת IP', before: 'הערכים לפני', after: 'הערכים אחרי' },
  groups: {
    'office.': 'כל פעולות המשרד',
    'billing.': 'כל פעולות החיוב',
    'plan.': 'כל פעולות המסלולים',
    'model_price.': 'כל פעולות מחירי המודלים',
    'alert.': 'כל פעולות ההתראות',
  },
};

export type AuditLogTexts = typeof he;

const ar: AuditLogTexts = {
  subtitle: 'كل إجراء إداري نُفِّذ في لوحة الإدارة: مَن، متى، ماذا، لماذا وما الذي تغيّر. للقراءة فقط.',
  appendOnly:
    'السجل للإضافة فقط — لا يمكن تعديل سطر أو حذفه. لا يحتوي على كلمات مرور أو رموز دخول أو بيانات بطاقات أو محتوى قانوني. النقر على السهم في السطر يعرض القيم قبل وبعد.',
  filterOffice: 'المكتب',
  filterAction: 'الإجراء',
  filterFrom: 'من تاريخ',
  filterTo: 'حتى تاريخ',
  actorPlaceholder: 'المنفِّذ — البريد الإلكتروني كاملًا وبدقة',
  actorAria: 'تصفية حسب المنفِّذ (تطابق تام)',
  actorChips: { all: 'جميع المنفِّذين', token: 'رمز الإدارة', system: 'النظام' },
  badDates: 'تاريخ البداية بعد تاريخ النهاية.',
  cols: { targetId: 'معرّف الهدف', officeId: 'معرّف المكتب', ip: 'عنوان IP', before: 'القيم قبل', after: 'القيم بعد' },
  groups: {
    'office.': 'جميع إجراءات المكاتب',
    'billing.': 'جميع إجراءات الفوترة',
    'plan.': 'جميع إجراءات الباقات',
    'model_price.': 'جميع إجراءات أسعار النماذج',
    'alert.': 'جميع إجراءات التنبيهات',
  },
};

const en: AuditLogTexts = {
  subtitle: 'Every administrative action taken in the console: who, when, what, why and what changed. Read-only.',
  appendOnly:
    'The log is append-only — a row cannot be changed or deleted. It never holds a password, token, card detail or legal content. The arrow on a row shows the values before and after.',
  filterOffice: 'Office',
  filterAction: 'Action',
  filterFrom: 'From',
  filterTo: 'To',
  actorPlaceholder: 'Actor — the full, exact e-mail address',
  actorAria: 'Filter by actor (exact match)',
  actorChips: { all: 'All actors', token: 'Admin token', system: 'System' },
  badDates: 'The start date is after the end date.',
  cols: { targetId: 'Target ID', officeId: 'Office ID', ip: 'IP address', before: 'Values before', after: 'Values after' },
  groups: {
    'office.': 'All office actions',
    'billing.': 'All billing actions',
    'plan.': 'All plan actions',
    'model_price.': 'All model price actions',
    'alert.': 'All alert actions',
  },
};

export const auditLogTexts: Dict<AuditLogTexts> = { he, ar, en };
