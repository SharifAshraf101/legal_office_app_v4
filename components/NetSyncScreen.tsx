'use client';

import { useCallback, useEffect, useState } from 'react';
import { useT } from '@/hooks/useT';
import { useDeleteConfirm } from '@/hooks/useDeleteConfirm';
import { removeDocumentEverywhere } from '@/lib/documents';
import { useAppState } from '@/hooks/useAppState';
import { formatDMYTime } from '@/lib/dates';
import { officeAuthHeader } from '@/lib/officeToken';
import { useIsOperatorOffice } from '@/hooks/useIsOperatorOffice';
import { MailInboxScreen } from './MailInboxScreen';

/**
 * "סנכרון נט" — what the browser extension (extensions/netmishpat-ext) sent
 * from Net HaMishpat and the Sharia courts' site: the documents and decisions
 * it saw (new ones first, until marked as checked), the case numbers, and the
 * latest pages sent. Read from GET /api/netmishpat/overview
 * (worker/src/netsync.ts).
 *
 * Every office has the screen: its extension carries the office's own token
 * (worker/src/netbridge.ts) and writes to the office's own database. The
 * operator office's setup steps are the developer's (a Worker secret); every
 * other office downloads the extension here and pastes the address and the
 * token this screen shows. Its "מיילים" tab is its incoming mail
 * (MailInboxScreen) — the operator's mail is watched by a make.com scenario.
 */

type Doc = {
  id: number;
  href: string;
  title: string | null;
  case_number: string | null;
  source: string;
  first_seen_at: string;
  reviewed: number;
  doc_date: string | null;
  doc_type: string | null;
  summary: string | null;
  case_name: string | null;
  has_file: number;
  file_size: number | null;
  filed_doc_id: string | null;
  filed_case_id: string | null;
  filing_status: string | null;
};
type CaseRow = {
  case_number: string;
  case_type: string | null;
  case_name: string | null;
  source: string;
  last_seen_url: string | null;
  last_seen_at: string | null;
};
type Hearing = {
  id: number;
  source: string;
  case_number: string;
  hearing_date: string;
  hearing_time: string;
  court: string | null;
  case_name: string | null;
  hearing_type: string | null;
  judge: string | null;
  status: string | null;
  case_id: string | null;
  event_id: string | null;
  calendar_status: string | null;
};
type Snapshot = { id: number; source: string; url: string; title: string | null; created_at: string };
type Overview = {
  configured: boolean;
  ready: boolean;
  counts?: { cases: number; documents: number; unreviewed: number; snapshots: number; last_sync: string | null };
  documents?: Doc[];
  hearings?: Hearing[];
  cases?: CaseRow[];
  snapshots?: Snapshot[];
};

const WORKER_URL = (process.env.NEXT_PUBLIC_WORKER_URL || '').replace(/\/$/, '');

