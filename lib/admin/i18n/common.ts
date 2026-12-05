// Texts shared by the whole Super Admin console: the frame (gate, header,
// sidebar), the shared components (table, filters, dialogs, charts) and the
// vocabulary every module uses (states, bases, reasons a figure is missing,
// API error messages).
//
// Pattern for every dictionary in this folder:
//   const he = { … };                       // the source table
//   export type XTexts = typeof he;
//   const ar: XTexts = { … };               // a missing key is a compile error
//   const en: XTexts = { … };
//   export const xTexts = { he, ar, en };
// A text with a value in it is a function. Read one in a component with
//   const t = useTexts(xTexts);             // components/admin/AdminContext
// (the common table is also on the context: `const { t } = useAdmin()`).
//
// Values placed inside a sentence are isolated by the caller: `isolate(name)`
// for an office or person, `isolateLtr(value)` for an e-mail, id, model or
// amount (lib/admin/format.ts).

import type { Lang } from '@/types';

export type Dict<T> = Record<Lang, T>;

/** "5 أيام" / "11 يومًا" / "يومان" — Arabic counts days in four forms. */
export const arDays = (n: number) => {
  if (n === 1) return 'يوم واحد';
  if (n === 2) return 'يومان';
  const m = n % 100;
  if (m >= 3 && m <= 10) return `${n} أيام`;
  if (m >= 11) return `${n} يومًا`;
  return `${n} يوم`;
};
export const heDays = (n: number) => (n === 1 ? 'יום אחד' : n === 2 ? 'יומיים' : `${n} ימים`);
export const enDays = (n: number) => (n === 1 ? '1 day' : `${n} days`);

// ---------------------------------------------------------------------------
// Hebrew — the source table
// ---------------------------------------------------------------------------

