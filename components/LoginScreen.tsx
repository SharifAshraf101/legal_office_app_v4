'use client';

// Office login / signup gate. Shown after the language screen when there is no
// active session. Talks to the Worker's Better Auth endpoints via lib/officeAuth
// (bearer tokens). Sign-in resolves an existing office; sign-up creates a new
// office that gets access at once (a 3-day trial) and enters the app. Only if
// the Worker couldn't set the office up does it show the waiting state, and the
// operator approves it by hand.

import { useEffect, useState, type FormEvent } from 'react';
import { EMAIL_VERIFICATION_ON, requestPasswordReset, sendVerificationEmail, signIn, signUp } from '@/lib/officeAuth';
import { hasAdminToken, officeAuthHeader } from '@/lib/officeToken';
import { ROBOT_CHECK_HEADER, ROBOT_CHECK_SITE_KEY, RobotCheck } from './RobotCheck';
import { acceptTerms } from '@/lib/officeTerms';
import { langDir, pick } from '@/lib/translations';
import type { Lang } from '@/types';

interface LoginScreenProps {
  lang: Lang;
  /** Called after a successful SIGN-IN (an existing office session). */
  onAuthed: () => void;
}

const STRINGS = {
  he: {
    signInTitle: 'התחברות למשרד',
    signUpTitle: 'פתיחת חשבון משרד',
    subtitle: 'מערכת ניהול משרד עורכי דין',
    email: 'דוא״ל',
    password: 'סיסמה',
    officeName: 'שם המשרד',
    signIn: 'התחברות',
    signUp: 'יצירת חשבון',
    toSignUp: 'אין לך חשבון? פתיחת משרד חדש',
    toSignIn: 'כבר יש חשבון? התחברות',
    working: 'רגע…',
    noAccessTitle: 'אין עדיין גישה למשרד',
    noAccessBody:
      'ההתחברות הצליחה, אך המשרד ממתין לאישור מנהל המערכת או שהגישה אליו הושעתה. לבירור נא לפנות למנהל המערכת.',
    pendingTitle: 'החשבון נוצר בהצלחה',
    pendingBody:
      'המשרד שלך ממתין לאישור מנהל המערכת. עם האישור תקבל גישה מלאה עם ההתחברות הבאה.',
    backToSignIn: 'חזרה להתחברות',
    errGeneric: 'אירעה שגיאה. בדוק את הפרטים ונסה שוב.',
    minPass: 'הסיסמה חייבת להכיל לפחות 8 תווים.',
    showPass: 'הצג סיסמה',
    hidePass: 'הסתר סיסמה',
    adminLink: 'ניהול מערכת',
    emailPh: 'name@office.com',
  },
  ar: {
    signInTitle: 'تسجيل الدخول للمكتب',
    signUpTitle: 'إنشاء حساب مكتب',
    subtitle: 'نظام إدارة مكتب المحاماة',
    email: 'البريد الإلكتروني',
    password: 'كلمة المرور',
    officeName: 'اسم المكتب',
    signIn: 'تسجيل الدخول',
    signUp: 'إنشاء حساب',
    toSignUp: 'ليس لديك حساب؟ افتح مكتباً جديداً',
    toSignIn: 'لديك حساب؟ سجّل الدخول',
    working: 'لحظة…',
    noAccessTitle: 'لا يوجد وصول إلى المكتب بعد',
    noAccessBody:
      'تم تسجيل الدخول، لكن المكتب بانتظار موافقة مدير النظام أو أنّ الوصول إليه معلَّق. للاستفسار يُرجى التواصل مع مدير النظام.',
    pendingTitle: 'تم إنشاء الحساب',
    pendingBody:
      'مكتبك بانتظار موافقة مدير النظام. عند الموافقة ستحصل على وصول كامل في تسجيل الدخول التالي.',
    backToSignIn: 'العودة لتسجيل الدخول',
    errGeneric: 'حدث خطأ. تحقق من البيانات وحاول مجدداً.',
    minPass: 'يجب أن تتكون كلمة المرور من 8 أحرف على الأقل.',
    showPass: 'إظهار كلمة المرور',
    hidePass: 'إخفاء كلمة المرور',
    adminLink: 'إدارة النظام',
    emailPh: 'name@office.com',
  },
  en: {
    signInTitle: 'Sign in to the office',
    signUpTitle: 'Open an office account',
    subtitle: 'Law office management system',
    email: 'E-mail',
    password: 'Password',
    officeName: 'Office name',
    signIn: 'Sign in',
    signUp: 'Create account',
    toSignUp: 'No account yet? Open a new office',
    toSignIn: 'Already have an account? Sign in',
    working: 'One moment…',
    noAccessTitle: 'No access to the office yet',
    noAccessBody:
      'You are signed in, but the office is waiting for the system administrator\'s approval, or its access has been suspended. Please contact the system administrator.',
    pendingTitle: 'The account was created',
    pendingBody:
      'Your office is waiting for the system administrator\'s approval. Once approved, you will have full access the next time you sign in.',
    backToSignIn: 'Back to sign-in',
    errGeneric: 'Something went wrong. Check the details and try again.',
    minPass: 'The password must be at least 8 characters long.',
    showPass: 'Show password',
    hidePass: 'Hide password',
    adminLink: 'System administration',
    emailPh: 'name@office.com',
  },
} as const;

