// Texts of the Billing and Payments module. Pattern: see ./common.ts.
// Recording a payment and every other office action use the dialogs of ./offices.ts.

import { arDays, enDays, heDays, type Dict } from './common';

const he = {
  subtitle: 'התשלומים שנרשמו בתקופה, ומצב התשלום של המשרדים כעת.',
  manualNote:
    'התשלומים נרשמים ידנית על ידי המנהל. למערכת לא מחובר ספק תשלומים — אין חיוב אוטומטי, החזרים או חשבוניות, ושורת תשלום אינה ניתנת לעריכה או למחיקה. המחירים לפני מע״מ.',

  // summary
  kCollected: 'נגבה בתקופה',
  kCollectedExVat: (amount: string) => `ללא מע״מ: ${amount}`,
  kPayments: 'תשלומים שנרשמו',
  kMrr: 'הכנסה חודשית',
  kMrrSub: 'סכום המחירים של המנויים המשלמים — כעת',
  kOutstanding: 'חוב פתוח',
  kOutstandingSub: (offices: string) => `משרדים: ${offices} · מחיר חודש אחד לכל משרד`,
  kComplimentary: 'משרדים פטורים מתשלום',
  kComplimentarySub: 'הפעלה ידנית — כעת',
  nonIls: (count: string) => `תשלומים בתקופה שנרשמו במטבע אחר: ${count}. הם נספרים, אך אינם נכללים בסכום שנגבה.`,

  tabsAria: 'תצוגות חיוב',
  tabs: {
    transactions: 'תנועות',
    outstanding: 'חוב פתוח',
    upcoming: 'תשלומים קרובים',
    complimentary: 'פטורים מתשלום',
  },

  // transactions
  filterOffice: 'משרד',
  officeGone: 'משרד שנמחק',
  cols: {
    date: 'נרשם',
    office: 'משרד',
    officeId: 'מזהה המשרד',
    amount: 'סכום',
    amountCsv: 'סכום',
    currency: 'מטבע',
    period: 'התקופה ששולמה',
    periodStart: 'תחילת התקופה',
    periodEnd: 'סוף התקופה',
    reference: 'אסמכתא',
    note: 'הערה',
    method: 'אופן הרישום',
    id: 'מזהה התשלום',
  },
  methodManual: 'רישום ידני',
  noReference: 'ללא אסמכתא',
  noPeriod: 'לא נרשמה תקופה',
  totalLine: (count: string, amount: string) => `תשלומים בתקופה: ${count} · ${amount}`,
  totalOther: (count: string, amount: string) => `ועוד ${count} בסך ${amount}`,
  noPayments: 'לא נרשמו תשלומים בתקופה זו.',

  // office lists
  asOfNow: 'לפי מצב המשרדים כעת — אינו תלוי בתקופת הדיווח.',
  outstandingHelp:
    'משרדים שהתקופה ששולמה שלהם הסתיימה: בתקופת החסד, או שהמנוי פג אחרי ששילמו בעבר. הסכום לתשלום הוא הערכה — מחיר חודש אחד. משרד שהמנוי שלו פג נמצא בקריאה בלבד; הנתונים שלו נשמרים.',
  upcomingHelp: (days: number) => `מנויים פעילים שהתקופה ששולמה שלהם מסתיימת בתוך ${heDays(days)}.`,
  complimentaryHelp: 'משרדים בהפעלה ידנית: גישה מלאה ללא תשלום, עד שההפעלה הידנית תסתיים.',
  oCols: {
    office: 'משרד',
    state: 'מצב המנוי',
    paidUntil: 'שולם עד',
    days: 'ימים',
    daysCsv: 'ימים שנותרו (שלילי = באיחור)',
    due: 'סכום לתשלום',
    dueCsv: 'סכום לתשלום — הערכה (₪)',
    price: 'מחיר חודשי',
    priceCsv: 'מחיר חודשי (₪, לפני מע״מ)',
    lastPaid: 'תשלום אחרון',
    note: 'הערת חיוב',
    access: 'גישה',
  },
  neverPaid: 'לא נרשם תשלום',
  noNote: 'אין הערה',
  accessFull: 'גישה מלאה',
  noOutstanding: 'אין משרדים עם חוב פתוח.',
  noUpcoming: (days: number) => `אין מנויים שמסתיימים בתוך ${heDays(days)}.`,
  noComplimentary: 'אין משרדים פטורים מתשלום.',
};