const he = {
  // Frame
  appTitle: 'מרכז ניהול המערכת',
  gateSubtitle: 'קונסולת מנהל המערכת',
  tokenPlaceholder: 'אסימון הניהול',
  tokenAria: 'טוקן ניהול',
  signIn: 'כניסה',
  badToken: 'טוקן ניהול שגוי. נסה שוב.',
  noAccessTitle: 'אין גישה',
  noAccessBody: 'הדאשבורד זמין רק למנהל המערכת.',
  checkingAccess: 'בודק הרשאה…',
  backToApp: 'חזרה לאפליקציה',
  signOut: 'התנתקות',
  languageLabel: 'שפת הממשק',
  navAria: 'מודולים',
  openMenu: 'פתיחת התפריט',
  closeMenu: 'סגירת התפריט',
  skipToContent: 'דילוג לתוכן',
  nav: {
    overview: 'סקירה כללית',
    offices: 'משרדי עורכי דין',
    users: 'משתמשים',
    subscriptions: 'מנויים',
    plans: 'מסלולים ותמחור',
    billing: 'חיובים ותשלומים',
    ai: 'מרכז בקרת בינה מלאכותית',
    'model-prices': 'מחירי מודלים של AI',
    profitability: 'רווחיות',
    alerts: 'התראות',
    audit: 'יומן ביקורת',
    settings: 'הגדרות מערכת',
  },
  counterPending: (n: number) => `${n} ממתינים לאישור`,
  counterAlerts: (n: number) => `${n} התראות פתוחות`,

  // Generic actions and states
  refresh: 'רענון',
  lastUpdated: (time: string) => `עודכן ${time}`,
  exportCsv: 'ייצוא CSV',
  exporting: 'מייצא…',
  loading: 'טוען…',
  retry: 'נסה שוב',
  save: 'שמירה',
  saving: 'שומר…',
  cancel: 'ביטול',
  close: 'סגירה',
  confirm: 'אישור',
  edit: 'עריכה',
  view: 'צפייה',
  change: 'שינוי',
  back: 'חזרה',
  yes: 'כן',
  no: 'לא',
  none: 'אין',
  unknown: 'לא ידוע',
  all: 'הכול',
  more: 'עוד',
  errorTitle: 'הנתונים לא נטענו',
  emptyTitle: 'אין נתונים להצגה',
  operatorOffice: 'משרד המערכת',
  perMonth: (price: string) => `${price} לחודש`,
  daysCount: heDays,
  /** "עוד 5 ימים" / "באיחור 3 ימים" */
  daysPhrase: (days: number) => {
    if (days > 1) return `עוד ${days} ימים`;
    if (days === 1) return 'מסתיים מחר';
    if (days === 0) return 'מסתיים היום';
    const late = Math.abs(days);
    return late === 1 ? 'באיחור יום' : `באיחור ${late} ימים`;
  },

  // Table
  table: {
    columns: 'עמודות',
    columnsAria: 'בחירת העמודות המוצגות',
    columnsReset: 'ברירת מחדל',
    actions: 'פעולות',
    rowActions: (name: string) => `פעולות עבור ${name}`,
    rowActionsPlain: 'פעולות לשורה',
    sortBy: (column: string) => `מיון לפי ${column}`,
    sortedAsc: 'ממוין בסדר עולה',
    sortedDesc: 'ממוין בסדר יורד',
    rowsPerPage: 'שורות בעמוד',
    range: (from: string, to: string, total: string) => `${from}–${to} מתוך ${total}`,
    total: (total: string) => `${total} שורות`,
    prevPage: 'העמוד הקודם',
    nextPage: 'העמוד הבא',
    expandRow: 'הצגת הפרטים',
    collapseRow: 'הסתרת הפרטים',
    noRows: 'לא נמצאו שורות.',
    noRowsFiltered: 'אין שורות שמתאימות לסינון.',
  },

  // Filters
  filters: {
    search: 'חיפוש',
    clearSearch: 'ניקוי החיפוש',
    reset: 'איפוס הסינון',
    quickAria: 'סינון מהיר',
    any: 'הכול',
  },

  // Reporting period
  period: {
    label: 'תקופת הדיווח',
    presets: {
      this_month: 'החודש הנוכחי',
      last_month: 'החודש הקודם',
      last_3_months: '3 החודשים האחרונים',
      last_12_months: '12 החודשים האחרונים',
      this_year: 'השנה הנוכחית',
      custom: 'טווח מותאם',
    },
    from: 'מתאריך',
    to: 'עד תאריך',
    apply: 'החלה',
    invalid: 'תאריך ההתחלה מאוחר מתאריך הסיום.',
    range: (from: string, to: string) => `${from} – ${to}`,
  },

  // Change against the previous period
  delta: {
    up: (pct: string) => `עלייה של ${pct}`,
    down: (pct: string) => `ירידה של ${pct}`,
    same: 'ללא שינוי',
    noPrevious: 'אין נתון קודם להשוואה',
    vsPrevious: 'לעומת התקופה הקודמת',
    previous: (value: string) => `בתקופה הקודמת: ${value}`,
  },

  // Dialogs
  dialog: {
    reasonLabel: 'סיבה',
    reasonRequired: 'חובה — הסיבה נשמרת ביומן הביקורת.',
    reasonOptional: 'לא חובה — אם תיכתב, תישמר ביומן הביקורת.',
    reasonPlaceholder: 'מה הסיבה לפעולה?',
    reasonMissing: 'יש לכתוב סיבה.',
    working: 'מבצע…',
    sensitive: 'פעולה רגישה',
    financial: 'שינוי כספי',
  },

  // Action menu
  menu: {
    open: 'פתיחת תפריט הפעולות',
    sensitiveGroup: 'פעולות רגישות',
  },

  // Charts
  chart: {
    noData: 'אין נתונים לתקופה זו.',
    noValue: 'אין נתון',
    dataTable: 'הנתונים בטבלה',
  },

  // How a figure was arrived at
  basis: {
    measured: 'נמדד',
    estimated: 'משוער',
    allocated: 'מוקצה',
    measuredHelp: 'נספר ישירות מהרישומים.',
    estimatedHelp: 'מחושב לפי שער או אחוז שהוזנו ידנית — אינו סכום מדויק.',
    allocatedHelp: 'עלות כללית שחולקה בין המשרדים לפי ההגדרות.',
  },

  // Why a figure is missing (shown beside the dash)
  missing: {
    fx: 'לא הוזן שער דולר–שקל',
    unpriced: 'לא הוזן מחיר למודל',
    partial: 'חלקי — לחלק מהשימוש אין מחיר',
    noRevenue: 'אין הכנסה',
    noBudget: 'לא הוגדר תקציב',
    noLimit: 'ללא הגבלה',
    notSeen: 'לא נרשמה פעילות',
    never: 'אף פעם',
    notSet: 'לא הוגדר',
    noSession: 'אין חיבור פעיל',
    notApplicable: 'לא רלוונטי',
  },

  // States
  account: {
    pending: 'ממתין לאישור',
    active: 'פעיל',
    suspended: 'מושעה',
    archived: 'בארכיון',
  },
  accountLabel: 'מצב החשבון',
  subscription: {
    trialing: 'תקופת ניסיון',
    active: 'מנוי פעיל',
    past_due: 'חוב פתוח',
    expired: 'מנוי פג',
    canceled: 'מנוי בוטל',
    manual: 'פטור מתשלום',
    none: 'ללא מנוי',
    operator: 'ללא חיוב',
  },
  subscriptionLabel: 'מצב המנוי',
  payment: {
    paidUntil: (date: string) => `שולם עד ${date}`,
    inGrace: (days: string) => `בתקופת חסד — ${days} באיחור`,
    expiredAfterPaying: (date: string) => `התשלום פג ב-${date}`,
    trialNotBilled: 'ניסיון — טרם חויב',
    trialEndedUnpaid: 'הניסיון הסתיים — לא שולם',
    exempt: 'פטור מתשלום',
    stopped: 'המנוי עצור',
    notStarted: 'טרם התחיל',
    operator: 'משרד המערכת — ללא חיוב',
  },
  paymentLabel: 'מצב התשלום',
  readOnly: 'קריאה בלבד',
  severity: { info: 'מידע', warning: 'אזהרה', critical: 'קריטי' },
  alertState: { open: 'פתוחה', acknowledged: 'בטיפול', resolved: 'נסגרה' },
  result: { ok: 'בוצע', error: 'נכשל' },
  role: { owner: 'בעלים', staff: 'צוות' },
  langName: { he: 'עברית', ar: 'ערבית', en: 'אנגלית' },
  policy: { block: 'חסימה בחריגה', allow: 'המשך בחריגה' },
  budgetSource: { office: 'הוגדר למשרד', plan: 'מהמסלול' },
  planStatus: { active: 'פעיל', inactive: 'לא פעיל', archived: 'בארכיון' },
  aiCategory: {
    drafting: 'ניסוח מסמכים',
    case_analysis: 'ניתוח תיק',
    decision_analysis: 'ניתוח החלטות',
    translation: 'תרגום',
    briefing: 'תדריך',
    document_summarization: 'סיכום מסמכים',
    document_classification: 'סיווג מסמכים',
    whatsapp_automation: 'אוטומציית WhatsApp',
    other: 'אחר',
  },

  // Quota
  quota: {
    usedOf: (used: string, budget: string) => `${used} מתוך ${budget}`,
    over: 'חריגה מהתקציב',
    near: 'קרוב לתקציב',
    ok: 'בתוך התקציב',
    aria: (pct: string) => `נוצלו ${pct} מהתקציב החודשי`,
  },

  // API errors
  errors: {
    network: 'שגיאת רשת. בדוק את החיבור ונסה שוב.',
    unauthorized: 'ההרשאה פגה. יש להיכנס מחדש.',
    reason_required: 'הפעולה דורשת סיבה.',
    mail_unavailable: 'שליחת הדוא״ל אינה זמינה כרגע — דבר לא שונה.',
    office_not_found: 'המשרד לא נמצא.',
    office_archived: 'המשרד בארכיון — יש להוציא אותו מהארכיון תחילה.',
    office_has_no_user: 'למשרד אין משתמש.',
    only_pending: 'אפשר לדחות רק משרד שממתין לאישור.',
    only_active: 'אפשר להשעות רק משרד פעיל.',
    only_suspended_or_pending: 'אפשר להעביר לארכיון רק משרד מושעה או ממתין.',
    plan_not_found: 'המסלול לא נמצא.',
    plan_archived: 'המסלול בארכיון ואי אפשר לשייך אותו.',
    bad_period: 'תקופה לא תקינה.',
    bad_filter: 'סינון לא תקין.',
    bad_field: (field: string) => `ערך לא תקין בשדה ${field}.`,
    bad_value: 'ערך לא תקין.',
    bad_months: 'מספר החודשים חייב להיות בין 1 ל-60.',
    bad_trial_days: 'מספר ימי הניסיון חייב להיות בין 1 ל-365.',
    bad_price: 'המחיר חייב להיות 0 או יותר.',
    nothing_to_do: 'אין מה לשנות.',
    not_found: 'הפריט לא נמצא.',
    server: 'שגיאת שרת. נסה שוב בעוד רגע.',
    generic: (code: string) => `הפעולה נכשלה (${code}).`,
  },
};

