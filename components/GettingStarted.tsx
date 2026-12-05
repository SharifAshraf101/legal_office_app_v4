'use client';

import { useEffect, useState } from 'react';
import { useAppState } from '@/hooks/useAppState';
import { useWhatsAppEnabled } from '@/hooks/useIsOperatorOffice';
import { useModalStack } from '@/hooks/useModalStack';
import { getCalendarFeed } from '@/lib/calendarFeed';
import { OFFICE_IS_OPERATOR_KEY, OFFICE_ROLE_EVENT } from '@/lib/officeToken';
import { GoogleCalendarModal } from './GoogleCalendarModal';
import { NewClientModal } from './NewClientModal';
import { SettingsDrawer } from './SettingsDrawer';
import { UsefulFormsModal } from './UsefulFormsModal';
import { WhatsAppConnectModal } from './WhatsAppConnectModal';

/** Kept on the device; wiped when another office signs in (lib/storage.ts). */
const DISMISSED_KEY = 'office_getting_started_dismissed_v1';
/** The welcome message was read on this device (same rule). */
const WELCOME_KEY = 'office_welcome_seen_v1';

/** How the system is worked with, in a few lines — the welcome message. */
const GUIDE: Array<{ icon: string; he: [string, string]; ar: [string, string] }> = [
  {
    icon: 'fa-user-group',
    he: ['לקוחות ותיקים', 'פותחים לקוח, ולכל לקוח פותחים תיק. כל מה שקשור לתיק (מסמכים, דיונים, משימות ותשלומים) נרשם בתוכו.'],
    ar: ['الموكّلون والملفات', 'تفتح موكّلًا، ولكل موكّل تفتح ملفًا. كل ما يخص الملف (مستندات، جلسات، مهام ودفعات) يُسجَّل داخله.'],
  },
  {
    icon: 'fa-file-lines',
    he: ['מסמכים', 'מעלים מסמך לתיק, והמערכת מסכמת אותו ומכינה טיוטת תגובה לעיונך.'],
    ar: ['المستندات', 'ترفع مستندًا إلى الملف، فيلخّصه النظام ويُعدّ مسودة ردّ لمراجعتك.'],
  },
  {
    icon: 'fa-calendar',
    he: ['יומן ומשימות', 'דיונים ומועדים מופיעים ביומן המשרד, ולכל משימה אפשר לקבוע תאריך יעד.'],
    ar: ['التقويم والمهام', 'الجلسات والمواعيد تظهر في تقويم المكتب، ولكل مهمة يمكن تحديد تاريخ إنجاز.'],
  },
  {
    icon: 'fa-comment-dots',
    he: ['שער תקשורת עם לקוחות', 'הודעות WhatsApp מהמספר של המשרד, ובוט שעונה ללקוח על התיק שלו.'],
    ar: ['بوابة التواصل مع الموكّلين', 'رسائل WhatsApp من رقم المكتب، وبوت يجيب الموكّل عن ملفه.'],
  },
  {
    icon: 'fa-rotate',
    he: ['סנכרון נט', 'מסמכים ודיונים מנט המשפט ומנט בתי הדין, וקבצים שמגיעים בדואר אלקטרוני, מתויקים בתיק הלקוח.'],
    ar: ['تزامن النت', 'مستندات وجلسات من نت همشباط وموقع المحاكم الشرعية، وملفات تصل بالبريد الإلكتروني، تُحفظ في ملف الموكّل.'],
  },
  {
    icon: 'fa-gear',
    he: ['הגדרות', 'פרטי המשרד, השפה והעיצוב נמצאים בגלגל השיניים שבראש המסך הראשי.'],
    ar: ['الإعدادات', 'بيانات المكتب واللغة والتصميم موجودة في أيقونة الإعدادات أعلى الشاشة الرئيسية.'],
  },
];

/**
 * "First steps" for a new office: a small button on the home page that opens
 * the list of things worth setting up once — the office's details, a first
 * client, its WhatsApp number, the calendar link, its own forms. Each line
 * opens the screen where it is done and is ticked once it is.
 *
 * The first time the office enters (on a device), a welcome message opens by
 * itself: how the system is worked with, in a few lines, and a way into the
 * list. It can be opened again from the list.
 *
 * It floats over the page instead of sitting inside it: every home design is
 * laid out to fit the screen exactly, and a card inside would push it out.
 *
 * Shown only to an office the Worker has said is NOT the operator's (the answer
 * arrives with the first load — until then nothing is shown), and until the
 * office closes it or everything on it is done.
 */