export type BillingTexts = typeof he;

const ar: BillingTexts = {
  subtitle: 'الدفعات المسجّلة في الفترة، وحالة الدفع للمكاتب الآن.',
  manualNote:
    'تُسجَّل الدفعات يدويًّا من قِبل المدير. لا يوجد مزوّد دفع مرتبط بالنظام — لا تحصيل تلقائي ولا استرداد ولا فواتير، ولا يمكن تعديل سطر دفعة أو حذفه. الأسعار قبل ضريبة القيمة المضافة.',

  kCollected: 'المحصَّل في الفترة',
  kCollectedExVat: (amount: string) => `بدون ضريبة القيمة المضافة: ${amount}`,
  kPayments: 'الدفعات المسجّلة',
  kMrr: 'الإيرادات الشهرية',
  kMrrSub: 'مجموع أسعار الاشتراكات الدافعة — الآن',
  kOutstanding: 'دفعات مستحقة',
  kOutstandingSub: (offices: string) => `عدد المكاتب: ${offices} · سعر شهر واحد لكل مكتب`,
  kComplimentary: 'مكاتب معفاة من الدفع',
  kComplimentarySub: 'تفعيل يدوي — الآن',
  nonIls: (count: string) => `عدد الدفعات المسجّلة بعملة أخرى في الفترة: ${count}. تُحتسب في العدد ولا تدخل في المبلغ المحصَّل.`,

  tabsAria: 'عروض الفوترة',
  tabs: {
    transactions: 'الحركات',
    outstanding: 'دفعات مستحقة',
    upcoming: 'دفعات قريبة',
    complimentary: 'معفاة من الدفع',
  },

  filterOffice: 'المكتب',
  officeGone: 'مكتب محذوف',
  cols: {
    date: 'تاريخ التسجيل',
    office: 'المكتب',
    officeId: 'معرّف المكتب',
    amount: 'المبلغ',
    amountCsv: 'المبلغ',
    currency: 'العملة',
    period: 'الفترة المدفوعة',
    periodStart: 'بداية الفترة',
    periodEnd: 'نهاية الفترة',
    reference: 'المرجع',
    note: 'ملاحظة',
    method: 'طريقة التسجيل',
    id: 'معرّف الدفعة',
  },
  methodManual: 'تسجيل يدوي',
  noReference: 'بلا مرجع',
  noPeriod: 'لم تُسجَّل فترة',
  totalLine: (count: string, amount: string) => `عدد الدفعات في الفترة: ${count} · ${amount}`,
  totalOther: (count: string, amount: string) => `وأيضًا ${count} بمبلغ ${amount}`,
  noPayments: 'لم تُسجَّل دفعات في هذه الفترة.',

  asOfNow: 'بحسب حالة المكاتب الآن — لا يتأثر بفترة التقرير.',
  outstandingHelp:
    'مكاتب انتهت فترتها المدفوعة: في فترة السماح، أو انتهى اشتراكها بعد أن دفعت سابقًا. المبلغ المستحق تقديري — سعر شهر واحد. المكتب الذي انتهى اشتراكه يكون للقراءة فقط؛ وتبقى بياناته محفوظة.',
  upcomingHelp: (days: number) => `اشتراكات نشطة تنتهي فترتها المدفوعة خلال ${arDays(days)}.`,
  complimentaryHelp: 'مكاتب مفعّلة يدويًّا: وصول كامل دون دفع، إلى أن ينتهي التفعيل اليدوي.',
  oCols: {
    office: 'المكتب',
    state: 'حالة الاشتراك',
    paidUntil: 'مدفوع حتى',
    days: 'الأيام',
    daysCsv: 'الأيام المتبقية (السالب = متأخر)',
    due: 'المبلغ المستحق',
    dueCsv: 'المبلغ المستحق — تقديري (₪)',
    price: 'السعر الشهري',
    priceCsv: 'السعر الشهري (₪، قبل ضريبة القيمة المضافة)',
    lastPaid: 'آخر دفعة',
    note: 'ملاحظة الفوترة',
    access: 'الوصول',
  },
  neverPaid: 'لم تُسجَّل دفعة',
  noNote: 'لا توجد ملاحظة',
  accessFull: 'وصول كامل',
  noOutstanding: 'لا توجد مكاتب عليها دفعات مستحقة.',
  noUpcoming: (days: number) => `لا توجد اشتراكات تنتهي خلال ${arDays(days)}.`,
  noComplimentary: 'لا توجد مكاتب معفاة من الدفع.',
};