export type CommonTexts = typeof he;
export type AdminModuleId = keyof CommonTexts['nav'];

// ---------------------------------------------------------------------------
// Arabic
// ---------------------------------------------------------------------------

const ar: CommonTexts = {
  appTitle: 'مركز إدارة النظام',
  gateSubtitle: 'لوحة مدير النظام',
  tokenPlaceholder: 'رمز الإدارة',
  tokenAria: 'رمز الإدارة',
  signIn: 'دخول',
  badToken: 'رمز الإدارة غير صحيح. حاول مرة أخرى.',
  noAccessTitle: 'لا توجد صلاحية وصول',
  noAccessBody: 'لوحة التحكم متاحة لمدير النظام فقط.',
  checkingAccess: 'جارٍ التحقق من الصلاحية…',
  backToApp: 'العودة إلى التطبيق',
  signOut: 'تسجيل الخروج',
  languageLabel: 'لغة الواجهة',
  navAria: 'الأقسام',
  openMenu: 'فتح القائمة',
  closeMenu: 'إغلاق القائمة',
  skipToContent: 'الانتقال إلى المحتوى',
  nav: {
    overview: 'نظرة عامة',
    offices: 'مكاتب المحاماة',
    users: 'المستخدمون',
    subscriptions: 'الاشتراكات',
    plans: 'الباقات والتسعير',
    billing: 'الفوترة والمدفوعات',
    ai: 'مركز مراقبة الذكاء الاصطناعي',
    'model-prices': 'أسعار نماذج الذكاء الاصطناعي',
    profitability: 'الربحية',
    alerts: 'التنبيهات',
    audit: 'سجل التدقيق',
    settings: 'إعدادات النظام',
  },
  counterPending: (n) => `بانتظار الموافقة: ${n}`,
  counterAlerts: (n) => `التنبيهات المفتوحة: ${n}`,

  refresh: 'تحديث',
  lastUpdated: (time) => `آخر تحديث ${time}`,
  exportCsv: 'تصدير CSV',
  exporting: 'جارٍ التصدير…',
  loading: 'جارٍ التحميل…',
  retry: 'إعادة المحاولة',
  save: 'حفظ',
  saving: 'جارٍ الحفظ…',
  cancel: 'إلغاء',
  close: 'إغلاق',
  confirm: 'تأكيد',
  edit: 'تعديل',
  view: 'عرض',
  change: 'تغيير',
  back: 'رجوع',
  yes: 'نعم',
  no: 'لا',
  none: 'لا يوجد',
  unknown: 'غير معروف',
  all: 'الكل',
  more: 'المزيد',
  errorTitle: 'تعذّر تحميل البيانات',
  emptyTitle: 'لا توجد بيانات للعرض',
  operatorOffice: 'مكتب النظام',
  perMonth: (price) => `${price} شهريًا`,
  daysCount: arDays,
  daysPhrase: (days) => {
    if (days > 1) return `بقي ${arDays(days)}`;
    if (days === 1) return 'ينتهي غدًا';
    if (days === 0) return 'ينتهي اليوم';
    return `متأخر ${arDays(Math.abs(days))}`;
  },

  table: {
    columns: 'الأعمدة',
    columnsAria: 'اختيار الأعمدة المعروضة',
    columnsReset: 'الوضع الافتراضي',
    actions: 'الإجراءات',
    rowActions: (name) => `إجراءات ${name}`,
    rowActionsPlain: 'إجراءات الصف',
    sortBy: (column) => `ترتيب حسب ${column}`,
    sortedAsc: 'مرتّب تصاعديًا',
    sortedDesc: 'مرتّب تنازليًا',
    rowsPerPage: 'عدد الصفوف في الصفحة',
    range: (from, to, total) => `${from}–${to} من ${total}`,
    total: (total) => `عدد الصفوف: ${total}`,
    prevPage: 'الصفحة السابقة',
    nextPage: 'الصفحة التالية',
    expandRow: 'عرض التفاصيل',
    collapseRow: 'إخفاء التفاصيل',
    noRows: 'لا توجد صفوف.',
    noRowsFiltered: 'لا توجد صفوف مطابقة للتصفية.',
  },

  filters: {
    search: 'بحث',
    clearSearch: 'مسح البحث',
    reset: 'إعادة ضبط التصفية',
    quickAria: 'تصفية سريعة',
    any: 'الكل',
  },

  period: {
    label: 'فترة التقرير',
    presets: {
      this_month: 'الشهر الحالي',
      last_month: 'الشهر الماضي',
      last_3_months: 'آخر 3 أشهر',
      last_12_months: 'آخر 12 شهرًا',
      this_year: 'السنة الحالية',
      custom: 'فترة مخصّصة',
    },
    from: 'من تاريخ',
    to: 'إلى تاريخ',
    apply: 'تطبيق',
    invalid: 'تاريخ البداية بعد تاريخ النهاية.',
    range: (from, to) => `${from} – ${to}`,
  },

  delta: {
    up: (pct) => `ارتفاع بنسبة ${pct}`,
    down: (pct) => `انخفاض بنسبة ${pct}`,
    same: 'بلا تغيير',
    noPrevious: 'لا توجد قيمة سابقة للمقارنة',
    vsPrevious: 'مقارنةً بالفترة السابقة',
    previous: (value) => `في الفترة السابقة: ${value}`,
  },

  dialog: {
    reasonLabel: 'السبب',
    reasonRequired: 'إلزامي — يُحفظ السبب في سجل التدقيق.',
    reasonOptional: 'اختياري — إذا كُتب، يُحفظ في سجل التدقيق.',
    reasonPlaceholder: 'ما سبب هذا الإجراء؟',
    reasonMissing: 'يجب كتابة السبب.',
    working: 'جارٍ التنفيذ…',
    sensitive: 'إجراء حسّاس',
    financial: 'تغيير مالي',
  },

  menu: {
    open: 'فتح قائمة الإجراءات',
    sensitiveGroup: 'إجراءات حسّاسة',
  },

  chart: {
    noData: 'لا توجد بيانات لهذه الفترة.',
    noValue: 'لا توجد قيمة',
    dataTable: 'البيانات في جدول',
  },

  basis: {
    measured: 'مَقيس',
    estimated: 'تقديري',
    allocated: 'مُخصَّص',
    measuredHelp: 'محسوب مباشرةً من السجلات.',
    estimatedHelp: 'محسوب وفق سعر صرف أو نسبة أُدخلت يدويًا — ليس مبلغًا دقيقًا.',
    allocatedHelp: 'تكلفة عامة وُزّعت على المكاتب وفق الإعدادات.',
  },

  missing: {
    fx: 'لم يُدخَل سعر صرف الدولار–الشيكل',
    unpriced: 'لم يُدخَل سعر للنموذج',
    partial: 'جزئي — جزء من الاستخدام بلا سعر',
    noRevenue: 'لا توجد إيرادات',
    noBudget: 'لم تُحدَّد ميزانية',
    noLimit: 'بلا حدّ',
    notSeen: 'لم يُسجَّل نشاط',
    never: 'أبدًا',
    notSet: 'غير محدَّد',
    noSession: 'لا توجد جلسة نشطة',
    notApplicable: 'لا ينطبق',
  },

  account: {
    pending: 'بانتظار الموافقة',
    active: 'نشط',
    suspended: 'معلّق',
    archived: 'في الأرشيف',
  },
  accountLabel: 'حالة الحساب',
  subscription: {
    trialing: 'فترة تجريبية',
    active: 'اشتراك نشط',
    past_due: 'دفعة مستحقة',
    expired: 'انتهى الاشتراك',
    canceled: 'أُلغي الاشتراك',
    manual: 'معفى من الدفع',
    none: 'بلا اشتراك',
    operator: 'بلا فوترة',
  },
  subscriptionLabel: 'حالة الاشتراك',
  payment: {
    paidUntil: (date) => `مدفوع حتى ${date}`,
    inGrace: (days) => `في فترة السماح — متأخر ${days}`,
    expiredAfterPaying: (date) => `انتهت فترة الدفع في ${date}`,
    trialNotBilled: 'تجريبي — لم يُفوتَر بعد',
    trialEndedUnpaid: 'انتهت الفترة التجريبية — لم يُدفع',
    exempt: 'إعفاء من الدفع',
    stopped: 'الاشتراك متوقف',
    notStarted: 'لم يبدأ بعد',
    operator: 'مكتب النظام — بلا فوترة',
  },
  paymentLabel: 'حالة الدفع',
  readOnly: 'للقراءة فقط',
  severity: { info: 'معلومة', warning: 'تحذير', critical: 'حرج' },
  alertState: { open: 'مفتوح', acknowledged: 'قيد المعالجة', resolved: 'مُغلق' },
  result: { ok: 'تم', error: 'فشل' },
  role: { owner: 'المالك', staff: 'طاقم' },
  langName: { he: 'العبرية', ar: 'العربية', en: 'الإنجليزية' },
  policy: { block: 'حظر عند التجاوز', allow: 'الاستمرار عند التجاوز' },
  budgetSource: { office: 'محدَّدة للمكتب', plan: 'من الباقة' },
  planStatus: { active: 'نشطة', inactive: 'غير نشطة', archived: 'في الأرشيف' },
  aiCategory: {
    drafting: 'صياغة المستندات',
    case_analysis: 'تحليل القضية',
    decision_analysis: 'تحليل القرارات',
    translation: 'الترجمة',
    briefing: 'الإحاطة',
    document_summarization: 'تلخيص المستندات',
    document_classification: 'تصنيف المستندات',
    whatsapp_automation: 'أتمتة WhatsApp',
    other: 'أخرى',
  },

  quota: {
    usedOf: (used, budget) => `${used} من ${budget}`,
    over: 'تجاوز الميزانية',
    near: 'قريب من الميزانية',
    ok: 'ضمن الميزانية',
    aria: (pct) => `استُخدم ${pct} من الميزانية الشهرية`,
  },

  errors: {
    network: 'خطأ في الشبكة. تحقّق من الاتصال وحاول مرة أخرى.',
    unauthorized: 'انتهت الصلاحية. يجب الدخول من جديد.',
    reason_required: 'هذا الإجراء يتطلب سببًا.',
    mail_unavailable: 'إرسال البريد الإلكتروني غير متاح حاليًا — لم يتغيّر شيء.',
    office_not_found: 'المكتب غير موجود.',
    office_archived: 'المكتب في الأرشيف — يجب إخراجه من الأرشيف أولًا.',
    office_has_no_user: 'لا يوجد مستخدم لهذا المكتب.',
    only_pending: 'لا يمكن رفض إلا مكتب بانتظار الموافقة.',
    only_active: 'لا يمكن تعليق إلا مكتب نشط.',
    only_suspended_or_pending: 'لا يمكن أرشفة إلا مكتب معلّق أو بانتظار الموافقة.',
    plan_not_found: 'الباقة غير موجودة.',
    plan_archived: 'الباقة في الأرشيف ولا يمكن إسنادها.',
    bad_period: 'الفترة غير صالحة.',
    bad_filter: 'التصفية غير صالحة.',
    bad_field: (field) => `قيمة غير صالحة في الحقل ${field}.`,
    bad_value: 'قيمة غير صالحة.',
    bad_months: 'عدد الأشهر يجب أن يكون بين 1 و60.',
    bad_trial_days: 'عدد أيام الفترة التجريبية يجب أن يكون بين 1 و365.',
    bad_price: 'السعر يجب أن يكون 0 أو أكثر.',
    nothing_to_do: 'لا يوجد ما يُغيَّر.',
    not_found: 'العنصر غير موجود.',
    server: 'خطأ في الخادم. حاول مرة أخرى بعد قليل.',
    generic: (code) => `تعذّر تنفيذ الإجراء (${code}).`,
  },
};