export function GettingStarted({ lang }: { lang: 'he' | 'ar' }) {
  const { state } = useAppState();
  const modalStack = useModalStack();
  const waEnabled = useWhatsAppEnabled();
  const ar = lang === 'ar';

  const [isTenant, setIsTenant] = useState(false);
  const [dismissed, setDismissed] = useState(true);
  const [open, setOpen] = useState(false);
  const [calendarRead, setCalendarRead] = useState(false);
  // The welcome message: opens by itself the first time, and again from the list.
  const [welcome, setWelcome] = useState(false);

  useEffect(() => {
    const read = () => {
      try {
        setIsTenant(window.localStorage.getItem(OFFICE_IS_OPERATOR_KEY) === '0');
        setDismissed(window.localStorage.getItem(DISMISSED_KEY) === '1');
        if (
          window.localStorage.getItem(OFFICE_IS_OPERATOR_KEY) === '0' &&
          window.localStorage.getItem(WELCOME_KEY) !== '1'
        ) {
          setWelcome(true);
        }
      } catch {
        /* storage unavailable: stay hidden */
      }
    };
    read();
    window.addEventListener(OFFICE_ROLE_EVENT, read);
    return () => window.removeEventListener(OFFICE_ROLE_EVENT, read);
  }, []);

  // Whether a calendar service has read the office's link — asked only when
  // the list is opened, so the home page itself makes no extra request.
  useEffect(() => {
    if (!open) return;
    let alive = true;
    getCalendarFeed().then((f) => {
      if (alive) setCalendarRead(!!f?.lastReadAt);
    });
    return () => {
      alive = false;
    };
  }, [open]);

  if (!isTenant) return null;

  const closeWelcome = (thenList: boolean) => {
    try {
      window.localStorage.setItem(WELCOME_KEY, '1');
    } catch {
      /* not saved: it will show again next time */
    }
    setWelcome(false);
    if (thenList && !dismissed) setOpen(true);
  };

  const welcomeBox = welcome ? (
    <div
      dir="rtl"
      role="dialog"
      aria-modal="true"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        background: 'rgba(15, 23, 42, 0.55)',
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 560,
          maxHeight: '90vh',
          overflowY: 'auto',
          background: '#fff',
          borderRadius: 16,
          padding: 24,
          boxShadow: '0 25px 50px -12px rgba(0, 0, 0, 0.35)',
        }}
      >
        <b className="tw-block tw-text-xl tw-text-slate-900">
          {ar ? 'أهلًا بكم في نظام إدارة المكتب' : 'ברוכים הבאים למערכת ניהול המשרד'}
        </b>
        <p className="tw-mb-4 tw-mt-1 tw-text-sm tw-leading-6 tw-text-slate-600">
          {ar ? 'هكذا يُعمل مع النظام، في بضعة أسطر:' : 'כך עובדים עם המערכת, בכמה שורות:'}
        </p>
        <ul className="tw-m-0 tw-list-none tw-space-y-3 tw-p-0">
          {GUIDE.map((g) => (
            <li key={g.icon} className="tw-flex tw-items-start tw-gap-3">
              <i className={'fas ' + g.icon} style={{ color: '#b07d2a', fontSize: 18, flex: 'none', marginTop: 3, width: 22 }} aria-hidden />
              <span className="tw-text-sm tw-leading-6 tw-text-slate-700">
                <b className="tw-text-slate-900">{(ar ? g.ar : g.he)[0]}.</b> {(ar ? g.ar : g.he)[1]}
              </span>
            </li>
          ))}
        </ul>
        <p className="tw-mb-0 tw-mt-4 tw-text-sm tw-leading-6 tw-text-slate-600">
          {ar
            ? 'للبدء أعددنا قائمة قصيرة من "الخطوات الأولى". تجدها دائمًا في الزر أسفل الشاشة الرئيسية.'
            : 'כדי להתחיל הכנו רשימה קצרה של "צעדים ראשונים". היא נמצאת תמיד בכפתור שבתחתית המסך הראשי.'}
        </p>
        <div className="tw-mt-5 tw-flex tw-flex-wrap tw-gap-3">
          <button
            type="button"
            className="tw-rounded-full tw-px-5 tw-py-2 tw-text-sm tw-font-semibold tw-text-white"
            style={{ background: '#12305a' }}
            onClick={() => closeWelcome(true)}
          >
            {ar ? 'إلى الخطوات الأولى' : 'לצעדים הראשונים'}
          </button>
          <button
            type="button"
            className="tw-rounded-full tw-border tw-border-slate-300 tw-px-5 tw-py-2 tw-text-sm tw-text-slate-700"
            onClick={() => closeWelcome(false)}
          >
            {ar ? 'إغلاق' : 'סגירה'}
          </button>
        </div>
      </div>
    </div>
  ) : null;

  if (dismissed) return welcomeBox;

  const steps: Array<{ key: string; done: boolean; he: string; ar: string; act: () => void }> = [
    {
      key: 'office',
      done: !!(state.officeName && state.officeAddress),
      he: 'שם וכתובת המשרד',
      ar: 'اسم المكتب وعنوانه',
      act: () => modalStack.open(<SettingsDrawer />),
    },
    {
      key: 'client',
      done: state.clients.length > 0,
      he: 'הוספת לקוח ראשון',
      ar: 'إضافة أول موكّل',
      act: () => modalStack.open(<NewClientModal />),
    },
    {
      key: 'whatsapp',
      done: waEnabled,
      he: 'חיבור מספר WhatsApp של המשרד',
      ar: 'ربط رقم WhatsApp الخاص بالمكتب',
      act: () => modalStack.open(<WhatsAppConnectModal />),
    },
    {
      key: 'calendar',
      done: calendarRead,
      he: 'הצגת יומן המשרד ב-Google Calendar',
      ar: 'عرض تقويم المكتب في Google Calendar',
      act: () => modalStack.open(<GoogleCalendarModal />),
    },
    {
      key: 'forms',
      done: false,
      he: 'העלאת טפסי המשרד (הסכם שכר טרחה, ייפוי כוח)',
      ar: 'رفع نماذج المكتب (اتفاقية أتعاب، وكالة)',
      act: () => modalStack.open(<UsefulFormsModal />),
    },
  ];
  // The forms line is a pointer, not a condition: it never blocks "all done".
  const counted = steps.filter((s) => s.key !== 'forms');
  const doneCount = counted.filter((s) => s.done).length;
  if (!open && doneCount === counted.length && calendarRead) return welcomeBox;

  const dismiss = () => {
    try {
      window.localStorage.setItem(DISMISSED_KEY, '1');
    } catch {
      /* not saved: it will show again next time */
    }
    setDismissed(true);
  };

  const title = ar ? 'الخطوات الأولى' : 'צעדים ראשונים';

  return (
    <>
    {welcomeBox}
    <div
      dir="rtl"
      className="tw-fixed tw-bottom-24 tw-left-4 tw-z-40 md:tw-bottom-6 md:tw-left-6"
      style={{ maxWidth: 'calc(100vw - 32px)' }}
    >
      {open ? (
        <div className="tw-w-80 tw-max-w-full tw-rounded-2xl tw-border tw-border-slate-200 tw-bg-white tw-p-4 tw-shadow-xl">
          <div className="tw-mb-1 tw-flex tw-items-center tw-justify-between tw-gap-3">
            <b className="tw-text-base tw-text-slate-900">{title}</b>
            <button
              type="button"
              className="tw-text-sm tw-text-slate-500"
              onClick={() => setOpen(false)}
              aria-label={ar ? 'إغلاق' : 'סגירה'}
            >
              <i className="fas fa-xmark" aria-hidden />
            </button>
          </div>
          <p className="tw-mb-3 tw-text-xs tw-leading-5 tw-text-slate-500">
            {ar
              ? 'بضع خطوات لمرة واحدة لتجهيز المكتب. اضغط على السطر لفتح الشاشة المناسبة.'
              : 'כמה צעדים חד-פעמיים להכנת המשרד. לחיצה על שורה פותחת את המסך המתאים.'}
          </p>
          <ul className="tw-m-0 tw-list-none tw-space-y-1 tw-p-0">
            {steps.map((s) => (
              <li key={s.key}>
                <button
                  type="button"
                  className="tw-flex tw-w-full tw-items-center tw-gap-3 tw-rounded-xl tw-px-2 tw-py-2 tw-text-start tw-text-sm tw-text-slate-800 hover:tw-bg-slate-50"
                  onClick={s.act}
                >
                  <i
                    className={s.done ? 'fas fa-circle-check' : 'far fa-circle'}
                    style={{ color: s.done ? '#16a34a' : '#94a3b8', fontSize: 18, flex: 'none' }}
                    aria-hidden
                  />
                  <span style={s.done ? { textDecoration: 'line-through', color: '#94a3b8' } : undefined}>
                    {ar ? s.ar : s.he}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          <div className="tw-mt-3 tw-flex tw-flex-wrap tw-gap-4">
            <button type="button" className="tw-text-xs tw-text-slate-500 tw-underline" onClick={() => setWelcome(true)}>
              {ar ? 'كيف يُعمل مع النظام' : 'איך עובדים עם המערכת'}
            </button>
            <button type="button" className="tw-text-xs tw-text-slate-500 tw-underline" onClick={dismiss}>
              {ar ? 'عدم الإظهار مرة أخرى' : 'אל תציג שוב'}
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          className="tw-flex tw-items-center tw-gap-2 tw-rounded-full tw-border tw-border-slate-200 tw-bg-white tw-px-4 tw-py-2 tw-text-sm tw-font-semibold tw-text-slate-800 tw-shadow-lg"
          onClick={() => setOpen(true)}
        >
          <i className="fas fa-list-check" style={{ color: '#b07d2a' }} aria-hidden />
          <span>{title}</span>
          <span className="tw-rounded-full tw-bg-slate-100 tw-px-2 tw-py-0.5 tw-text-xs tw-text-slate-600">
            {doneCount}/{counted.length}
          </span>
        </button>
      )}
    </div>
    </>
  );
}