const en: BillingTexts = {
  subtitle: 'The payments recorded in the period, and where each office stands on payment now.',
  manualNote:
    'Payments are recorded by hand by the admin. No payment provider is connected — nothing is charged automatically, there are no refunds or invoices, and a payment row cannot be edited or deleted. Prices are before VAT.',

  kCollected: 'Collected in the period',
  kCollectedExVat: (amount: string) => `Excluding VAT: ${amount}`,
  kPayments: 'Payments recorded',
  kMrr: 'Monthly revenue',
  kMrrSub: 'Sum of the paying subscriptions\' prices — now',
  kOutstanding: 'Outstanding',
  kOutstandingSub: (offices: string) => `Offices: ${offices} · one month's price each`,
  kComplimentary: 'Complimentary offices',
  kComplimentarySub: 'Manual activation — now',
  nonIls: (count: string) => `Payments recorded in another currency in the period: ${count}. They are counted, but not included in the amount collected.`,

  tabsAria: 'Billing views',
  tabs: {
    transactions: 'Transactions',
    outstanding: 'Outstanding',
    upcoming: 'Upcoming',
    complimentary: 'Complimentary',
  },

  filterOffice: 'Office',
  officeGone: 'Deleted office',
  cols: {
    date: 'Recorded',
    office: 'Office',
    officeId: 'Office ID',
    amount: 'Amount',
    amountCsv: 'Amount',
    currency: 'Currency',
    period: 'Period paid for',
    periodStart: 'Period start',
    periodEnd: 'Period end',
    reference: 'Reference',
    note: 'Note',
    method: 'How it was recorded',
    id: 'Payment ID',
  },
  methodManual: 'Manual entry',
  noReference: 'No reference',
  noPeriod: 'No period recorded',
  totalLine: (count: string, amount: string) => `Payments in the period: ${count} · ${amount}`,
  totalOther: (count: string, amount: string) => `plus ${count} totalling ${amount}`,
  noPayments: 'No payments were recorded in this period.',

  asOfNow: 'As the offices stand now — not affected by the reporting period.',
  outstandingHelp:
    'Offices whose paid period has ended: in grace, or expired after having paid before. The amount due is an estimate — one month\'s price. An office whose subscription expired is read-only; its data is kept.',
  upcomingHelp: (days: number) => `Active subscriptions whose paid period ends within ${enDays(days)}.`,
  complimentaryHelp: 'Offices on manual activation: full access without payment, until the manual activation is ended.',
  oCols: {
    office: 'Office',
    state: 'Subscription status',
    paidUntil: 'Paid until',
    days: 'Days',
    daysCsv: 'Days left (negative = overdue)',
    due: 'Amount due',
    dueCsv: 'Amount due — estimate (₪)',
    price: 'Monthly price',
    priceCsv: 'Monthly price (₪, before VAT)',
    lastPaid: 'Last payment',
    note: 'Billing note',
    access: 'Access',
  },
  neverPaid: 'No payment recorded',
  noNote: 'No note',
  accessFull: 'Full access',
  noOutstanding: 'No office has an outstanding payment.',
  noUpcoming: (days: number) => `No subscription ends within ${enDays(days)}.`,
  noComplimentary: 'There are no complimentary offices.',
};

export const billingTexts: Dict<BillingTexts> = { he, ar, en };
