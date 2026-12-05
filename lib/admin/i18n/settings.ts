// Texts of the System Settings module. Pattern: see ./common.ts.
// Each setting has: label, help (what it affects), and the labels of its editor.
// Technical values arrive already isolated (isolateLtr) from the caller.

import type { Dict } from './common';

const he = {
  subtitle: 'ההגדרות שחלות על כל המערכת. כל שינוי נרשם ביומן הביקורת.',
  groups: {
    ai: { title: 'בינה מלאכותית', sub: 'זמינות ה-AI למשרדים, תקציב הפלטפורמה וספי ההתראה.' },
    profit: { title: 'חישוב הרווחיות', sub: 'משפיע על דוח הרווחיות ועל התרומה המשוערת בסקירה הכללית — לא על מה שמשרד משלם.' },
    vat: { title: 'מע״מ', sub: 'איך מחושבת ההכנסה בדוחות. המחירים במערכת נקובים לפני מע״מ.' },
  },
  current: 'הערך הנוכחי',
  defaultValue: (value: string) => `ברירת המחדל: ${value}`,
  isDefault: 'ערך ברירת המחדל — ההגדרה לא שונתה מעולם.',
  savedBy: (when: string, who: string) => `עודכן ${when} על ידי ${who}`,
  change: 'שינוי',
  editTitle: (label: string) => `שינוי ההגדרה: ${label}`,
  saved: (label: string) => `ההגדרה "${label}" נשמרה.`,
  unchanged: 'הערך זהה לערך הנוכחי.',
  useDefault: 'החזרה לברירת המחדל',
  notSet: 'לא הוגדר',
  on: 'כן',
  off: 'לא',

  emergency: {
    label: 'מתג חירום ל-AI',
    help:
      'כשהמתג מופעל, כל קריאות ה-AI של כל המשרדים נדחות (לא של משרד המערכת). עבודות רקע מדלגות על שלב ה-AI: מסמך נשמר ללא סיכום, והבוט שולח את התשובה הקבועה שלו. השינוי נכנס לתוקף בתוך כדקה.',
    stateOn: 'ה-AI כבוי לכל המשרדים',
    stateOff: 'ה-AI זמין',
    turnOn: 'כיבוי ה-AI לכל המשרדים',
    turnOff: 'החזרת ה-AI לפעולה',
    onTitle: 'כיבוי ה-AI לכל המשרדים',
    onBody: 'לכבות את ה-AI לכל המשרדים? כל קריאת AI של משרד תידחה עד שהמתג יכובה. משרד המערכת אינו מושפע.',
    offTitle: 'החזרת ה-AI לפעולה',
    offBody: 'להחזיר את ה-AI לפעולה לכל המשרדים? התקציבים החודשיים ימשיכו לחול כרגיל.',
    doneOn: 'ה-AI כובה לכל המשרדים.',
    doneOff: 'ה-AI הוחזר לפעולה.',
    banner: 'מתג החירום מופעל: קריאות ה-AI של כל המשרדים נדחות כעת.',
  },
  platformBudget: {
    label: 'תקציב AI חודשי לפלטפורמה',
    help: 'סכום להשוואה בלבד: מוצג בסקירה הכללית מול עלות ה-AI של החודש. אינו מגביל ואינו חוסם שימוש.',
    field: 'תקציב חודשי (דולר)',
    fieldHint: 'ריק — ללא תקציב.',
  },
  quotaThresholds: {
    label: 'ספי התראה על ניצול תקציב AI',
    help:
      'אחוזי הניצול של התקציב החודשי של משרד שבהם נפתחת התראה. סף מתחת ל-100 פותח התראת "קרוב לתקציב"; הגעה לתקציב עצמו פותחת תמיד התראת חריגה. משפיע על ההתראות בלבד — החסימה נקבעת במסלול.',
    field: 'ספים באחוזים',
    fieldHint: 'בין 1 ל-6 מספרים, כל אחד בין 1 ל-100, מופרדים בפסיקים. למשל: 75, 90, 100',
    bad: 'נדרשים בין 1 ל-6 מספרים, כל אחד בין 1 ל-100.',
  },
  marginThresholds: {
    label: 'רצועות שיעור התרומה',
    help:
      'קובע את הצבע של כל משרד בדוח הרווחיות: שיעור תרומה מהסף הירוק ומעלה — ירוק; מהסף הצהוב ומעלה — צהוב; מ-0 ומעלה — כתום; מתחת ל-0 — אדום.',
    green: 'סף ירוק (%)',
    amber: 'סף צהוב (%)',
    value: (green: string, amber: string) => `ירוק מ-${green} · צהוב מ-${amber}`,
    bad: 'נדרש: 0 ≤ הסף הצהוב < הסף הירוק ≤ 100.',
  },
  otherCost: {
    label: 'עלות ישירה מוקצית למשרד',
    help:
      'סכום חודשי שמיוחס לכל משרד פתוח כעלות ישירה נוספת (אחסון, תשתית וכדומה). זו הקצאה ולא מדידה: היא מופחתת מהתרומה בדוח הרווחיות ובסקירה הכללית.',
    field: 'סכום למשרד לחודש (₪)',
    perMonth: (amount: string) => `${amount} למשרד לחודש`,
  },
  feePercent: {
    label: 'עמלת תשלום משוערת',
    help:
      'אחוז מההכנסה שמופחת כעמלות תשלום בחישוב התרומה. זו הערכה: למערכת לא מחובר ספק תשלומים, והתשלומים נרשמים ידנית.',
    field: 'אחוז מההכנסה (0–100)',
    bad: 'נדרש מספר בין 0 ל-100.',
  },
  includeVat: {
    label: 'הסכומים שנרשמים כוללים מע״מ',
    help:
      'מחירי המנוי נקובים לפני מע״מ. יש להפעיל רק אם הסכומים שנרשמים בספר התשלומים כוללים מע״מ — אז ההכנסה בדוחות (נגבה ללא מע״מ, רווחיות, תרומה) מחולקת ב-1 + שיעור המע״מ.',
    yes: 'כוללים מע״מ — ההכנסה בדוחות מחושבת ללא המע״מ',
    no: 'אינם כוללים מע״מ — ההכנסה בדוחות כפי שנרשמה',
  },
  vatRate: {
    label: 'שיעור המע״מ',
    help: 'משמש רק כשההגדרה "הסכומים שנרשמים כוללים מע״מ" מופעלת.',
    field: 'שיעור המע״מ (%)',
    bad: 'נדרש מספר מ-0 ועד פחות מ-100.',
    unused: 'אינו בשימוש כרגע',
  },
  reasonNote: 'השינוי משפיע על נתונים כספיים בדוחות — מומלץ לכתוב סיבה.',
};