// ---------------------------------------------------------------------------
// English
// ---------------------------------------------------------------------------

const en: CommonTexts = {
  appTitle: 'Super Admin Control Center',
  gateSubtitle: 'System administrator console',
  tokenPlaceholder: 'Admin token',
  tokenAria: 'Admin token',
  signIn: 'Sign in',
  badToken: 'Wrong admin token. Try again.',
  noAccessTitle: 'No access',
  noAccessBody: 'This dashboard is available to the system administrator only.',
  checkingAccess: 'Checking access…',
  backToApp: 'Back to the app',
  signOut: 'Sign out',
  languageLabel: 'Interface language',
  navAria: 'Modules',
  openMenu: 'Open the menu',
  closeMenu: 'Close the menu',
  skipToContent: 'Skip to content',
  nav: {
    overview: 'Overview',
    offices: 'Law Firms',
    users: 'Users',
    subscriptions: 'Subscriptions',
    plans: 'Plans and Pricing',
    billing: 'Billing and Payments',
    ai: 'AI Control Center',
    'model-prices': 'AI Model Pricing',
    profitability: 'Profitability',
    alerts: 'Alerts',
    audit: 'Audit Log',
    settings: 'System Settings',
  },
  counterPending: (n) => `${n} pending approval`,
  counterAlerts: (n) => `${n} open ${n === 1 ? 'alert' : 'alerts'}`,

  refresh: 'Refresh',
  lastUpdated: (time) => `Updated ${time}`,
  exportCsv: 'Export CSV',
  exporting: 'Exporting…',
  loading: 'Loading…',
  retry: 'Try again',
  save: 'Save',
  saving: 'Saving…',
  cancel: 'Cancel',
  close: 'Close',
  confirm: 'Confirm',
  edit: 'Edit',
  view: 'View',
  change: 'Change',
  back: 'Back',
  yes: 'Yes',
  no: 'No',
  none: 'None',
  unknown: 'Unknown',
  all: 'All',
  more: 'More',
  errorTitle: 'The data did not load',
  emptyTitle: 'Nothing to show',
  operatorOffice: 'System office',
  perMonth: (price) => `${price} per month`,
  daysCount: enDays,
  daysPhrase: (days) => {
    if (days > 1) return `${days} days left`;
    if (days === 1) return 'ends tomorrow';
    if (days === 0) return 'ends today';
    return `${enDays(Math.abs(days))} overdue`;
  },

  table: {
    columns: 'Columns',
    columnsAria: 'Choose the columns shown',
    columnsReset: 'Default',
    actions: 'Actions',
    rowActions: (name) => `Actions for ${name}`,
    rowActionsPlain: 'Row actions',
    sortBy: (column) => `Sort by ${column}`,
    sortedAsc: 'Sorted ascending',
    sortedDesc: 'Sorted descending',
    rowsPerPage: 'Rows per page',
    range: (from, to, total) => `${from}–${to} of ${total}`,
    total: (total) => `${total} rows`,
    prevPage: 'Previous page',
    nextPage: 'Next page',
    expandRow: 'Show details',
    collapseRow: 'Hide details',
    noRows: 'No rows.',
    noRowsFiltered: 'No rows match the filters.',
  },

  filters: {
    search: 'Search',
    clearSearch: 'Clear the search',
    reset: 'Reset filters',
    quickAria: 'Quick filters',
    any: 'All',
  },

  period: {
    label: 'Reporting period',
    presets: {
      this_month: 'This month',
      last_month: 'Last month',
      last_3_months: 'Last 3 months',
      last_12_months: 'Last 12 months',
      this_year: 'This year',
      custom: 'Custom range',
    },
    from: 'From',
    to: 'To',
    apply: 'Apply',
    invalid: 'The start date is after the end date.',
    range: (from, to) => `${from} – ${to}`,
  },

  delta: {
    up: (pct) => `Up ${pct}`,
    down: (pct) => `Down ${pct}`,
    same: 'No change',
    noPrevious: 'No previous figure to compare with',
    vsPrevious: 'vs. the previous period',
    previous: (value) => `Previous period: ${value}`,
  },

  dialog: {
    reasonLabel: 'Reason',
    reasonRequired: 'Required — the reason is kept in the audit log.',
    reasonOptional: 'Optional — if written, it is kept in the audit log.',
    reasonPlaceholder: 'Why is this being done?',
    reasonMissing: 'A reason is required.',
    working: 'Working…',
    sensitive: 'Sensitive action',
    financial: 'Financial change',
  },

  menu: {
    open: 'Open the actions menu',
    sensitiveGroup: 'Sensitive actions',
  },

  chart: {
    noData: 'No data for this period.',
    noValue: 'No figure',
    dataTable: 'The data as a table',
  },

  basis: {
    measured: 'Measured',
    estimated: 'Estimated',
    allocated: 'Allocated',
    measuredHelp: 'Counted directly from the records.',
    estimatedHelp: 'Computed from a rate or percentage entered by hand — not an exact amount.',
    allocatedHelp: 'A general cost spread across the offices according to the settings.',
  },

  missing: {
    fx: 'No USD–ILS exchange rate entered',
    unpriced: 'No price entered for the model',
    partial: 'Partial — some of the usage has no price',
    noRevenue: 'No revenue',
    noBudget: 'No budget set',
    noLimit: 'No limit',
    notSeen: 'No activity recorded',
    never: 'Never',
    notSet: 'Not set',
    noSession: 'No active session',
    notApplicable: 'n/a',
  },

  account: {
    pending: 'Pending Approval',
    active: 'Active',
    suspended: 'Suspended',
    archived: 'Archived',
  },
  accountLabel: 'Account status',
  subscription: {
    trialing: 'Trial Period',
    active: 'Active Subscription',
    past_due: 'Outstanding Payment',
    expired: 'Subscription expired',
    canceled: 'Subscription canceled',
    manual: 'Exempt from Payment',
    none: 'No subscription',
    operator: 'Not billed',
  },
  subscriptionLabel: 'Subscription status',
  payment: {
    paidUntil: (date) => `Paid until ${date}`,
    inGrace: (days) => `In grace — ${days} overdue`,
    expiredAfterPaying: (date) => `Paid period ended ${date}`,
    trialNotBilled: 'Trial — not billed yet',
    trialEndedUnpaid: 'Trial ended — never paid',
    exempt: 'Exempt from Payment',
    stopped: 'Subscription stopped',
    notStarted: 'Not started',
    operator: 'System office — not billed',
  },
  paymentLabel: 'Payment state',
  readOnly: 'Read-only',
  severity: { info: 'Info', warning: 'Warning', critical: 'Critical' },
  alertState: { open: 'Open', acknowledged: 'Acknowledged', resolved: 'Resolved' },
  result: { ok: 'Done', error: 'Failed' },
  role: { owner: 'Owner', staff: 'Staff' },
  langName: { he: 'Hebrew', ar: 'Arabic', en: 'English' },
  policy: { block: 'Block when exceeded', allow: 'Allow when exceeded' },
  budgetSource: { office: 'Set for the office', plan: 'From the plan' },
  planStatus: { active: 'Active', inactive: 'Inactive', archived: 'Archived' },
  aiCategory: {
    drafting: 'Document drafting',
    case_analysis: 'Case analysis',
    decision_analysis: 'Decision analysis',
    translation: 'Translation',
    briefing: 'Briefing',
    document_summarization: 'Document summarization',
    document_classification: 'Document classification',
    whatsapp_automation: 'WhatsApp automation',
    other: 'Other',
  },

  quota: {
    usedOf: (used, budget) => `${used} of ${budget}`,
    over: 'Over budget',
    near: 'Near the budget',
    ok: 'Within budget',
    aria: (pct) => `${pct} of the monthly budget used`,
  },

  errors: {
    network: 'Network error. Check the connection and try again.',
    unauthorized: 'The session has expired. Sign in again.',
    reason_required: 'This action needs a reason.',
    mail_unavailable: 'E-mail cannot be sent right now — nothing was changed.',
    office_not_found: 'The office was not found.',
    office_archived: 'The office is archived — unarchive it first.',
    office_has_no_user: 'The office has no user.',
    only_pending: 'Only an office pending approval can be rejected.',
    only_active: 'Only an active office can be suspended.',
    only_suspended_or_pending: 'Only a suspended or pending office can be archived.',
    plan_not_found: 'The plan was not found.',
    plan_archived: 'The plan is archived and cannot be assigned.',
    bad_period: 'The period is not valid.',
    bad_filter: 'The filter is not valid.',
    bad_field: (field) => `The value of ${field} is not valid.`,
    bad_value: 'The value is not valid.',
    bad_months: 'The number of months must be between 1 and 60.',
    bad_trial_days: 'The number of trial days must be between 1 and 365.',
    bad_price: 'The price must be 0 or more.',
    nothing_to_do: 'There is nothing to change.',
    not_found: 'The item was not found.',
    server: 'Server error. Try again in a moment.',
    generic: (code) => `The action failed (${code}).`,
  },
};