const L = {
  he: {
    intro:
      'נתונים שנשלחו מנט המשפט ומנט בתי הדין באמצעות תוסף הדפדפן, וקבצים שהתקבלו בדואר האלקטרוני. מסמך מתויק אוטומטית בתיק הלקוח כשהתיק ודאי; אחרת בוחרים כאן את התיק.',
    mail: 'דואר אלקטרוני',
    pickCase: 'בחירת תיק לתיוק…',
    stMailNoMatch: 'לא זוהה תיק מתוך המייל',
    stMailAmbiguous: 'לא ברור לאיזה תיק שייך המייל',
    colFiling: 'תיוק בתיק',
    filed: 'תויק',
    fileNow: 'תייק בתיק',
    fileAnyway: 'תייק בכל זאת',
    filing: 'מתייק…',
    stDuplicate: 'נראה שכבר מתויק בתיק',
    stNoCase: 'אין במערכת תיק עם מספר התיק הזה',
    stNoNumber: 'אין מספר תיק למסמך',
    stAmbiguous: 'יש יותר מתיק אחד עם המספר הזה',
    stError: 'התיוק נכשל',
    stWaiting: 'ממתין לקובץ',
    refresh: 'רענון',
    refreshing: 'מרענן…',
    refreshed: 'עודכן',
    loading: 'טוען נתונים…',
    error: 'לא ניתן לטעון את הנתונים כרגע.',
    retry: 'נסה שוב',
    lastSync: 'שליחה אחרונה',
    never: 'טרם נשלחו נתונים',
    newDocs: 'מסמכים חדשים',
    allDocs: 'מסמכים',
    cases: 'תיקים',
    pages: 'עמודים שנשלחו',
    tabNew: 'חדשים לבדיקה',
    tabDocs: 'כל המסמכים',
    tabMail: 'מיילים',
    emptyMail: 'עדיין לא התקבלו קבצים בדואר האלקטרוני.',
    tabCases: 'תיקים',
    tabPages: 'שליחות אחרונות',
    tabHearings: 'דיונים',
    colTime: 'שעה',
    colCourt: 'בית משפט',
    colKind: 'סוג דיון',
    colJudge: 'בפני',
    colStatus: 'סטטוס',
    colCalendar: 'ביומן המשרד',
    emptyHearings: 'עדיין לא נשלחו דיונים. בנט המשפט: "יומן דיונים" ← "הדיונים שלי" ← "הצגת דו"ח", ואז "שלח למערכת המשרד".',
    hAdded: 'נוסף ליומן',
    hExists: 'כבר ביומן, באותה שעה',
    hUpdated: 'השעה ביומן עודכנה לפי בית המשפט',
    hNoCase: 'אין במערכת תיק עם מספר התיק הזה',
    hAmbiguous: 'יש יותר מתיק אחד עם המספר הזה',
    hCancelled: 'הדיון בוטל, לא הוכנס',
    hDismissed: 'נמחק מהיומן על ידי המשרד',
    hPast: 'דיון שעבר',
    tabSetup: 'התקנת התוסף',
    markAll: 'סמן הכל כנבדק',
    mark: 'נבדק',
    del: 'מחיקה',
    delAsk: 'למחוק את המסמך שהגיע במייל? הרשומה והקובץ יימחקו.',
    delAskFiled: (doc: string, cs: string) => `למחוק את המסמך שהגיע במייל? הוא יוסר גם מהתיק ${cs} (${doc}), יחד עם הסיכום שלו.`,
    unmark: 'החזר לחדשים',
    open: 'פתיחה',
    colDoc: 'מסמך',
    colCase: 'מספר תיק',
    colType: 'סוג הליך',
    colSource: 'מקור',
    colDate: 'תאריך',
    colName: 'שם התיק',
    colLast: 'נראה לאחרונה',
    colPage: 'עמוד',
    colSent: 'נשלח',
    untitled: 'מסמך ללא כותרת',
    openFile: 'פתיחת המסמך',
    noFile: 'הקובץ טרם נשמר: יש לפתוח את המסמך בנט המשפט וללחוץ שם על שמירה',
    fileError: 'לא ניתן לפתוח את המסמך כרגע.',
    emptyNew: 'אין מסמכים חדשים לבדיקה.',
    emptyDocs: 'עדיין לא נשלחו מסמכים.',
    emptyCases: 'עדיין לא נשלחו תיקים.',
    emptyPages: 'עדיין לא נשלחו עמודים.',
    court: 'נט המשפט',
    sharia: 'נט בתי הדין',
    notReady: 'טבלאות הסנכרון עדיין לא הוקמו במסד הנתונים. יש להשלים את שלב 1 בהתקנה.',
    noToken: 'טוקן הגשר (NM_BRIDGE_TOKEN) עדיין לא הוגדר ב-Worker. יש להשלים את שלב 2 בהתקנה.',
    setupTitle: 'התקנה חד-פעמית',
    s1: 'הקמת הטבלאות במסד הנתונים (מתוך תיקיית worker):',
    s2: 'הגדרת טוקן נפרד לתוסף (ערך אקראי וארוך לבחירתך):',
    s3: 'פריסת ה-Worker:',
    s4: 'ב-Chrome או ב-Edge: לפתוח את עמוד התוספים (chrome://extensions), להפעיל "מצב מפתח", ללחוץ "טעינת תוסף לא ארוז" ולבחור את התיקייה extensions/netmishpat-ext שבפרויקט.',
    s5: 'בהגדרות התוסף: להזין את כתובת ה-Worker שלהלן ואת הטוקן משלב 2.',
    s6: 'בנט המשפט, אחרי התחברות: לפתוח תיק או רשימת החלטות וללחוץ על הכפתור הצף "שלח למערכת המשרד". בנט בתי הדין השרעיים: ללחוץ על סמל התוסף ולבחור "הפעל את הגשר באתר הזה".',
    workerUrl: 'כתובת ה-Worker',
    copy: 'העתקה',
    copied: 'הועתק',
    oTitle: 'התקנת התוסף במחשב המשרד',
    o1: 'להוריד את התוסף ולחלץ את הקובץ לתיקייה קבועה במחשב (למשל במסמכים). אין למחוק את התיקייה אחרי ההתקנה.',
    oDownload: 'הורדת התוסף',
    o2: 'ב-Chrome או ב-Edge: לפתוח את עמוד התוספים (להקליד chrome://extensions בשורת הכתובת), להפעיל "מצב מפתח" בפינה, ללחוץ "טעינת תוסף לא ארוז" (Load unpacked) ולבחור את התיקייה שחולצה.',
    o3: 'לפתוח את הגדרות התוסף (לחיצה ימנית על סמל התוסף ← אפשרויות) ולהדביק שם את שני הערכים הבאים:',
    oAddress: 'כתובת המערכת',
    oToken: 'מפתח המשרד',
    oTokenNote: 'המפתח שייך למשרד שלך בלבד. מי שמחזיק בו יכול לשלוח מסמכים למערכת של המשרד, ולכן אין למסור אותו.',
    oRenew: 'מפתח חדש',
    oRenewAsk: 'ליצור מפתח חדש? המפתח הנוכחי יפסיק לעבוד, ויהיה צריך להדביק את החדש בהגדרות התוסף בכל מחשב.',
    oLastUsed: 'התוסף התחבר לאחרונה',
    oNeverUsed: 'התוסף עדיין לא התחבר',
    o4: 'בנט המשפט, אחרי התחברות: לפתוח תיק, רשימת החלטות או את "הדיונים שלי" וללחוץ על הכפתור הצף "שלח למערכת המשרד". בנט בתי הדין השרעיים: ללחוץ על סמל התוסף ולבחור "הפעל את הגשר באתר הזה".',
    o5: 'מסמך שנשמר מתוך מציג המסמכים של בית המשפט נשלח למערכת ומתויק בתיק הלקוח לפי מספר התיק. דיונים נכנסים ליומן המשרד.',
  },
  ar: {
    intro:
      'بيانات أُرسلت من نت همشباط ومن موقع المحاكم الشرعية عبر إضافة المتصفح، وملفات وردت بالبريد الإلكتروني. يُؤرشَف المستند تلقائياً في ملف الموكل عندما يكون الملف مؤكداً؛ وإلا يُختار الملف هنا.',
    mail: 'البريد الإلكتروني',
    pickCase: 'اختيار ملف للأرشفة…',
    stMailNoMatch: 'لم يُحدَّد ملف من الرسالة',
    stMailAmbiguous: 'غير واضح لأي ملف تعود الرسالة',
    colFiling: 'الأرشفة في الملف',
    filed: 'أُرشف',
    fileNow: 'أرشِف في الملف',
    fileAnyway: 'أرشِف على أي حال',
    filing: 'جارٍ الأرشفة…',
    stDuplicate: 'يبدو أنه مؤرشف في الملف',
    stNoCase: 'لا يوجد في النظام ملف بهذا الرقم',
    stNoNumber: 'لا يوجد رقم ملف للمستند',
    stAmbiguous: 'يوجد أكثر من ملف بهذا الرقم',
    stError: 'فشلت الأرشفة',
    stWaiting: 'بانتظار الملف',
    refresh: 'تحديث',
    refreshing: 'جارٍ التحديث…',
    refreshed: 'تم التحديث',
    loading: 'جارٍ تحميل البيانات…',
    error: 'تعذّر تحميل البيانات حالياً.',
    retry: 'حاول مرة أخرى',
    lastSync: 'آخر إرسال',
    never: 'لم تُرسل بيانات بعد',
    newDocs: 'مستندات جديدة',
    allDocs: 'مستندات',
    cases: 'ملفات',
    pages: 'صفحات مُرسلة',
    tabNew: 'جديدة للمراجعة',
    tabDocs: 'كل المستندات',
    tabMail: 'البريد الإلكتروني',
    emptyMail: 'لم ترد ملفات بالبريد الإلكتروني بعد.',
    tabCases: 'الملفات',
    tabPages: 'آخر الإرسالات',
    tabHearings: 'الجلسات',
    colTime: 'الساعة',
    colCourt: 'المحكمة',
    colKind: 'نوع الجلسة',
    colJudge: 'أمام',
    colStatus: 'الحالة',
    colCalendar: 'في تقويم المكتب',
    emptyHearings: 'لم تُرسل جلسات بعد. في نت همشباط: "יומן דיונים" ← "הדיונים שלי" ← "הצגת דו"ח"، ثم "שלח למערכת המשרד".',
    hAdded: 'أُضيفت إلى التقويم',
    hExists: 'موجودة في التقويم، بالساعة نفسها',
    hUpdated: 'حُدّثت الساعة في التقويم حسب المحكمة',
    hNoCase: 'لا يوجد في النظام ملف بهذا الرقم',
    hAmbiguous: 'يوجد أكثر من ملف بهذا الرقم',
    hCancelled: 'الجلسة أُلغيت، لم تُدرج',
    hDismissed: 'حذفها المكتب من التقويم',
    hPast: 'جلسة سابقة',
    tabSetup: 'تثبيت الإضافة',
    markAll: 'تعليم الكل كمُراجَع',
    mark: 'تمت المراجعة',
    del: 'حذف',
    delAsk: 'هل تريد حذف المستند الذي وصل بالبريد؟ سيُحذف السجل والملف.',
    delAskFiled: (doc: string, cs: string) => `هل تريد حذف المستند الذي وصل بالبريد؟ سيُزال أيضًا من الملف ${cs} (${doc}) مع ملخّصه.`,
    unmark: 'إعادة إلى الجديدة',
    open: 'فتح',
    colDoc: 'المستند',
    colCase: 'رقم الملف',
    colType: 'نوع الإجراء',
    colSource: 'المصدر',
    colDate: 'التاريخ',
    colName: 'اسم الملف',
    colLast: 'شوهد آخر مرة',
    colPage: 'الصفحة',
    colSent: 'أُرسل',
    untitled: 'مستند بلا عنوان',
    openFile: 'فتح المستند',
    noFile: 'لم يُحفظ الملف بعد: افتح المستند في نت همشباط واضغط هناك على حفظ',
    fileError: 'تعذّر فتح المستند حالياً.',
    emptyNew: 'لا توجد مستندات جديدة للمراجعة.',
    emptyDocs: 'لم تُرسل مستندات بعد.',
    emptyCases: 'لم تُرسل ملفات بعد.',
    emptyPages: 'لم تُرسل صفحات بعد.',
    court: 'نت همشباط',
    sharia: 'المحاكم الشرعية',
    notReady: 'جداول التزامن لم تُنشأ بعد في قاعدة البيانات. يجب إتمام الخطوة 1 في التثبيت.',
    noToken: 'رمز الجسر (NM_BRIDGE_TOKEN) لم يُعرَّف بعد في الـ Worker. يجب إتمام الخطوة 2 في التثبيت.',
    setupTitle: 'تثبيت لمرة واحدة',
    s1: 'إنشاء الجداول في قاعدة البيانات (من مجلد worker):',
    s2: 'تعريف رمز خاص بالإضافة (قيمة عشوائية وطويلة من اختيارك):',
    s3: 'نشر الـ Worker:',
    s4: 'في Chrome أو Edge: افتح صفحة الإضافات (chrome://extensions)، فعّل "وضع المطوّر"، اضغط "تحميل إضافة غير مضغوطة" واختر المجلد extensions/netmishpat-ext في المشروع.',
    s5: 'في إعدادات الإضافة: أدخل عنوان الـ Worker أدناه والرمز من الخطوة 2.',
    s6: 'في نت همشباط، بعد تسجيل الدخول: افتح ملفاً أو قائمة قرارات واضغط الزر العائم "שלח למערכת המשרד". في موقع المحاكم الشرعية: اضغط أيقونة الإضافة واختر "הפעל את הגשר באתר הזה".',
    workerUrl: 'عنوان الـ Worker',
    copy: 'نسخ',
    copied: 'تم النسخ',
    oTitle: 'تثبيت الإضافة على حاسوب المكتب',
    o1: 'نزّل الإضافة واستخرج الملف إلى مجلد ثابت على الحاسوب (مثلاً في المستندات). لا تحذف المجلد بعد التثبيت.',
    oDownload: 'تنزيل الإضافة',
    o2: 'في Chrome أو Edge: افتح صفحة الإضافات (اكتب chrome://extensions في شريط العنوان)، فعّل "وضع المطوّر" في الزاوية، اضغط "تحميل إضافة غير مضغوطة" (Load unpacked) واختر المجلد المستخرج.',
    o3: 'افتح إعدادات الإضافة (نقرة يمنى على أيقونة الإضافة ← خيارات) والصق هناك القيمتين التاليتين:',
    oAddress: 'عنوان النظام',
    oToken: 'مفتاح المكتب',
    oTokenNote: 'المفتاح خاص بمكتبك فقط. من يملكه يستطيع إرسال مستندات إلى نظام المكتب، فلا تعطه لغيرك.',
    oRenew: 'مفتاح جديد',
    oRenewAsk: 'إنشاء مفتاح جديد؟ المفتاح الحالي سيتوقف عن العمل، ويجب لصق الجديد في إعدادات الإضافة على كل حاسوب.',
    oLastUsed: 'آخر اتصال للإضافة',
    oNeverUsed: 'الإضافة لم تتصل بعد',
    o4: 'في نت همشباط، بعد الدخول: افتح ملفًا أو قائمة قرارات أو "جلساتي" واضغط الزر العائم "أرسل إلى نظام المكتب". في موقع المحاكم الشرعية: اضغط أيقونة الإضافة واختر "فعّل الجسر في هذا الموقع".',
    o5: 'المستند الذي يُحفظ من عارض مستندات المحكمة يُرسل إلى النظام ويُحفظ في ملف الموكّل بحسب رقم الملف. الجلسات تدخل تقويم المكتب.',
  },
  en: {
    intro:
      'Data sent from Net HaMishpat and from the Sharia courts\' site through the browser extension, and files received by e-mail. A document is filed automatically in the client\'s case when the case is certain; otherwise the case is chosen here.',
    mail: 'E-mail',
    pickCase: 'Choose a case to file in…',
    stMailNoMatch: 'No case was identified from the e-mail',
    stMailAmbiguous: 'It is unclear which case the e-mail belongs to',
    colFiling: 'Filing in the case',
    filed: 'Filed',
    fileNow: 'File in the case',
    fileAnyway: 'File anyway',
    filing: 'Filing…',
    stDuplicate: 'It seems to be filed in the case already',
    stNoCase: 'There is no case with this case number in the system',
    stNoNumber: 'The document has no case number',
    stAmbiguous: 'There is more than one case with this number',
    stError: 'Filing failed',
    stWaiting: 'Waiting for the file',
    refresh: 'Refresh',
    refreshing: 'Refreshing…',
    refreshed: 'Updated',
    loading: 'Loading data…',
    error: 'The data cannot be loaded right now.',
    retry: 'Try again',
    lastSync: 'Last sent',
    never: 'No data has been sent yet',
    newDocs: 'New documents',
    allDocs: 'Documents',
    cases: 'Cases',
    pages: 'Pages sent',
    tabNew: 'New, to check',
    tabDocs: 'All documents',
    tabMail: 'E-mails',
    emptyMail: 'No files have been received by e-mail yet.',
    tabCases: 'Cases',
    tabPages: 'Latest sends',
    tabHearings: 'Hearings',
    colTime: 'Time',
    colCourt: 'Court',
    colKind: 'Hearing type',
    colJudge: 'Before',
    colStatus: 'Status',
    colCalendar: 'In the office calendar',
    emptyHearings: 'No hearings have been sent yet. In Net HaMishpat: "יומן דיונים" → "הדיונים שלי" → "הצגת דו"ח", and then "שלח למערכת המשרד".',
    hAdded: 'Added to the calendar',
    hExists: 'Already in the calendar, at the same time',
    hUpdated: 'The time in the calendar was updated to the court\'s',
    hNoCase: 'There is no case with this case number in the system',
    hAmbiguous: 'There is more than one case with this number',
    hCancelled: 'The hearing was cancelled, not added',
    hDismissed: 'Deleted from the calendar by the office',
    hPast: 'Past hearing',
    tabSetup: 'Installing the extension',
    markAll: 'Mark all as checked',
    mark: 'Checked',
    del: 'Delete',
    delAsk: 'Delete the document that arrived by e-mail? The record and the file will be deleted.',
    delAskFiled: (doc: string, cs: string) => `Delete the document that arrived by e-mail? It will also be removed from case ${cs} (${doc}), together with its summary.`,
    unmark: 'Move back to new',
    open: 'Open',
    colDoc: 'Document',
    colCase: 'Case number',
    colType: 'Proceeding type',
    colSource: 'Source',
    colDate: 'Date',
    colName: 'Case name',
    colLast: 'Last seen',
    colPage: 'Page',
    colSent: 'Sent',
    untitled: 'Untitled document',
    openFile: 'Open the document',
    noFile: 'The file has not been saved yet: open the document in Net HaMishpat and click save there',
    fileError: 'The document cannot be opened right now.',
    emptyNew: 'There are no new documents to check.',
    emptyDocs: 'No documents have been sent yet.',
    emptyCases: 'No cases have been sent yet.',
    emptyPages: 'No pages have been sent yet.',
    court: 'Net HaMishpat',
    sharia: 'Sharia courts\' site',
    notReady: 'The sync tables have not been created in the database yet. Step 1 of the setup must be completed.',
    noToken: 'The bridge token (NM_BRIDGE_TOKEN) has not been set in the Worker yet. Step 2 of the setup must be completed.',
    setupTitle: 'One-time setup',
    s1: 'Create the tables in the database (from the worker folder):',
    s2: 'Set a separate token for the extension (a long random value of your choice):',
    s3: 'Deploy the Worker:',
    s4: 'In Chrome or Edge: open the extensions page (chrome://extensions), turn on "Developer mode", click "Load unpacked" and choose the folder extensions/netmishpat-ext in the project.',
    s5: 'In the extension\'s settings: enter the Worker address below and the token from step 2.',
    s6: 'In Net HaMishpat, after signing in: open a case or a list of decisions and click the floating button "שלח למערכת המשרד". On the Sharia courts\' site: click the extension\'s icon and choose "הפעל את הגשר באתר הזה".',
    workerUrl: 'Worker address',
    copy: 'Copy',
    copied: 'Copied',
    oTitle: 'Installing the extension on the office computer',
    o1: 'Download the extension and extract the file to a permanent folder on the computer (for example in Documents). Do not delete the folder after the installation.',
    oDownload: 'Download the extension',
    o2: 'In Chrome or Edge: open the extensions page (type chrome://extensions in the address bar), turn on "Developer mode" in the corner, click "Load unpacked" and choose the extracted folder.',
    o3: 'Open the extension\'s settings (right-click the extension\'s icon → Options) and paste the following two values there:',
    oAddress: 'System address',
    oToken: 'Office key',
    oTokenNote: 'The key belongs to your office only. Whoever holds it can send documents to the office\'s system, so do not give it to anyone.',
    oRenew: 'New key',
    oRenewAsk: 'Create a new key? The current key will stop working, and the new one will have to be pasted into the extension\'s settings on every computer.',
    oLastUsed: 'The extension last connected',
    oNeverUsed: 'The extension has not connected yet',
    o4: 'In Net HaMishpat, after signing in: open a case, a list of decisions or "הדיונים שלי" and click the floating button "שלח למערכת המשרד". On the Sharia courts\' site: click the extension\'s icon and choose "הפעל את הגשר באתר הזה".',
    o5: 'A document saved from the court\'s document viewer is sent to the system and filed in the client\'s case by its case number. Hearings go into the office calendar.',
  },
};

