'use client';

// The page the links in the system's own mail lead to (worker/src/mailer.ts):
//   /account/?reset=<key>   set a new password ("forgot my password")
//   /account/?verify=<key>  confirm the address a new office registered with
// No login: the key in the link is the authorization, and the Worker checks
// it. Standalone — it shares nothing with the office app's screens, so it uses
// inline styles only.

import { useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import { resetPassword, verifyEmail } from '@/lib/officeAuth';

const navy = '#12305a';
const ink = '#16223b';
const muted = '#5b6475';

const card: CSSProperties = {
  width: 'min(440px, 100%)',
  background: '#fff',
  border: '1px solid #e8e2d4',
  borderRadius: 26,
  boxShadow: '0 24px 60px rgba(15,23,42,.14)',
  padding: 'clamp(22px, 5vw, 36px)',
  textAlign: 'center',
};
const field: CSSProperties = {
  width: '100%',
  boxSizing: 'border-box',
  padding: '13px 14px',
  borderRadius: 14,
  border: '1px solid #d9d2c0',
  background: '#fffaf0',
  fontSize: 16,
  color: ink,
  textAlign: 'left',
};
const button: CSSProperties = {
  display: 'block',
  width: '100%',
  boxSizing: 'border-box',
  padding: '14px 16px',
  borderRadius: 999,
  border: 0,
  background: navy,
  color: '#fff',
  fontWeight: 800,
  fontSize: 15.5,
  cursor: 'pointer',
  textDecoration: 'none',
};

type View =
  | { kind: 'loading' }
  | { kind: 'reset'; token: string }
  | { kind: 'done'; title: string; body: string }
  | { kind: 'failed'; title: string; body: string };

export default function AccountPage() {
  const [ar, setAr] = useState(false);
  const [view, setView] = useState<View>({ kind: 'loading' });
  const [password, setPassword] = useState('');
  const [again, setAgain] = useState('');
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const arabic = (navigator.language || '').toLowerCase().startsWith('ar');
    setAr(arabic);
    const L = (he: string, a: string) => (arabic ? a : he);
    const query = new URLSearchParams(window.location.search);
    const reset = query.get('reset') || '';
    const verify = query.get('verify') || '';
    // the key is taken out of the address bar: it is not left in the history
    window.history.replaceState(null, '', window.location.pathname);

    if (reset) {
      setView({ kind: 'reset', token: reset });
      return;
    }
    if (!verify) {
      setView({
        kind: 'failed',
        title: L('הקישור אינו תקין', 'الرابط غير صالح'),
        body: L('פתחו את הקישור מתוך ההודעה שנשלחה אליכם, או בקשו קישור חדש במסך ההתחברות.', 'افتحوا الرابط من الرسالة التي وصلتكم، أو اطلبوا رابطًا جديدًا من شاشة تسجيل الدخول.'),
      });
      return;
    }
    let alive = true;
    verifyEmail({ query: { token: verify } })
      .then((res) => {
        if (!alive) return;
        if (res.error) {
          setView({
            kind: 'failed',
            title: L('האימות לא הצליח', 'لم ينجح التأكيد'),
            body: L(
              'תוקף הקישור פג, או שכבר נעשה בו שימוש. אם המשרד כבר פעיל, אפשר פשוט להתחבר. אחרת התחברו, ובמסך שייפתח בקשו קישור חדש.',
              'انتهت صلاحية الرابط أو سبق استخدامه. إذا كان المكتب مفعّلًا يمكنكم تسجيل الدخول مباشرة. وإلا سجّلوا الدخول واطلبوا رابطًا جديدًا من الشاشة التي ستظهر.',
            ),
          });
          return;
        }
        setView({
          kind: 'done',
          title: L('הכתובת אומתה', 'تم تأكيد العنوان'),
          body: L('המשרד שלכם פעיל. אפשר להתחבר ולהתחיל לעבוד.', 'مكتبكم مفعّل. يمكنكم تسجيل الدخول والبدء بالعمل.'),
        });
      })
      .catch(() => {
        if (!alive) return;
        setView({
          kind: 'failed',
          title: L('אין חיבור למערכת', 'لا يوجد اتصال بالنظام'),
          body: L('בדקו את החיבור לאינטרנט ופתחו את הקישור שוב.', 'تحقّقوا من الاتصال بالإنترنت وافتحوا الرابط مجددًا.'),
        });
      });
    return () => {
      alive = false;
    };
  }, []);

  const L = (he: string, a: string) => (ar ? a : he);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (view.kind !== 'reset') return;
    setError('');
    if (password.length < 8) {
      setError(L('הסיסמה חייבת להכיל לפחות 8 תווים.', 'يجب أن تتكون كلمة المرور من 8 أحرف على الأقل.'));
      return;
    }
    if (password !== again) {
      setError(L('שתי הסיסמאות אינן זהות.', 'كلمتا المرور غير متطابقتين.'));
      return;
    }
    setBusy(true);
    try {
      const res = await resetPassword({ newPassword: password, token: view.token });
      if (res.error) {
        if (res.error.status === 429) {
          setError(res.error.message || L('יותר מדי ניסיונות. נסו שוב מאוחר יותר.', 'محاولات كثيرة. حاولوا لاحقًا.'));
          return;
        }
        setView({
          kind: 'failed',
          title: L('הקישור כבר אינו תקף', 'الرابط لم يعد صالحًا'),
          body: L('תוקף הקישור פג (שעה), או שכבר נעשה בו שימוש. בקשו קישור חדש במסך ההתחברות, תחת "שכחתי סיסמה".', 'انتهت صلاحية الرابط (ساعة) أو سبق استخدامه. اطلبوا رابطًا جديدًا من شاشة تسجيل الدخول، تحت "نسيت كلمة المرور".'),
        });
        return;
      }
      setView({
        kind: 'done',
        title: L('הסיסמה הוחלפה', 'تم تغيير كلمة المرور'),
        body: L('אפשר להתחבר עכשיו עם הסיסמה החדשה. מכשירים שהיו מחוברים לחשבון נותקו.', 'يمكنكم تسجيل الدخول الآن بكلمة المرور الجديدة. الأجهزة التي كانت متصلة بالحساب تم تسجيل خروجها.'),
      });
    } catch {
      setError(L('אין חיבור למערכת. נסו שוב.', 'لا يوجد اتصال بالنظام. حاولوا مجددًا.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      dir="rtl"
      style={{
        minHeight: '100dvh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: 16,
        background: 'linear-gradient(180deg, #fdfbf5, #f3ecdd)',
        fontFamily: 'Heebo, Arial, sans-serif',
        color: ink,
      }}
    >
      <div style={card}>
        {view.kind === 'loading' && <p style={{ margin: 0, color: muted }}>{L('רגע…', 'لحظة…')}</p>}

        {(view.kind === 'done' || view.kind === 'failed') && (
          <>
            <h1 style={{ margin: '0 0 10px', fontSize: 23 }}>{view.title}</h1>
            <p style={{ margin: '0 0 22px', color: muted, fontSize: 14.5, lineHeight: 1.7 }}>{view.body}</p>
            <a href="/" style={button}>
              {L('למסך ההתחברות', 'إلى شاشة تسجيل الدخول')}
            </a>
          </>
        )}

        {view.kind === 'reset' && (
          <>
            <h1 style={{ margin: '0 0 6px', fontSize: 23 }}>{L('קביעת סיסמה חדשה', 'تعيين كلمة مرور جديدة')}</h1>
            <p style={{ margin: '0 0 20px', color: muted, fontSize: 13.5 }}>{L('לפחות 8 תווים.', '8 أحرف على الأقل.')}</p>
            <form onSubmit={submit} style={{ display: 'grid', gap: 12, textAlign: 'right' }}>
              <label style={{ fontSize: 13.5, fontWeight: 700 }} htmlFor="new-password">
                {L('סיסמה חדשה', 'كلمة المرور الجديدة')}
              </label>
              <input
                id="new-password"
                type={show ? 'text' : 'password'}
                dir="ltr"
                required
                autoComplete="new-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                style={field}
              />
              <label style={{ fontSize: 13.5, fontWeight: 700 }} htmlFor="new-password-again">
                {L('הסיסמה החדשה שוב', 'كلمة المرور الجديدة مرة أخرى')}
              </label>
              <input
                id="new-password-again"
                type={show ? 'text' : 'password'}
                dir="ltr"
                required
                autoComplete="new-password"
                value={again}
                onChange={(e) => setAgain(e.target.value)}
                style={field}
              />
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13.5, color: muted }}>
                <input type="checkbox" checked={show} onChange={(e) => setShow(e.target.checked)} />
                {L('הצגת הסיסמה', 'إظهار كلمة المرور')}
              </label>
              {error && (
                <div
                  role="alert"
                  style={{
                    background: '#fff0f3',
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
              <button type="submit" disabled={busy} style={{ ...button, opacity: busy ? 0.7 : 1 }}>
                {busy ? L('רגע…', 'لحظة…') : L('שמירת הסיסמה', 'حفظ كلمة المرور')}
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