export const commonTexts: Dict<CommonTexts> = { he, ar, en };

/** The API's error strings -> the key of `errors` that words them. The old
 *  endpoints answer with sentences that contain spaces; the new ones with
 *  snake_case codes. */
const ERROR_KEYS: Record<string, keyof CommonTexts['errors']> = {
  network: 'network',
  unauthorized: 'unauthorized',
  reason_required: 'reason_required',
  mail_unavailable: 'mail_unavailable',
  office_not_found: 'office_not_found',
  'office not found': 'office_not_found',
  office_archived: 'office_archived',
  'office has no user': 'office_has_no_user',
  'only pending offices can be rejected': 'only_pending',
  'only active offices can be deactivated': 'only_active',
  only_suspended_or_pending: 'only_suspended_or_pending',
  plan_not_found: 'plan_not_found',
  plan_archived: 'plan_archived',
  bad_period: 'bad_period',
  bad_filter: 'bad_filter',
  bad_sort: 'bad_filter',
  bad_group: 'bad_filter',
  bad_value: 'bad_value',
  bad_status: 'bad_value',
  bad_rate: 'bad_value',
  bad_day: 'bad_value',
  bad_effective_from: 'bad_value',
  'months must be 1..60': 'bad_months',
  'trialDays must be 1..365': 'bad_trial_days',
  'priceAmount must be >= 0': 'bad_price',
  bad_price: 'bad_price',
  'nothing to do': 'nothing_to_do',
  not_found: 'not_found',
  worker_exception: 'server',
};

/** A sentence for an API error code. A module with codes of its own
 *  (`backdate_not_allowed`…) checks `err.code` first and falls back to this. */
export function errorTextFor(t: CommonTexts, code: string, data: Record<string, unknown> = {}): string {
  if (code === 'bad_field') return t.errors.bad_field(`⁦${String(data.field ?? '')}⁩`);
  const key = ERROR_KEYS[code];
  if (key && key !== 'bad_field' && key !== 'generic') return t.errors[key];
  return t.errors.generic(`⁦${code}⁩`);
}
