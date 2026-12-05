'use client';

import { useEffect, useState } from 'react';
import type React from 'react';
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

// Plain styles, not Tailwind classes: Tailwind is generated in this app only
// for the screens under `.modern-portal-root` (tailwind.config.ts), and the
// home page is not one of them — a Tailwind class here styles nothing.
const SLATE_900 = '#0f172a';
const SLATE_800 = '#1e293b';
const SLATE_700 = '#334155';
const SLATE_600 = '#475569';
const SLATE_500 = '#64748b';
const SHADOW = '0 20px 25px -5px rgba(0, 0, 0, 0.18), 0 8px 10px -6px rgba(0, 0, 0, 0.12)';
const PLAIN: React.CSSProperties = { border: 'none', background: 'none', cursor: 'pointer', fontFamily: 'inherit', margin: 0 };
const LINK: React.CSSProperties = { ...PLAIN, padding: 0, fontSize: 12, color: SLATE_500, textDecoration: 'underline' };
/** The button floats above the phone's bottom bar, and lower on a wide screen. */
const FLOAT_CSS =
  '.getting-started-float{position:fixed;bottom:96px;left:16px;z-index:900;max-width:calc(100vw - 32px)}' +
  '@media (min-width:768px){.getting-started-float{bottom:24px;left:24px}}' +
  '.getting-started-step:hover{background:#f8fafc !important}';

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
        <b style={{ display: 'block', fontSize: 20, lineHeight: '28px', color: SLATE_900 }}>
          {ar ? 'أهلًا بكم في نظام إدارة المكتب' : 'ברוכים הבאים למערכת ניהול המשרד'}
        </b>
        <p style={{ margin: '4px 0 16px', fontSize: 14, lineHeight: '24px', color: SLATE_600 }}>
          {ar ? 'هكذا يُعمل مع النظام، في بضعة أسطر:' : 'כך עובדים עם המערכת, בכמה שורות:'}
        </p>
        <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: 12 }}>
          {GUIDE.map((g) => (
            <li key={g.icon} style={{ display: 'flex', alignItems: 'flex-start', gap: 12 }}>
              <i className={'fas ' + g.icon} style={{ color: '#b07d2a', fontSize: 18, flex: 'none', marginTop: 3, width: 22 }} aria-hidden />
              <span style={{ fontSize: 14, lineHeight: '24px', color: SLATE_700 }}>
                <b style={{ color: SLATE_900 }}>{(ar ? g.ar : g.he)[0]}.</b> {(ar ? g.ar : g.he)[1]}
              </span>
            </li>
          ))}
        </ul>
        <p style={{ margin: '16px 0 0', fontSize: 14, lineHeight: '24px', color: SLATE_600 }}>
          {ar
            ? 'للبدء أعددنا قائمة قصيرة من "الخطوات الأولى". تجدها دائمًا في الزر أسفل الشاشة الرئيسية.'
            : 'כדי להתחיל הכנו רשימה קצרה של "צעדים ראשונים". היא נמצאת תמיד בכפתור שבתחתית המסך הראשי.'}
        </p>
        <div style={{ marginTop: 20, display: 'flex', flexWrap: 'wrap', gap: 12 }}>
          <button
            type="button"
            style={{ ...PLAIN, borderRadius: 999, padding: '8px 20px', fontSize: 14, fontWeight: 600, color: '#fff', background: '#12305a' }}
            onClick={() => closeWelcome(true)}
          >
            {ar ? 'إلى الخطوات الأولى' : 'לצעדים הראשונים'}
          </button>
          <button
            type="button"
            style={{ ...PLAIN, borderRadius: 999, border: '1px solid #cbd5e1', padding: '8px 20px', fontSize: 14, color: SLATE_700, background: '#fff' }}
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
    <style>{FLOAT_CSS}</style>
    <div dir="rtl" className="getting-started-float">
      {open ? (
        <div style={{ width: 320, maxWidth: '100%', borderRadius: 16, border: '1px solid #e2e8f0', background: '#fff', padding: 16, boxShadow: SHADOW }}>
          <div style={{ marginBottom: 4, display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
            <b style={{ fontSize: 16, color: SLATE_900 }}>{title}</b>
            <button
              type="button"
              style={{ ...PLAIN, fontSize: 14, color: SLATE_500, padding: 4 }}
              onClick={() => setOpen(false)}
              aria-label={ar ? 'إغلاق' : 'סגירה'}
            >
              <i className="fas fa-xmark" aria-hidden />
            </button>
          </div>
          <p style={{ margin: '0 0 12px', fontSize: 12, lineHeight: '20px', color: SLATE_500 }}>
            {ar
              ? 'بضع خطوات لمرة واحدة لتجهيز المكتب. اضغط على السطر لفتح الشاشة المناسبة.'
              : 'כמה צעדים חד-פעמיים להכנת המשרד. לחיצה על שורה פותחת את המסך המתאים.'}
          </p>
          <ul style={{ margin: 0, padding: 0, listStyle: 'none', display: 'grid', gap: 4 }}>
            {steps.map((s) => (
              <li key={s.key}>
                <button
                  type="button"
                  className="getting-started-step"
                  style={{ ...PLAIN, display: 'flex', width: '100%', alignItems: 'center', gap: 12, borderRadius: 12, padding: 8, textAlign: 'start', fontSize: 14, color: SLATE_800 }}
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
          <div style={{ marginTop: 12, display: 'flex', flexWrap: 'wrap', gap: 16 }}>
            <button type="button" style={LINK} onClick={() => setWelcome(true)}>
              {ar ? 'كيف يُعمل مع النظام' : 'איך עובדים עם המערכת'}
            </button>
            <button type="button" style={LINK} onClick={dismiss}>
              {ar ? 'عدم الإظهار مرة أخرى' : 'אל תציג שוב'}
            </button>
          </div>
        </div>
      ) : (
        <button
          type="button"
          style={{ ...PLAIN, display: 'flex', alignItems: 'center', gap: 8, borderRadius: 999, border: '1px solid #e2e8f0', background: '#fff', padding: '8px 16px', fontSize: 14, fontWeight: 600, color: SLATE_800, boxShadow: SHADOW }}
          onClick={() => setOpen(true)}
        >
          <i className="fas fa-list-check" style={{ color: '#b07d2a' }} aria-hidden />
          <span>{title}</span>
          <span style={{ borderRadius: 999, background: '#f1f5f9', padding: '2px 8px', fontSize: 12, color: SLATE_600 }}>
            {doneCount}/{counted.length}
          </span>
        </button>
      )}
    </div>
    </>
  );
}