export type SettingsTexts = typeof he;

const ar: SettingsTexts = {
  subtitle: 'الإعدادات التي تسري على النظام كله. كل تغيير يُسجَّل في سجل التدقيق.',
  groups: {
    ai: { title: 'الذكاء الاصطناعي', sub: 'توفّر الذكاء الاصطناعي للمكاتب، وميزانية المنصّة وعتبات التنبيه.' },
    profit: { title: 'حساب الربحية', sub: 'يؤثّر في تقرير الربحية وفي المساهمة التقديرية في النظرة العامة — لا في ما يدفعه المكتب.' },
    vat: { title: 'ضريبة القيمة المضافة', sub: 'كيف تُحتسب الإيرادات في التقارير. الأسعار في النظام قبل ضريبة القيمة المضافة.' },
  },
  current: 'القيمة الحالية',
  defaultValue: (value: string) => `القيمة الافتراضية: ${value}`,
  isDefault: 'القيمة الافتراضية — لم يُغيَّر هذا الإعداد قط.',
  savedBy: (when: string, who: string) => `حُدِّث في ${when} بواسطة ${who}`,
  change: 'تغيير',
  editTitle: (label: string) => `تغيير الإعداد: ${label}`,
  saved: (label: string) => `حُفظ الإعداد «${label}».`,
  unchanged: 'القيمة مطابقة للقيمة الحالية.',
  useDefault: 'العودة إلى القيمة الافتراضية',
  notSet: 'غير محدَّد',
  on: 'نعم',
  off: 'لا',

  emergency: {
    label: 'مفتاح الطوارئ للذكاء الاصطناعي',
    help:
      'عند تشغيل المفتاح تُرفض جميع طلبات الذكاء الاصطناعي لكل المكاتب (عدا مكتب النظام). المهام الخلفية تتخطّى خطوة الذكاء الاصطناعي: يُحفظ المستند بلا ملخّص، ويرسل الروبوت ردّه الثابت. يسري التغيير خلال دقيقة تقريبًا.',
    stateOn: 'الذكاء الاصطناعي متوقّف لجميع المكاتب',
    stateOff: 'الذكاء الاصطناعي متاح',
    turnOn: 'إيقاف الذكاء الاصطناعي لجميع المكاتب',
    turnOff: 'إعادة تشغيل الذكاء الاصطناعي',
    onTitle: 'إيقاف الذكاء الاصطناعي لجميع المكاتب',
    onBody: 'إيقاف الذكاء الاصطناعي لجميع المكاتب؟ سيُرفض كل طلب ذكاء اصطناعي من أي مكتب إلى أن يُطفأ المفتاح. مكتب النظام لا يتأثّر.',
    offTitle: 'إعادة تشغيل الذكاء الاصطناعي',
    offBody: 'إعادة تشغيل الذكاء الاصطناعي لجميع المكاتب؟ تبقى الميزانيات الشهرية سارية كالمعتاد.',
    doneOn: 'أُوقف الذكاء الاصطناعي لجميع المكاتب.',
    doneOff: 'أُعيد تشغيل الذكاء الاصطناعي.',
    banner: 'مفتاح الطوارئ مُشغَّل: تُرفض الآن طلبات الذكاء الاصطناعي لجميع المكاتب.',
  },
  platformBudget: {
    label: 'ميزانية الذكاء الاصطناعي الشهرية للمنصّة',
    help: 'مبلغ للمقارنة فقط: يُعرض في النظرة العامة مقابل تكلفة الذكاء الاصطناعي للشهر. لا يقيّد الاستخدام ولا يحظره.',
    field: 'الميزانية الشهرية (دولار)',
    fieldHint: 'فارغ — بلا ميزانية.',
  },
  quotaThresholds: {
    label: 'عتبات التنبيه لاستهلاك ميزانية الذكاء الاصطناعي',
    help:
      'نِسَب استهلاك الميزانية الشهرية للمكتب التي يُفتح عندها تنبيه. العتبة التي تقل عن 100 تفتح تنبيه «اقتراب من الميزانية»؛ وبلوغ الميزانية نفسها يفتح دائمًا تنبيه التجاوز. يؤثّر في التنبيهات فقط — الحظر يُحدَّد في الباقة.',
    field: 'العتبات بالنسبة المئوية',
    fieldHint: 'من 1 إلى 6 أرقام، كلٌّ منها بين 1 و100، مفصولة بفواصل. مثلًا: 75, 90, 100',
    bad: 'يلزم من 1 إلى 6 أرقام، كلٌّ منها بين 1 و100.',
  },
  marginThresholds: {
    label: 'نطاقات هامش المساهمة',
    help:
      'يحدّد لون كل مكتب في تقرير الربحية: هامش مساهمة من العتبة الخضراء فأعلى — أخضر؛ من العتبة الصفراء فأعلى — أصفر؛ من 0 فأعلى — برتقالي؛ أقل من 0 — أحمر.',
    green: 'العتبة الخضراء (%)',
    amber: 'العتبة الصفراء (%)',
    value: (green: string, amber: string) => `أخضر من ${green} · أصفر من ${amber}`,
    bad: 'المطلوب: 0 ≤ العتبة الصفراء < العتبة الخضراء ≤ 100.',
  },
  otherCost: {
    label: 'التكلفة المباشرة المخصَّصة للمكتب',
    help:
      'مبلغ شهري يُنسب إلى كل مكتب مفتوح كتكلفة مباشرة إضافية (تخزين، بنية تحتية ونحوها). هذا تخصيص لا قياس: يُطرح من المساهمة في تقرير الربحية وفي النظرة العامة.',
    field: 'المبلغ لكل مكتب شهريًّا (₪)',
    perMonth: (amount: string) => `${amount} لكل مكتب شهريًّا`,
  },
  feePercent: {
    label: 'عمولة الدفع التقديرية',
    help:
      'نسبة من الإيرادات تُطرح كعمولات دفع عند حساب المساهمة. هذا تقدير: لا يوجد مزوّد دفع مرتبط بالنظام، والدفعات تُسجَّل يدويًّا.',
    field: 'نسبة من الإيرادات (0–100)',
    bad: 'يلزم رقم بين 0 و100.',
  },
  includeVat: {
    label: 'المبالغ المسجّلة تشمل ضريبة القيمة المضافة',
    help:
      'أسعار الاشتراك قبل ضريبة القيمة المضافة. يُفعَّل فقط إذا كانت المبالغ المسجّلة في دفتر الدفعات تشمل الضريبة — عندها تُقسَم الإيرادات في التقارير (المحصَّل بدون الضريبة، الربحية، المساهمة) على 1 + نسبة الضريبة.',
    yes: 'تشمل الضريبة — تُحتسب الإيرادات في التقارير بدونها',
    no: 'لا تشمل الضريبة — الإيرادات في التقارير كما سُجّلت',
  },
  vatRate: {
    label: 'نسبة ضريبة القيمة المضافة',
    help: 'تُستخدم فقط عند تفعيل الإعداد «المبالغ المسجّلة تشمل ضريبة القيمة المضافة».',
    field: 'نسبة الضريبة (%)',
    bad: 'يلزم رقم من 0 إلى أقل من 100.',
    unused: 'غير مستخدَمة حاليًّا',
  },
  reasonNote: 'التغيير يؤثّر في البيانات المالية في التقارير — يُستحسن كتابة السبب.',
};

