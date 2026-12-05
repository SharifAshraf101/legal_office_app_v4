'use client';

// The screen an office must pass before it works in the system: accepting the
// terms of use and the privacy policy in force.
//
// A new office accepts on the sign-up form. This screen is for every other
// case: an office that existed before the texts did, one whose acceptance was
// not recorded, and every office after the texts change. It covers the whole
// app and cannot be closed — the choices are to accept or to sign out.
//
// Outside the app's Tailwind scope, so inline styles only.

import { useEffect, useState } from 'react';
import { signOut } from '@/lib/officeAuth';
import { clearOfficeBilling } from '@/lib/officeBilling';
import { acceptTerms, termsAccepted } from '@/lib/officeTerms';
import { clearOfficeToken } from '@/lib/officeToken';
import { clearOfficeDataFromLocalStorage, clearPendingOfficeChanges } from '@/lib/storage';
import { langDir, pick } from '@/lib/translations';
import type { Lang } from '@/types';

const navy = '#12305a';
const ink = '#16223b';
const muted = '#5b6475';

export function TermsGate({ lang }: { lang: Lang }) {
  const L = (he: string, ar: string, en: string) => pick(lang, he, ar, en);
  const [needed, setNeeded] = useState(false);
  const [agreed, setAgreed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    termsAccepted().then((answer) => {
      if (alive && answer === false) setNeeded(true);
    });
    return () => {
      alive = false;
    };
  }, []);

  if (!needed) return null;

  const accept = async () => {
    if (!agreed || busy) return;
    setBusy(true);
    setError('');
    const result = await acceptTerms();
    if (result === 'ok') {
      setNeeded(false);
      return;
    }
    if (result === 'stale') {
      // the texts were replaced since this page was loaded: show the new ones
      window.location.reload();
      return;
    }
    setBusy(false);
    setError(L('האישור לא נשמר. בדקו את החיבור לאינטרנט ונסו שוב.', 'لم يُحفظ التأكيد. تحقّقوا من الاتصال بالإنترنت وحاولوا مجددًا.', 'The acceptance was not saved. Check the internet connection and try again.'));
  };

  const leave = async () => {
    setBusy(true);
    try {
      await signOut();
    } catch {
      /* the local session is dropped below either way */
    }
    clearOfficeToken();
    clearOfficeBilling();
    clearOfficeDataFromLocalStorage();
    clearPendingOfficeChanges();
    window.location.reload();
  };

  const docLink = { color: navy, fontWeight: 800 } as const;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="terms-gate-title"
      dir={langDir(lang)}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 100000,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        background: 'rgba(15,23,42,.72)',
        backdropFilter: 'blur(6px)',
        fontFamily: 'inherit',
      }}
    >
      <div
        style={{
          width: 'min(500px, 100%)',
          maxHeight: '92dvh',
          overflowY: 'auto',
          background: '#fff',
          color: ink,
          borderRadius: 24,
          boxShadow: '0 30px 70px rgba(0,0,0,.35)',
          padding: 'clamp(20px, 5vw, 32px)',
        }}
      >
        <h2 id="terms-gate-title" style={{ margin: '0 0 10px', fontSize: 22, color: navy, textAlign: 'center' }}>
          {L('תנאי שימוש ומדיניות פרטיות', 'شروط الاستخدام وسياسة الخصوصية', 'Terms of use and privacy policy')}
        </h2>
        <p style={{ margin: '0 0 14px', fontSize: 14.5, lineHeight: 1.8, color: muted, textAlign: 'center' }}>
          {L(
            'כדי לעבוד במערכת יש לקרוא ולאשר את תנאי השימוש ואת מדיניות הפרטיות.',
            'للعمل في النظام يجب قراءة شروط الاستخدام وسياسة الخصوصية والموافقة عليهما.',
            'To work in the system, you must read and accept the terms of use and the privacy policy.',
          )}
        </p>

        <ul style={{ margin: '0 0 16px', padding: '14px 16px', paddingInlineStart: 34, background: '#f7f4ec', borderRadius: 16, fontSize: 14, lineHeight: 1.85 }}>
          <li>{L('השימוש כרוך בדמי מנוי. בלא תשלום החשבון עובר למצב צפייה בלבד, והמידע נשמר.', 'الاستخدام مقابل رسوم اشتراك. دون الدفع ينتقل الحساب إلى وضع العرض فقط، وتبقى المعلومات محفوظة.', 'Use of the system is subject to a subscription fee. Without payment the account switches to view-only mode, and the information is kept.')}</li>
          <li>{L('השימוש בבינה המלאכותית נמדד, ועשויה לחול עליו מכסה חודשית.', 'استخدام الذكاء الاصطناعي يُقاس، وقد تُطبَّق عليه حصة شهرية.', 'Use of the artificial intelligence is measured, and a monthly quota may apply to it.')}</li>
          <li>{L('תוצרי הבינה המלאכותית והמועדים שהמערכת מציגה הם כלי עזר. האחריות המקצועית נשארת של עורך הדין.', 'مخرجات الذكاء الاصطناعي والمواعيد التي يعرضها النظام وسائل مساعدة. المسؤولية المهنية تبقى على المحامي.', 'The output of the artificial intelligence and the dates the system shows are aids. Professional responsibility remains with the lawyer.')}</li>
          <li>{L('המידע נשמר אצל ספקי ענן מחוץ לישראל ומעובד עבור המשרד בלבד.', 'تُحفظ المعلومات لدى مزوّدي خدمات سحابية خارج إسرائيل وتُعالَج لصالح المكتب فقط.', 'The information is stored with cloud providers outside Israel and is processed for the office only.')}</li>
        </ul>

        <p style={{ margin: '0 0 14px', fontSize: 14.5, textAlign: 'center' }}>
          <a href={lang === 'ar' ? '/terms/?lang=ar' : '/terms/'} target="_blank" rel="noopener" style={docLink}>
            {L('תנאי השימוש', 'شروط الاستخدام', 'Terms of use')}
          </a>
          {' · '}
          <a href={lang === 'ar' ? '/privacy/?lang=ar' : '/privacy/'} target="_blank" rel="noopener" style={docLink}>
            {L('מדיניות הפרטיות', 'سياسة الخصوصية', 'Privacy policy')}
          </a>
        </p>
        {lang === 'ar' && (
          <p style={{ margin: '0 0 14px', fontSize: 12.5, color: muted, textAlign: 'center' }}>
            النص الملزِم للمستندين هو النص العبري.
          </p>
        )}
        {lang === 'en' && (
          <p style={{ margin: '0 0 14px', fontSize: 12.5, color: muted, textAlign: 'center' }}>
            The documents are available in Hebrew (the binding text) and in Arabic.
          </p>
        )}

        <label style={{ display: 'flex', alignItems: 'flex-start', gap: 10, fontSize: 14.5, lineHeight: 1.7, fontWeight: 700, cursor: 'pointer', marginBottom: 16 }}>
          <input
            type="checkbox"
            checked={agreed}
            onChange={(e) => setAgreed(e.target.checked)}
            style={{ width: 20, height: 20, marginTop: 3, flex: '0 0 auto' }}
          />
          <span>
            {L(
              'קראתי את תנאי השימוש ואת מדיניות הפרטיות, ואני מאשר/ת אותם בשם המשרד.',
              'قرأتُ شروط الاستخدام وسياسة الخصوصية، وأوافق عليهما باسم المكتب.',
              'I have read the terms of use and the privacy policy, and I accept them on behalf of the office.',
            )}
          </span>
        </label>

        {error && (
          <div role="alert" style={{ background: '#fff0f3', color: '#be123c', border: '1px solid #fecdd3', borderRadius: 12, padding: '10px 12px', fontSize: 13.5, fontWeight: 700, textAlign: 'center', marginBottom: 12 }}>
            {error}
          </div>
        )}

        <button
          type="button"
          onClick={accept}
          disabled={!agreed || busy}
          style={{
            display: 'block',
            width: '100%',
            padding: '14px 16px',
            borderRadius: 999,
            border: 0,
            background: navy,
            color: '#fff',
            fontWeight: 800,
            fontSize: 15.5,
            fontFamily: 'inherit',
            cursor: !agreed || busy ? 'default' : 'pointer',
            opacity: !agreed || busy ? 0.5 : 1,
          }}
        >
          {busy ? L('רגע…', 'لحظة…', 'One moment…') : L('אישור וכניסה למערכת', 'موافقة ودخول إلى النظام', 'Accept and enter the system')}
        </button>
        <button
          type="button"
          onClick={leave}
          disabled={busy}
          style={{
            display: 'block',
            width: '100%',
            marginTop: 10,
            padding: '10px 16px',
            border: 0,
            background: 'transparent',
            color: muted,
            fontWeight: 700,
            fontSize: 14,
            fontFamily: 'inherit',
            cursor: 'pointer',
            textDecoration: 'underline',
          }}
        >
          {L('איני מאשר/ת – התנתקות', 'لا أوافق – تسجيل الخروج', 'I do not accept – sign out')}
        </button>
      </div>
    </div>
  );
}