export function LoginScreen({ lang, onAuthed }: LoginScreenProps) {
  const t = STRINGS[lang] || STRINGS.he;
  const [mode, setMode] = useState<'signin' | 'signup' | 'forgot'>('signin');
  const L = (he: string, ar: string, en: string) => pick(lang, he, ar, en);
  // A message that takes the form's place: "a link was sent", and the like.
  const [notice, setNotice] = useState<{ title: string; body: string; warn?: string } | null>(null);
  const [resent, setResent] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [officeName, setOfficeName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [pending, setPending] = useState(false);
  // Signed in, but the office has no data access (pending or suspended).
  const [noAccess, setNoAccess] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  // The "not a robot" token for opening an office, and a counter that asks
  // for a new one (a token is good for one request).
  const [robotToken, setRobotToken] = useState('');
  const [robotRound, setRobotRound] = useState(0);
  // Opening an office: the terms of use and the privacy policy were accepted.
  const [agreed, setAgreed] = useState(false);
  // The admin link is shown ONLY on the operator's own device (where the admin
  // token was stored). Every other office never sees it.
  const [isAdmin, setIsAdmin] = useState(false);
  useEffect(() => {
    setIsAdmin(hasAdminToken());
  }, []);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (mode !== 'forgot' && password.length < 8) {
      setError(t.minPass);
      return;
    }
    setBusy(true);
    try {
      if (mode === 'forgot') {
        const res = await requestPasswordReset({ email: email.trim() });
        // Only "too many requests" is told apart: whether the address is
        // registered is never said, to this screen or to anyone asking.
        if (res.error && res.error.status === 429) {
          setError(res.error.message || t.errGeneric);
          return;
        }
        setNotice({
          title: L('בדקו את תיבת הדואר', 'تحقّقوا من صندوق البريد', 'Check your inbox'),
          body: L(
            `אם הכתובת ${email.trim()} רשומה במערכת, נשלח אליה עכשיו קישור לקביעת סיסמה חדשה. הקישור תקף לשעה. אם ההודעה לא הגיעה תוך כמה דקות, בדקו בתיקיית הספאם.`,
            `إذا كان العنوان ${email.trim()} مسجّلًا في النظام، أُرسل إليه الآن رابط لتعيين كلمة مرور جديدة. الرابط صالح لساعة. إن لم تصل الرسالة خلال دقائق، تحقّقوا من مجلد الرسائل غير المرغوب فيها.`,
            `If the address ${email.trim()} is registered in the system, a link to set a new password has just been sent to it. The link is valid for one hour. If the message has not arrived within a few minutes, check the spam folder.`,
          ),
          // Outlook's mailboxes put a new sender's mail in Junk, where its
          // links are switched off until the message is moved out.
          warn: /@(outlook|hotmail|live|msn|windowslive)\./i.test(email.trim())
            ? L(
                'שימו לב: בתיבות Outlook ו-Hotmail ההודעה מגיעה בדרך כלל לתיקיית "דואר זבל" (Junk Email). פתחו אותה שם, סמנו אותה כ"לא דואר זבל" (Not Junk) כדי שתעבור לתיבה הראשית, ורק אז לחצו על הקישור — בתיקיית דואר הזבל הקישור אינו פעיל.',
                'تنبيه: في صناديق Outlook و Hotmail تصل الرسالة غالبًا إلى مجلد "البريد غير الهام" (Junk Email). افتحوها هناك، وعلّموها كـ"ليست بريدًا غير هام" (Not Junk) لتنتقل إلى الوارد، وبعدها فقط اضغطوا على الرابط — في مجلد البريد غير الهام الرابط معطَّل.',
                'Please note: in Outlook and Hotmail mailboxes the message usually lands in the "Junk Email" folder. Open it there, mark it as "Not Junk" so that it moves to the inbox, and only then click the link — in the Junk Email folder the link is switched off.',
              )
            : undefined,
        });
        return;
      }
      if (mode === 'signin') {
        const res = await signIn.email({ email: email.trim(), password });
        if (res.error) {
          setError(res.error.message || t.errGeneric);
          return;
        }
        // An office whose setup did not complete is signed in but has no data
        // access yet: say so, instead of opening an empty app. Only a clear
        // refusal counts — a network failure must not look like "pending".
        const probe = await fetch(
          (process.env.NEXT_PUBLIC_WORKER_URL || '') + '/api/load',
          { headers: officeAuthHeader(), cache: 'no-store' },
        ).catch(() => null);
        if (probe && probe.status === 401) {
          setNoAccess(true);
          setPending(true);
          return;
        }
        onAuthed();
      } else {
        if (!agreed) {
          setError(
            L(
              'כדי לפתוח חשבון יש לאשר את תנאי השימוש ואת מדיניות הפרטיות.',
              'لفتح حساب يجب الموافقة على شروط الاستخدام وسياسة الخصوصية.',
              'To open an account, you must accept the terms of use and the privacy policy.',
            ),
          );
          return;
        }
        if (ROBOT_CHECK_SITE_KEY && !robotToken) {
          setError(
            lang === 'ar'
              ? 'فحص الأمان لم يكتمل بعد. انتظر لحظة وحاول مجدداً.'
              : lang === 'en'
                ? 'The security check has not finished yet. Wait a moment and try again.'
                : 'בדיקת האבטחה עוד לא הסתיימה. המתינו רגע ונסו שוב.',
          );
          return;
        }
        const res = await signUp.email(
          {
            email: email.trim(),
            password,
            name: officeName.trim() || email.trim().split('@')[0],
          },
          robotToken ? { headers: { [ROBOT_CHECK_HEADER]: robotToken } } : undefined,
        );
        if (res.error) {
          setError(res.error.message || t.errGeneric);
          // the token was spent on this request: a new one for the next try
          setRobotRound((n) => n + 1);
          return;
        }
        // The acceptance ticked on this form is recorded for the new account.
        // If recording fails, the app asks again on entry (TermsGate).
        await acceptTerms();
        // The office normally has access straight away (3-day trial). Ask the
        // Worker: data access -> enter the app; refused -> it is still pending.
        const probe = await fetch(
          (process.env.NEXT_PUBLIC_WORKER_URL || '') + '/api/load',
          { headers: officeAuthHeader(), cache: 'no-store' },
        ).catch(() => null);
        if (probe?.ok) {
          onAuthed();
        } else {
          setPending(true); // created, but awaiting approval — don't enter the app
        }
      }
    } catch {
      setError(t.errGeneric);
    } finally {
      setBusy(false);
    }
  };

  const field: React.CSSProperties = {
    width: '100%',
    boxSizing: 'border-box',
    padding: '13px 15px',
    fontSize: 15,
    borderRadius: 14,
    border: '1px solid var(--line)',
    background: 'var(--surface)',
    color: 'var(--text)',
    outline: 'none',
    fontFamily: 'inherit',
  };
  const label: React.CSSProperties = {
    display: 'block',
    fontSize: 13,
    fontWeight: 800,
    color: 'var(--muted)',
    margin: '0 0 6px 2px',
  };
  const eyeBtn: React.CSSProperties = {
    position: 'absolute',
    top: '50%',
    right: 10,
    transform: 'translateY(-50%)',
    display: 'grid',
    placeItems: 'center',
    background: 'none',
    border: 0,
    padding: 6,
    margin: 0,
    cursor: 'pointer',
    color: 'var(--muted)',
    fontSize: 15,
    lineHeight: 1,
  };

  return (
    <div
      dir={langDir(lang)}
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 1000,
        display: 'grid',
        placeItems: 'center',
        padding: 22,
        background:
          'radial-gradient(1100px 700px at 82% 8%, var(--surface) 0%, var(--bg) 55%, var(--bg-2, var(--bg)) 100%)',
        overflowY: 'auto',
      }}
    >
      <div
        style={{
          width: 'min(440px, 100%)',
          background: 'var(--surface)',
          border: '1px solid var(--line)',
          borderRadius: 26,
          boxShadow: 'var(--shadow, 0 24px 60px rgba(15,23,42,.18))',
          padding: 'clamp(22px, 5vw, 36px)',
          textAlign: 'center',
        }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/icons/app-icon-512.png?v=3"
          alt=""
          aria-hidden="true"
          width={78}
          height={78}
          style={{
            display: 'block',
            width: 78,
            height: 78,
            borderRadius: 20,
            margin: '0 auto 16px',
            objectFit: 'contain',
            boxShadow: '0 14px 28px rgba(15,23,42,.14)',
          }}
        />

        {pending || notice ? (
          <>
            <h1 style={{ margin: '0 0 10px', fontSize: 23, letterSpacing: '-.02em', color: 'var(--text)' }}>
              {notice ? notice.title : noAccess ? t.noAccessTitle : t.pendingTitle}
            </h1>
            <p style={{ margin: '0 0 22px', color: 'var(--muted)', fontSize: 14.5, lineHeight: 1.6 }}>
              {notice
                ? notice.body
                : EMAIL_VERIFICATION_ON
                  ? L(
                      `שלחנו קישור אימות לכתובת ${email.trim()}. לחיצה על הקישור מפעילה את המשרד. אם ההודעה לא הגיעה תוך כמה דקות, בדקו בתיקיית הספאם. אם כבר אימתתם והמשרד עדיין לא נפתח, הוא ממתין לאישור מנהל המערכת.`,
                      `أرسلنا رابط تأكيد إلى العنوان ${email.trim()}. الضغط على الرابط يفعّل المكتب. إن لم تصل الرسالة خلال دقائق، تحقّقوا من مجلد الرسائل غير المرغوب فيها. إذا أكّدتم العنوان ولم يُفتح المكتب بعد، فهو بانتظار موافقة مدير النظام.`,
                      `We sent a confirmation link to ${email.trim()}. Clicking the link activates the office. If the message has not arrived within a few minutes, check the spam folder. If you have already confirmed and the office still has not opened, it is waiting for the system administrator's approval.`,
                    )
                  : noAccess
                    ? t.noAccessBody
                    : t.pendingBody}
            </p>
            {notice?.warn && (
              <div
                role="note"
                style={{
                  margin: '0 0 22px',
                  background: '#fff7e6',
                  border: '1px solid #f5c26b',
                  color: '#7a4a00',
                  borderRadius: 12,
                  padding: '12px 14px',
                  fontSize: 14,
                  fontWeight: 700,
                  lineHeight: 1.7,
                  textAlign: 'start',
                }}
              >
                {notice.warn}
              </div>
            )}
            {!notice && EMAIL_VERIFICATION_ON && email.trim() && (
              <button
                type="button"
                disabled={resent}
                onClick={async () => {
                  setResent(true);
                  await sendVerificationEmail({ email: email.trim() }).catch(() => null);
                }}
                style={{
                  width: '100%',
                  marginBottom: 10,
                  padding: '13px 16px',
                  borderRadius: 999,
                  border: 0,
                  background: 'linear-gradient(135deg, var(--primary), #6c8dff)',
                  color: '#fff',
                  fontWeight: 850,
                  fontSize: 15,
                  cursor: resent ? 'default' : 'pointer',
                  opacity: resent ? 0.7 : 1,
                }}
              >
                {resent ? L('הקישור נשלח שוב', 'أُرسل الرابط مجددًا', 'The link was sent again') : L('שליחת הקישור שוב', 'إرسال الرابط مجددًا', 'Send the link again')}
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                setNotice(null);
                setResent(false);
                setPending(false);
                setNoAccess(false);
                setMode('signin');
                setPassword('');
              }}
              style={{
                width: '100%',
                padding: '13px 16px',
                borderRadius: 999,
                border: '1px solid var(--line)',
                background: 'var(--surface-2, var(--surface))',
                color: 'var(--text)',
                fontWeight: 850,
                fontSize: 15,
                cursor: 'pointer',
              }}
            >
              {t.backToSignIn}
            </button>
          </>
        ) : (
          <>
            <h1 style={{ margin: '0 0 4px', fontSize: 24, letterSpacing: '-.03em', color: 'var(--text)' }}>
              {mode === 'forgot' ? L('איפוס סיסמה', 'إعادة تعيين كلمة المرور', 'Reset password') : mode === 'signin' ? t.signInTitle : t.signUpTitle}
            </h1>
            <p style={{ margin: '0 0 22px', color: 'var(--muted)', fontSize: 13.5 }}>
              {mode === 'forgot'
                ? L('הקלידו את כתובת הדוא״ל של החשבון, ונשלח אליה קישור לקביעת סיסמה חדשה.', 'اكتبوا عنوان البريد الإلكتروني للحساب، وسنرسل إليه رابطًا لتعيين كلمة مرور جديدة.', 'Type the account\'s e-mail address, and we will send it a link to set a new password.')
                : t.subtitle}
            </p>

            <form onSubmit={submit} style={{ display: 'grid', gap: 14, textAlign: 'start' }}>
              {mode === 'signup' && (
                <div>
                  <label style={label} htmlFor="office-name">{t.officeName}</label>
                  <input
                    id="office-name"
                    type="text"
                    autoComplete="organization"
                    value={officeName}
                    onChange={(e) => setOfficeName(e.target.value)}
                    style={field}
                  />
                </div>
              )}
              <div>
                <label style={label} htmlFor="office-email">{t.email}</label>
                <input
                  id="office-email"
                  type="email"
                  required
                  dir="ltr"
                  autoComplete="email"
                  placeholder={t.emailPh}
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  style={{ ...field, textAlign: 'left' }}
                />
              </div>
              {mode !== 'forgot' && (
              <div>
                <label style={label} htmlFor="office-password">{t.password}</label>
                <div style={{ position: 'relative' }}>
                  <input
                    id="office-password"
                    type={showPassword ? 'text' : 'password'}
                    required
                    dir="ltr"
                    autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    style={{ ...field, textAlign: 'left', paddingInlineEnd: 42 }}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((v) => !v)}
                    aria-label={showPassword ? t.hidePass : t.showPass}
                    title={showPassword ? t.hidePass : t.showPass}
                    style={eyeBtn}
                  >
                    <i className={showPassword ? 'fas fa-eye-slash' : 'fas fa-eye'} />
                  </button>
                </div>
                {mode === 'signin' && (
                  <button
                    type="button"
                    onClick={() => {
                      setMode('forgot');
                      setError('');
                    }}
                    style={{
                      marginTop: 8,
                      padding: 0,
                      background: 'none',
                      border: 0,
                      color: 'var(--primary)',
                      fontWeight: 700,
                      fontSize: 13,
                      cursor: 'pointer',
                    }}
                  >
                    {L('שכחתי סיסמה', 'نسيت كلمة المرور', 'Forgot my password')}
                  </button>
                )}
              </div>
              )}

              {error && (
                <div
                  role="alert"
                  style={{
                    background: 'var(--rose, #fff0f3)',
                    color: '#be123c',
                    border: '1px solid #fecdd3',
                    borderRadius: 12,
                    padding: '10px 12px',
                    fontSize: 13.5,
                    fontWeight: 700,
                    textAlign: 'center',
                  }}
                >
                  {error}
                </div>
              )}

              {mode === 'signup' && (
                <label
                  style={{
                    display: 'flex',
                    alignItems: 'flex-start',
                    gap: 10,
                    fontSize: 13.5,
                    lineHeight: 1.7,
                    color: 'var(--text)',
                    cursor: 'pointer',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={agreed}
                    onChange={(e) => setAgreed(e.target.checked)}
                    style={{ width: 18, height: 18, marginTop: 3, flex: '0 0 auto' }}
                  />
                  <span>
                    {L('קראתי ואני מאשר/ת בשם המשרד את ', 'قرأتُ وأوافق باسم المكتب على ', 'I have read and accept, on behalf of the office, the ')}
                    <a href={lang === 'ar' ? '/terms/?lang=ar' : '/terms/'} target="_blank" rel="noopener" style={{ color: 'var(--primary)', fontWeight: 800 }}>
                      {L('תנאי השימוש', 'شروط الاستخدام', 'terms of use')}
                    </a>
                    {L(' ואת ', ' وعلى ', ' and the ')}
                    <a href={lang === 'ar' ? '/privacy/?lang=ar' : '/privacy/'} target="_blank" rel="noopener" style={{ color: 'var(--primary)', fontWeight: 800 }}>
                      {L('מדיניות הפרטיות', 'سياسة الخصوصية', 'privacy policy')}
                    </a>
                    .
                    {lang === 'en' && ' The documents are available in Hebrew (the binding text) and in Arabic.'}
                  </span>
                </label>
              )}

              {mode === 'signup' && (
                <RobotCheck lang={lang} round={robotRound} onToken={setRobotToken} />
              )}

              <button
                type="submit"
                disabled={busy}
                style={{
                  width: '100%',
                  padding: '14px 16px',
                  borderRadius: 999,
                  border: 0,
                  background: 'linear-gradient(135deg, var(--primary), #6c8dff)',
                  color: '#fff',
                  fontWeight: 850,
                  fontSize: 15.5,
                  cursor: busy ? 'default' : 'pointer',
                  opacity: busy ? 0.7 : 1,
                  boxShadow: '0 12px 24px rgba(79,124,255,.24)',
                  marginTop: 2,
                }}
              >
                {busy
                  ? t.working
                  : mode === 'forgot'
                    ? L('שליחת קישור לאיפוס', 'إرسال رابط إعادة التعيين', 'Send reset link')
                    : mode === 'signin'
                      ? t.signIn
                      : t.signUp}
              </button>
            </form>

            <button
              type="button"
              onClick={() => {
                setMode(mode === 'signin' ? 'signup' : 'signin');
                setError('');
              }}
              style={{
                marginTop: 18,
                background: 'none',
                border: 0,
                color: 'var(--primary)',
                fontWeight: 800,
                fontSize: 13.5,
                cursor: 'pointer',
              }}
            >
              {mode === 'forgot' ? t.backToSignIn : mode === 'signin' ? t.toSignUp : t.toSignIn}
            </button>

            {/* Discreet operator entry to the standalone admin console — shown
                ONLY on the operator's own device (gated on the stored admin
                token), so other offices never see it. */}
            {isAdmin && (
              <div
                style={{
                  marginTop: 20,
                  paddingTop: 14,
                  borderTop: '1px solid var(--line)',
                }}
              >
                <a
                  href="/admin"
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    color: 'var(--muted)',
                    fontSize: 12,
                    fontWeight: 700,
                    textDecoration: 'none',
                    opacity: 0.7,
                  }}
                >
                  <i className="fas fa-user-shield" />
                  {t.adminLink}
                </a>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