const CMD_SQL =
  'npx wrangler d1 execute legal-office-v4 --remote --config wrangler.v4.toml --file=../extensions/worker-snippet/netmishpat.sql';
const CMD_SECRET = 'npx wrangler secret put NM_BRIDGE_TOKEN --config wrangler.v4.toml';
const CMD_DEPLOY = 'npx wrangler deploy --config wrangler.v4.toml';

type Tab = 'new' | 'docs' | 'mail' | 'hearings' | 'cases' | 'pages' | 'setup';

function when(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : formatDMYTime(d);
}

export function NetSyncScreen() {
  const { lang } = useT();
  const { state, dispatch } = useAppState();
  const t = L[lang];
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState(false);
  const [tab, setTab] = useState<Tab>('new');
  const [copied, setCopied] = useState(false);
  const [copiedToken, setCopiedToken] = useState(false);
  const [filingId, setFilingId] = useState<number | null>(null);
  // The refresh button: what it is doing, so a press that brings nothing new
  // is still seen to have worked.
  const [refresh, setRefresh] = useState<'idle' | 'busy' | 'done'>('idle');
  const isOperator = useIsOperatorOffice();
  // The office's own extension token (every office but the operator, whose
  // token is a Worker secret).
  const [bridge, setBridge] = useState<{ token: string; last_used_at?: string | null } | null>(null);
  const [opened, setOpened] = useState(false);

  const load = useCallback(async () => {
    setError(false);
    try {
      const res = await fetch(WORKER_URL + '/api/netmishpat/overview', {
        headers: officeAuthHeader(),
        credentials: 'include',
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(String(res.status));
      const d = (await res.json()) as Overview;
      setData(d);
      // Nothing to show before the one-time setup is done: open on its steps
      if (!d.ready || !d.configured) setTab('setup');
      // an office that has sent nothing yet starts on the installation steps
      else if (!opened && !isOperator && !d.counts?.snapshots && !d.counts?.documents) setTab('setup');
      setOpened(true);
      if (!isOperator) {
        const b = await fetch(WORKER_URL + '/api/netmishpat/bridge', {
          headers: officeAuthHeader(),
          credentials: 'include',
          cache: 'no-store',
        });
        if (b.ok) setBridge((await b.json()) as { token: string; last_used_at?: string | null });
      }
    } catch {
      setError(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOperator]);

  useEffect(() => {
    void load();
  }, [load]);

  const renewToken = async () => {
    if (!window.confirm(t.oRenewAsk)) return;
    try {
      const res = await fetch(WORKER_URL + '/api/netmishpat/bridge', {
        method: 'POST',
        headers: { ...officeAuthHeader(), 'Content-Type': 'application/json' },
        credentials: 'include',
        body: '{}',
      });
      if (res.ok) setBridge((await res.json()) as { token: string; last_used_at?: string | null });
    } catch {
      /* the token on screen stays the working one */
    }
  };

  // A document that came by e-mail and has nothing to do with the cases.
  const confirmDelete = useDeleteConfirm();
  const deleteMail = async (d: { id: number; filed_doc_id: string | null; filed_case_id: string | null }) => {
    const ok = await confirmDelete(d.filed_doc_id ? t.delAskFiled(d.filed_doc_id, d.filed_case_id || '') : t.delAsk);
    if (!ok) return;
    // Out of this browser's copy of the case as well (and the hearings filed from it),
    // so the next save does not write the document back.
    if (d.filed_doc_id) {
      const next = removeDocumentEverywhere(d.filed_doc_id, state.documentsArr, state.eventsList);
      dispatch({ type: 'SET_DOCUMENTS', documents: next.documents });
      if (next.eventsChanged) dispatch({ type: 'SET_EVENTS', events: next.events });
    }
    try {
      await fetch(WORKER_URL + '/api/netmishpat/mail-delete', {
        method: 'POST',
        headers: { ...officeAuthHeader(), 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ id: d.id }),
      });
    } finally {
      void load();
    }
  };

  const setReviewed = async (body: { id: number; reviewed: boolean } | { all: true }) => {
    // Shown at once; the reload below brings the stored state either way
    setData((d) =>
      d && d.documents
        ? {
            ...d,
            documents: d.documents.map((doc) =>
              'all' in body
                ? { ...doc, reviewed: 1 }
                : doc.id === body.id
                  ? { ...doc, reviewed: body.reviewed ? 1 : 0 }
                  : doc,
            ),
          }
        : d,
    );
    try {
      await fetch(WORKER_URL + '/api/netmishpat/reviewed', {
        method: 'POST',
        headers: { ...officeAuthHeader(), 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(body),
      });
    } finally {
      void load();
    }
  };

  // The PDF the extension sent. Opened in a new tab; the tab is opened at once
  // (inside the click) so the browser does not treat it as a pop-up.
  const openFile = async (id: number) => {
    const tab = window.open('', '_blank');
    try {
      const res = await fetch(WORKER_URL + '/api/netmishpat/file?id=' + id, {
        headers: officeAuthHeader(),
        credentials: 'include',
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(String(res.status));
      const url = URL.createObjectURL(await res.blob());
      if (tab) tab.location.href = url;
      else window.location.assign(url);
      setTimeout(() => URL.revokeObjectURL(url), 5 * 60 * 1000);
    } catch {
      tab?.close();
      window.alert(t.fileError);
    }
  };

  // File a received PDF in the client's case (the Worker matches the case by
  // its court number). `force` files it although a similar document is there.
  const fileToCase = async (id: number, force: boolean, caseId?: string) => {
    setFilingId(id);
    try {
      await fetch(WORKER_URL + '/api/netmishpat/file-to-case', {
        method: 'POST',
        headers: { ...officeAuthHeader(), 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(caseId ? { id, force, caseId } : { id, force }),
      });
    } catch {
      /* the reload below shows the stored state */
    } finally {
      await load();
      setFilingId(null);
    }
  };

  // The office's cases, for picking one by hand: client · case · court number.
  const caseOptions = state.casesArr
    .map((c) => {
      const cl = state.clients.find((x) => x.id === c.clientId);
      const name = cl ? (lang === 'ar' ? cl.nameAr || cl.name : cl.name || cl.nameAr) : '';
      const title = lang === 'ar' ? c.titleAr || c.title : c.title || c.titleAr;
      return { id: c.id, label: [name, title, c.caseNumber].filter(Boolean).join(' · ') || c.id };
    })
    .sort((a, b) => a.label.localeCompare(b.label, lang === 'ar' ? 'ar' : lang === 'en' ? 'en' : 'he'));

  const filingCell = (d: Doc) => {
    if (d.filed_doc_id) {
      return (
        <span className="ns-filed" dir="ltr">
          <i className="fas fa-check" aria-hidden="true" /> {d.filed_case_id} · {d.filed_doc_id}
        </span>
      );
    }
    if (!d.has_file) return <span className="ns-muted">{t.stWaiting}</span>;
    if (filingId === d.id) return <span className="ns-muted">{t.filing}</span>;
    const st = d.filing_status || '';
    const dup = st.startsWith('duplicate:');
    const mail = d.source === 'mail';
    const why = dup
      ? `${t.stDuplicate} (${st.slice(10)})`
      : mail && st === 'no_case_number'
        ? t.stMailNoMatch
        : mail && st === 'ambiguous'
          ? t.stMailAmbiguous
          : st === 'no_case'
        ? t.stNoCase
        : st === 'no_case_number'
          ? t.stNoNumber
          : st === 'ambiguous'
            ? t.stAmbiguous
            : st.startsWith('error:')
              ? t.stError
              : '';
    return (
      <>
        {why && <small className={'ns-sub ns-why' + (dup ? ' ns-why-ok' : '')}>{why}</small>}
        {st !== 'no_case_number' && st !== 'ambiguous' && (
          <button type="button" className="ns-btn" onClick={() => void fileToCase(d.id, dup)}>
            {dup ? t.fileAnyway : t.fileNow}
          </button>
        )}
        {/* The case could not be told for certain: the lawyer picks it. */}
        {!dup && (
          <select
            className="ns-pick"
            value=""
            onChange={(e) => e.target.value && void fileToCase(d.id, true, e.target.value)}
            aria-label={t.pickCase}
          >
            <option value="">{t.pickCase}</option>
            {caseOptions.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
        )}
      </>
    );
  };

  const copyUrl = async () => {
    try {
      await navigator.clipboard.writeText(WORKER_URL);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      /* the address is on the screen to copy by hand */
    }
  };

  const copyToken = async () => {
    try {
      await navigator.clipboard.writeText(bridge?.token || '');
      setCopiedToken(true);
      setTimeout(() => setCopiedToken(false), 1800);
    } catch {
      /* it is on the screen to copy by hand */
    }
  };

  const sourceName = (s: string) => (s === 'mail' ? t.mail : s === 'net-batei-hadin' ? t.sharia : t.court);
  const docs = data?.documents || [];
  const fresh = docs.filter((d) => !d.reviewed);
  const counts = data?.counts;

  const docTable = (rows: Doc[], empty: string) =>
    rows.length === 0 ? (
      <p className="ns-empty">{empty}</p>
    ) : (
      <div className="ns-table-wrap">
        <table className="ns-table">
          <thead>
            <tr>
              <th>{t.colDate}</th>
              <th>{t.colDoc}</th>
              <th>{t.colCase}</th>
              <th>{t.colName}</th>
              <th>{t.colSource}</th>
              <th>{t.colFiling}</th>
              <th />
            </tr>
          </thead>
          <tbody>
            {rows.map((d) => (
              <tr
                key={d.id}
                className={
                  // in the case already — filed now, or found there from before
                  d.filed_doc_id || (d.filing_status || '').startsWith('duplicate:')
                    ? 'ns-done'
                    : d.reviewed
                      ? ''
                      : 'ns-fresh'
                }
              >
                <td dir="ltr">{d.doc_date ? d.doc_date.split('-').reverse().join('.') : when(d.first_seen_at)}</td>
                <td>
                  {/* The court site opens a document with a script, not an
                      address, so its link cannot be followed from here. What
                      opens is the PDF the extension sent, once there is one. */}
                  {d.has_file ? (
                    <button type="button" className="ns-link" onClick={() => void openFile(d.id)} title={t.openFile}>
                      <i className="fas fa-file-pdf" aria-hidden="true" /> {d.doc_type || d.title || t.untitled}
                    </button>
                  ) : /^https?:\/\//i.test(d.href) ? (
                    <a href={d.href} target="_blank" rel="noopener noreferrer">
                      {d.doc_type || d.title || t.untitled}
                    </a>
                  ) : (
                    <span title={t.noFile}>{d.doc_type || d.title || t.untitled}</span>
                  )}
                  {d.summary && <small className="ns-sub">{d.summary}</small>}
                </td>
                <td dir="ltr">{d.case_number || ''}</td>
                <td>{d.case_name || ''}</td>
                <td>{sourceName(d.source)}</td>
                <td>{filingCell(d)}</td>
                <td className="ns-actions">
                  <button
                    type="button"
                    className="ns-btn"
                    onClick={() => void setReviewed({ id: d.id, reviewed: !d.reviewed })}
                  >
                    {d.reviewed ? t.unmark : t.mark}
                  </button>
                  {d.source === 'mail' && (
                    <button type="button" className="ns-btn ns-btn-del" onClick={() => void deleteMail(d)} title={t.del} aria-label={t.del}>
                      <i className="fas fa-trash" aria-hidden="true" />
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    );

  // Every office but the operator: download, install, paste two values.
  const officeSetup = (
    <div className="ns-setup">
      <h3>{t.oTitle}</h3>
      <ol>
        <li>
          {t.o1}
          <span className="ns-url">
            <a className="ns-btn ns-btn-primary" href="/downloads/netmishpat-ext.zip" download>
              <i className="fas fa-download" aria-hidden="true" /> {t.oDownload}
            </a>
          </span>
        </li>
        <li>{t.o2}</li>
        <li>
          {t.o3}
          <span className="ns-url">
            <span>{t.oAddress}:</span>
            <code dir="ltr">{WORKER_URL}</code>
            <button type="button" className="ns-btn" onClick={() => void copyUrl()}>
              {copied ? t.copied : t.copy}
            </button>
          </span>
          <span className="ns-url">
            <span>{t.oToken}:</span>
            <code dir="ltr">{bridge?.token || '…'}</code>
            <button type="button" className="ns-btn" disabled={!bridge?.token} onClick={() => void copyToken()}>
              {copiedToken ? t.copied : t.copy}
            </button>
            <button type="button" className="ns-btn" onClick={() => void renewToken()}>
              {t.oRenew}
            </button>
          </span>
          <small className="ns-sub">{t.oTokenNote}</small>
          <small className="ns-sub">
            {bridge?.last_used_at ? (
              <>
                {t.oLastUsed}: <span dir="ltr">{when(bridge.last_used_at)}</span>
              </>
            ) : (
              t.oNeverUsed
            )}
          </small>
        </li>
        <li>{t.o4}</li>
        <li>{t.o5}</li>
      </ol>
    </div>
  );

  const setup = isOperator ? (
    <div className="ns-setup">
      <h3>{t.setupTitle}</h3>
      <ol>
        <li>
          {t.s1}
          <code dir="ltr">{CMD_SQL}</code>
        </li>
        <li>
          {t.s2}
          <code dir="ltr">{CMD_SECRET}</code>
        </li>
        <li>
          {t.s3}
          <code dir="ltr">{CMD_DEPLOY}</code>
        </li>
        <li>{t.s4}</li>
        <li>
          {t.s5}
          <span className="ns-url">
            <span>{t.workerUrl}:</span>
            <code dir="ltr">{WORKER_URL}</code>
            <button type="button" className="ns-btn" onClick={() => void copyUrl()}>
              {copied ? t.copied : t.copy}
            </button>
          </span>
        </li>
        <li>{t.s6}</li>
      </ol>
    </div>
  ) : (
    officeSetup
  );

  return (
    <section className="ns-root">
      <header className="ns-head">
        <p className="ns-intro">
          {t.intro}{' '}
          <strong>
            {t.lastSync}: {counts?.last_sync ? <span dir="ltr">{when(counts.last_sync)}</span> : t.never}
          </strong>
        </p>
        <button
          type="button"
          className="ns-btn ns-btn-primary"
          disabled={refresh === 'busy'}
          onClick={() => {
            setRefresh('busy');
            // kept visible for a moment even when the answer is immediate
            void Promise.all([load(), new Promise((r) => setTimeout(r, 500))]).then(() => {
              setRefresh('done');
              setTimeout(() => setRefresh('idle'), 1500);
            });
          }}
        >
          <i
            className={refresh === 'done' ? 'fas fa-check' : 'fas fa-rotate' + (refresh === 'busy' ? ' fa-spin' : '')}
            aria-hidden="true"
          />{' '}
          <span aria-live="polite">
            {refresh === 'busy' ? t.refreshing : refresh === 'done' ? t.refreshed : t.refresh}
          </span>
        </button>
      </header>

      {error && (
        <p className="ns-warn" role="alert">
          {t.error}{' '}
          <button type="button" className="ns-btn" onClick={() => void load()}>
            {t.retry}
          </button>
        </p>
      )}
      {!data && !error && <p className="ns-empty">{t.loading}</p>}
      {/* A Worker that predates this screen answers 404: show how to set it up */}
      {!data && error && <div className="ns-panel">{setup}</div>}

      {data && (
        <>
          {!data.ready && <p className="ns-warn">{t.notReady}</p>}
          {!data.configured && <p className="ns-warn">{t.noToken}</p>}

          <div className="ns-tiles">
            <div className="ns-tile ns-tile-new">
              <b>{fresh.length ? (counts?.unreviewed ?? fresh.length) : 0}</b>
              <span>{t.newDocs}</span>
            </div>
            <div className="ns-tile">
              <b>{counts?.documents ?? 0}</b>
              <span>{t.allDocs}</span>
            </div>
            <div className="ns-tile">
              <b>{counts?.cases ?? 0}</b>
              <span>{t.cases}</span>
            </div>
            <div className="ns-tile">
              <b>{counts?.snapshots ?? 0}</b>
              <span>{t.pages}</span>
            </div>
          </div>

          <nav className="ns-tabs" role="tablist">
            {(
              [
                ['new', t.tabNew],
                ['docs', t.tabDocs],
                ['mail', t.tabMail],
                ['hearings', t.tabHearings],
                ['cases', t.tabCases],
                ['pages', t.tabPages],
                ['setup', t.tabSetup],
              ] as [Tab, string][]
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                className={'ns-tab' + (tab === id ? ' active' : '')}
                onClick={() => setTab(id)}
              >
                {label}
              </button>
            ))}
          </nav>

          <div className="ns-panel">
            {tab === 'new' && (
              <>
                {fresh.length > 0 && (
                  <div className="ns-panel-bar">
                    <button type="button" className="ns-btn" onClick={() => void setReviewed({ all: true })}>
                      {t.markAll}
                    </button>
                  </div>
                )}
                {docTable(fresh, t.emptyNew)}
              </>
            )}

            {tab === 'docs' && docTable(docs, t.emptyDocs)}
            {tab === 'mail' &&
              (isOperator ? docTable(docs.filter((d) => d.source === 'mail'), t.emptyMail) : <MailInboxScreen embedded />)}

            {tab === 'cases' &&
              ((data.cases || []).length === 0 ? (
                <p className="ns-empty">{t.emptyCases}</p>
              ) : (
                <div className="ns-table-wrap">
                  <table className="ns-table">
                    <thead>
                      <tr>
                        <th>{t.colCase}</th>
                        <th>{t.colName}</th>
                        <th>{t.colType}</th>
                        <th>{t.colSource}</th>
                        <th>{t.colLast}</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {(data.cases || []).map((c) => (
                        <tr key={c.case_number}>
                          <td dir="ltr">{c.case_number}</td>
                          <td>{c.case_name || ''}</td>
                          <td>{c.case_type || ''}</td>
                          <td>{sourceName(c.source)}</td>
                          <td dir="ltr">{when(c.last_seen_at)}</td>
                          <td className="ns-actions">
                            {c.last_seen_url && (
                              <a className="ns-btn" href={c.last_seen_url} target="_blank" rel="noopener noreferrer">
                                {t.open}
                              </a>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}

            {tab === 'hearings' &&
              ((data.hearings || []).length === 0 ? (
                <p className="ns-empty">{t.emptyHearings}</p>
              ) : (
                <div className="ns-table-wrap">
                  <table className="ns-table">
                    <thead>
                      <tr>
                        <th>{t.colDate}</th>
                        <th>{t.colTime}</th>
                        <th>{t.colCase}</th>
                        <th>{t.colName}</th>
                        <th>{t.colCourt}</th>
                        <th>{t.colKind}</th>
                        <th>{t.colJudge}</th>
                        <th>{t.colStatus}</th>
                        <th>{t.colCalendar}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(data.hearings || []).map((h) => {
                        const st = h.calendar_status || '';
                        const inCalendar = st === 'added' || st === 'exists' || st === 'updated';
                        const label =
                          st === 'added'
                            ? t.hAdded
                            : st === 'exists'
                              ? t.hExists
                              : st === 'updated'
                                ? t.hUpdated
                              : st === 'no_case'
                                ? t.hNoCase
                                : st === 'ambiguous'
                                  ? t.hAmbiguous
                                  : st === 'cancelled'
                                    ? t.hCancelled
                                    : st === 'dismissed'
                                      ? t.hDismissed
                                      : t.hPast;
                        return (
                          <tr key={h.id} className={inCalendar ? 'ns-done' : ''}>
                            <td dir="ltr">{h.hearing_date.split('-').reverse().join('.')}</td>
                            <td dir="ltr">{h.hearing_time}</td>
                            <td dir="ltr">{h.case_number}</td>
                            <td>{h.case_name || ''}</td>
                            <td>{h.court || ''}</td>
                            <td>{h.hearing_type || ''}</td>
                            <td>{h.judge || ''}</td>
                            <td>{h.status || ''}</td>
                            <td>
                              {inCalendar ? (
                                <span className="ns-filed">
                                  <i className="fas fa-check" aria-hidden="true" /> {label}
                                  {h.case_id ? <span dir="ltr"> · {h.case_id}</span> : null}
                                </span>
                              ) : (
                                <small className="ns-sub ns-why">{label}</small>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ))}

            {tab === 'pages' &&
              ((data.snapshots || []).length === 0 ? (
                <p className="ns-empty">{t.emptyPages}</p>
              ) : (
                <div className="ns-table-wrap">
                  <table className="ns-table">
                    <thead>
                      <tr>
                        <th>{t.colPage}</th>
                        <th>{t.colSource}</th>
                        <th>{t.colSent}</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(data.snapshots || []).map((s) => (
                        <tr key={s.id}>
                          <td>
                            <a href={s.url} target="_blank" rel="noopener noreferrer">
                              {s.title || s.url}
                            </a>
                          </td>
                          <td>{sourceName(s.source)}</td>
                          <td dir="ltr">{when(s.created_at)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ))}

            {tab === 'setup' && setup}
          </div>
        </>
      )}
    </section>
  );
}