const en: SettingsTexts = {
  subtitle: 'The settings that apply to the whole system. Every change is written to the audit log.',
  groups: {
    ai: { title: 'Artificial intelligence', sub: 'Whether offices can use AI, the platform budget and the alert thresholds.' },
    profit: { title: 'Profitability calculation', sub: 'Affects the profitability report and the estimated contribution on the overview — not what an office pays.' },
    vat: { title: 'VAT', sub: 'How revenue is worked out in the reports. Prices in the system are before VAT.' },
  },
  current: 'Current value',
  defaultValue: (value: string) => `Default: ${value}`,
  isDefault: 'The default value — this setting has never been changed.',
  savedBy: (when: string, who: string) => `Updated ${when} by ${who}`,
  change: 'Change',
  editTitle: (label: string) => `Change setting: ${label}`,
  saved: (label: string) => `Setting "${label}" was saved.`,
  unchanged: 'The value is the same as the current one.',
  useDefault: 'Back to the default',
  notSet: 'Not set',
  on: 'Yes',
  off: 'No',

  emergency: {
    label: 'Emergency AI switch',
    help:
      'While the switch is on, every office\'s AI calls are refused (not the system office\'s). Background work skips its AI step: a document is stored without a summary, and the bot sends its fixed reply. A change takes effect within about a minute.',
    stateOn: 'AI is off for all offices',
    stateOff: 'AI is available',
    turnOn: 'Turn AI off for all offices',
    turnOff: 'Turn AI back on',
    onTitle: 'Turn AI off for all offices',
    onBody: 'Turn AI off for all offices? Every AI call from an office will be refused until the switch is turned off. The system office is not affected.',
    offTitle: 'Turn AI back on',
    offBody: 'Turn AI back on for all offices? The monthly budgets keep applying as usual.',
    doneOn: 'AI was turned off for all offices.',
    doneOff: 'AI was turned back on.',
    banner: 'The emergency switch is on: AI calls from every office are being refused.',
  },
  platformBudget: {
    label: 'Platform AI monthly budget',
    help: 'A figure to compare against only: shown on the overview beside the month\'s AI cost. It limits and blocks nothing.',
    field: 'Monthly budget (USD)',
    fieldHint: 'Empty — no budget.',
  },
  quotaThresholds: {
    label: 'AI quota warning thresholds',
    help:
      'The percentages of an office\'s monthly budget at which an alert is raised. A threshold below 100 raises a "near the budget" alert; reaching the budget itself always raises an exceeded alert. It affects alerts only — blocking is decided by the plan.',
    field: 'Thresholds in percent',
    fieldHint: '1 to 6 numbers, each between 1 and 100, separated by commas. For example: 75, 90, 100',
    bad: '1 to 6 numbers are needed, each between 1 and 100.',
  },
  marginThresholds: {
    label: 'Contribution margin bands',
    help:
      'Decides each office\'s colour in the profitability report: a margin at or above the green threshold — green; at or above the amber threshold — amber; 0 or more — orange; below 0 — red.',
    green: 'Green threshold (%)',
    amber: 'Amber threshold (%)',
    value: (green: string, amber: string) => `Green from ${green} · amber from ${amber}`,
    bad: 'Required: 0 ≤ amber threshold < green threshold ≤ 100.',
  },
  otherCost: {
    label: 'Allocated direct cost per office',
    help:
      'A monthly amount attributed to every open office as a further direct cost (storage, infrastructure and the like). It is an allocation, not a measurement: it is subtracted from the contribution in the profitability report and on the overview.',
    field: 'Amount per office per month (₪)',
    perMonth: (amount: string) => `${amount} per office per month`,
  },
  feePercent: {
    label: 'Estimated payment fee',
    help:
      'The percentage of revenue subtracted as payment fees when the contribution is worked out. It is an estimate: no payment provider is connected, and payments are recorded by hand.',
    field: 'Percent of revenue (0–100)',
    bad: 'A number between 0 and 100 is needed.',
  },
  includeVat: {
    label: 'Recorded amounts include VAT',
    help:
      'Subscription prices are before VAT. Turn this on only if the amounts recorded in the payment ledger include VAT — revenue in the reports (collected excluding VAT, profitability, contribution) is then divided by 1 + the VAT rate.',
    yes: 'They include VAT — revenue in the reports is worked out without it',
    no: 'They do not include VAT — revenue in the reports is as recorded',
  },
  vatRate: {
    label: 'VAT rate',
    help: 'Used only while "Recorded amounts include VAT" is on.',
    field: 'VAT rate (%)',
    bad: 'A number from 0 to less than 100 is needed.',
    unused: 'Not in use at the moment',
  },
  reasonNote: 'The change affects financial figures in the reports — writing a reason is recommended.',
};

export const settingsTexts: Dict<SettingsTexts> = { he, ar, en };
