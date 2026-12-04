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

/**
 * "First steps" for a new office: a small button on the home page that opens
 * the list of things worth setting up once — the office's details, a first
 * client, its WhatsApp number, the calendar link, its own forms. Each line
 * opens the screen where it is done and is ticked once it is.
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

  useEffect(() => {
    const read = () => {
      try {
        setIsTenant(window.localStorage.getItem(OFFICE_IS_OPERATOR_KEY) === '0');
        setDismissed(window.localStorage.getItem(DISMISSED_KEY) === '1');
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

  if (!isTenant || dismissed) return null;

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
  if (!open && doneCount === counted.length && calendarRead) return null;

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
          <button type="button" className="tw-mt-3 tw-text-xs tw-text-slate-500 tw-underline" onClick={dismiss}>
            {ar ? 'عدم الإظهار مرة أخرى' : 'אל תציג שוב'}
          </button>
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
  );
}
