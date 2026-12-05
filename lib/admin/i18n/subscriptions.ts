// Texts of the Subscriptions module. Pattern: see ./common.ts.
// The actions and their dialogs are the office actions (./offices.ts) — nothing is repeated here.

import { arDays, enDays, heDays, type Dict } from './common';

const he = {
  subtitle: 'המשרדים הפתוחים כמנויים: מסלול, מצב, תאריכים ומחיר — כפי שהם כעת.',
  searchPlaceholder: 'חיפוש לפי שם משרד, בעלים או דוא״ל…',
  chips: {
    all: 'כל המנויים',
    trialing: 'בתקופת ניסיון',
    active: 'מנוי פעיל',
    past_due: 'בתקופת חסד',
    expired: 'פג תוקף',
    canceled: 'בוטל',
    manual: 'פטורים מתשלום',
    soon: 'מסתיימים בקרוב',
  },
  soonHelp: (days: number) =>
    `"מסתיימים בקרוב": תקופת ניסיון או תקופה ששולמה שמסתיימת בתוך ${heDays(days)}.`,
  filterPlan: 'מסלול',
  cols: {
    office: 'משרד',
    officeId: 'מזהה המשרד',
    plan: 'מסלול',
    state: 'מצב המנוי',
    payment: 'מצב התשלום',
    start: 'תחילה',
    startCsv: 'תחילה (מועד אישור המשרד)',
    trialEnd: 'סוף הניסיון',
    paidUntil: 'שולם עד',
    accessUntil: 'גישה עד',
    daysLeft: 'ימים שנותרו',
    daysLeftCsv: 'ימים שנותרו (שלילי = באיחור)',
    price: 'מחיר חודשי',
    priceCsv: 'מחיר חודשי (₪, לפני מע״מ)',
    exempt: 'פטור מתשלום',
    access: 'גישה',
  },
  exemptYes: 'פטור',
  noEnd: 'ללא מועד סיום',
  notPaidYet: 'לא נרשם תשלום',
  noTrial: 'לא נרשמה תקופת ניסיון',
  accessFull: 'גישה מלאה',
  lapseNote:
    'מנוי שפג או נעצר מעביר את המשרד לקריאה בלבד — הנתונים והקבצים שלו נשמרים במלואם. המחירים לפני מע״מ. התשלומים נרשמים ידנית; אין חיוב אוטומטי.',
  scopeNote: '"תחילה" היא מועד אישור המשרד. מוצגים משרדים פתוחים בלבד. משרד שממתין לאישור, מושעה או בארכיון אינו מנוי, ומשרד המערכת אינו מחויב.',
  noSubscriptions: 'עדיין אין משרדים פתוחים.',
};

export type SubscriptionsTexts = typeof he;

const ar: SubscriptionsTexts = {
  subtitle: 'المكاتب المفتوحة كاشتراكات: الباقة والحالة والتواريخ والسعر — كما هي الآن.',
  searchPlaceholder: 'بحث باسم المكتب أو المالك أو البريد الإلكتروني…',
  chips: {
    all: 'جميع الاشتراكات',
    trialing: 'في الفترة التجريبية',
    active: 'اشتراك نشط',
    past_due: 'في فترة السماح',
    expired: 'منتهية',
    canceled: 'ملغاة',
    manual: 'معفاة من الدفع',
    soon: 'تنتهي قريبًا',
  },
  soonHelp: (days: number) =>
    `«تنتهي قريبًا»: فترة تجريبية أو فترة مدفوعة تنتهي خلال ${arDays(days)}.`,
  filterPlan: 'الباقة',
  cols: {
    office: 'المكتب',
    officeId: 'معرّف المكتب',
    plan: 'الباقة',
    state: 'حالة الاشتراك',
    payment: 'حالة الدفع',
    start: 'البداية',
    startCsv: 'البداية (تاريخ الموافقة على المكتب)',
    trialEnd: 'نهاية التجربة',
    paidUntil: 'مدفوع حتى',
    accessUntil: 'الوصول حتى',
    daysLeft: 'الأيام المتبقية',
    daysLeftCsv: 'الأيام المتبقية (السالب = متأخر)',
    price: 'السعر الشهري',
    priceCsv: 'السعر الشهري (₪، قبل ضريبة القيمة المضافة)',
    exempt: 'إعفاء من الدفع',
    access: 'الوصول',
  },
  exemptYes: 'معفى',
  noEnd: 'بلا تاريخ انتهاء',
  notPaidYet: 'لم تُسجَّل دفعة',
  noTrial: 'لم تُسجَّل فترة تجريبية',
  accessFull: 'وصول كامل',
  lapseNote:
    'الاشتراك المنتهي أو الموقوف ينقل المكتب إلى وضع القراءة فقط — وتبقى بياناته وملفاته محفوظة كاملة. الأسعار قبل ضريبة القيمة المضافة. تُسجَّل الدفعات يدويًّا؛ لا يوجد تحصيل تلقائي.',
  scopeNote: '«البداية» هي تاريخ الموافقة على المكتب. تُعرض المكاتب المفتوحة فقط. المكتب الذي ينتظر الموافقة أو المعلّق أو المؤرشف ليس اشتراكًا، ومكتب النظام لا تُحتسب عليه رسوم.',
  noSubscriptions: 'لا توجد مكاتب مفتوحة بعد.',
};

const en: SubscriptionsTexts = {
  subtitle: 'The open offices seen as subscriptions: plan, state, dates and price — as they stand now.',
  searchPlaceholder: 'Search by office name, owner or e-mail…',
  chips: {
    all: 'All subscriptions',
    trialing: 'In trial',
    active: 'Active subscription',
    past_due: 'In grace',
    expired: 'Expired',
    canceled: 'Cancelled',
    manual: 'Exempt from payment',
    soon: 'Expiring soon',
  },
  soonHelp: (days: number) => `"Expiring soon": a trial or a paid period that ends within ${enDays(days)}.`,
  filterPlan: 'Plan',
  cols: {
    office: 'Office',
    officeId: 'Office ID',
    plan: 'Plan',
    state: 'Status',
    payment: 'Payment status',
    start: 'Start',
    startCsv: 'Start (when the office was approved)',
    trialEnd: 'Trial end',
    paidUntil: 'Paid until',
    accessUntil: 'Access until',
    daysLeft: 'Days left',
    daysLeftCsv: 'Days left (negative = overdue)',
    price: 'Price',
    priceCsv: 'Monthly price (₪, before VAT)',
    exempt: 'Exempt',
    access: 'Access',
  },
  exemptYes: 'Exempt',
  noEnd: 'No end date',
  notPaidYet: 'No payment recorded',
  noTrial: 'No trial recorded',
  accessFull: 'Full access',
  lapseNote:
    'A subscription that has expired or been stopped makes the office read-only — its data and files are kept in full. Prices are before VAT. Payments are recorded by hand; nothing is charged automatically.',
  scopeNote: '"Start" is when the office was approved. Only open offices are listed. An office that is pending approval, suspended or archived is not a subscription, and the system office is never billed.',
  noSubscriptions: 'There are no open offices yet.',
};

export const subscriptionsTexts: Dict<SubscriptionsTexts> = { he, ar, en };
