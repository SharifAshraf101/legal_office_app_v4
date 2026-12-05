'use client';

// Connect the office's OWN WhatsApp Business number (Cloud API). The office
// pastes three values from its Meta app; the Worker checks them against Meta,
// stores the token and app secret encrypted, and hands back the webhook URL +
// verify token to paste into Meta. From then on its messages arrive in its own
// database and it sends from its own number.

import { useCallback, useEffect, useState } from 'react';
import { useModalStack } from '@/hooks/useModalStack';
import { useT } from '@/hooks/useT';
import { officeAuthHeader, setWhatsAppEnabled } from '@/lib/officeToken';
import { Modal } from './Modal';

const WORKER_URL = process.env.NEXT_PUBLIC_WORKER_URL || '';

interface WaConfig {
  connected: boolean;
  phone_number_id?: string;
  display_phone?: string | null;
  verified_name?: string | null;
  verify_token?: string;
  webhook_url: string;
}

export function WhatsAppConnectModal() {
  const { settingsText } = useT();
  const modalStack = useModalStack();
  const close = () => modalStack.close(modalStack.topId() ?? 0);
  const [cfg, setCfg] = useState<WaConfig | null>(null);
  const [phoneNumberId, setPhoneNumberId] = useState('');
  const [accessToken, setAccessToken] = useState('');
  const [appSecret, setAppSecret] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(WORKER_URL + '/api/whatsapp-config', {
        headers: officeAuthHeader(),
        cache: 'no-store',
      });
      if (res.ok) {
        const data = (await res.json()) as WaConfig;
        setCfg(data);
        if (data.phone_number_id) setPhoneNumberId(data.phone_number_id);
      }
    } catch {
      setMsg({ ok: false, text: settingsText('טעינת ההגדרות נכשלה.', 'فشل تحميل الإعدادات.', 'Loading the settings failed.') });
    }
  }, [settingsText]);

  useEffect(() => {
    void load();
  }, [load]);

  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(WORKER_URL + '/api/whatsapp-config', {
        method: 'POST',
        headers: { ...officeAuthHeader(), 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phone_number_id: phoneNumberId,
          access_token: accessToken,
          app_secret: appSecret,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as WaConfig & { error?: string };
      if (!res.ok) {
        setMsg({ ok: false, text: data.error || settingsText('השמירה נכשלה.', 'فشل الحفظ.', 'Saving failed.') });
        return;
      }
      setCfg(data);
      setAccessToken('');
      setAppSecret('');
      setWhatsAppEnabled(true);
      setMsg({
        ok: true,
        text: settingsText(
          'החיבור נשמר ואומת מול Meta. עכשיו הדבק ב-Meta את כתובת ה-webhook ומפתח האימות שלמטה.',
          'تم حفظ الربط والتحقق منه لدى Meta. الصق الآن عنوان الـ webhook ورمز التحقق أدناه في Meta.',
          'The connection was saved and verified with Meta. Now paste the webhook URL and the verify token below into Meta.',
        ),
      });
    } catch {
      setMsg({ ok: false, text: settingsText('שגיאת רשת.', 'خطأ في الشبكة.', 'Network error.') });
    } finally {
      setBusy(false);
    }
  };

  const disconnect = async () => {
    if (
      !window.confirm(
        settingsText(
          'לנתק את מספר ה-WhatsApp מהמשרד? הודעות חדשות לא יתקבלו ולא יהיה אפשר לשלוח, עד שתחבר שוב. ההודעות השמורות נשארות.',
          'فصل رقم WhatsApp عن المكتب؟ لن تُستقبل رسائل جديدة ولن يمكن الإرسال حتى تعيد الربط. الرسائل المحفوظة تبقى.',
          'Disconnect the WhatsApp number from the office? New messages will not be received and sending will not be possible until you connect again. The saved messages remain.',
        ),
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      await fetch(WORKER_URL + '/api/whatsapp-config', {
        method: 'DELETE',
        headers: officeAuthHeader(),
      });
      setWhatsAppEnabled(false);
      setCfg((c) => (c ? { connected: false, webhook_url: c.webhook_url } : c));
      setMsg({ ok: true, text: settingsText('המספר נותק.', 'تم فصل الرقم.', 'The number was disconnected.') });
    } finally {
      setBusy(false);
    }
  };

  const copy = (value: string) => {
    void navigator.clipboard.writeText(value).then(
      () => setMsg({ ok: true, text: settingsText('הועתק.', 'تم النسخ.', 'Copied.') }),
      () => setMsg({ ok: false, text: settingsText('ההעתקה נכשלה — סמן והעתק ידנית.', 'فشل النسخ — حدّد وانسخ يدوياً.', 'Copying failed — select and copy manually.') }),
    );
  };

  const field: React.CSSProperties = {
    width: '100%',
    boxSizing: 'border-box',
    padding: '10px 12px',
    borderRadius: 10,
    border: '1px solid var(--line)',
    background: 'var(--surface)',
    color: 'var(--text)',
    fontFamily: 'inherit',
    fontSize: 14,
  };
  const label: React.CSSProperties = { display: 'block', fontWeight: 800, fontSize: 13, margin: '12px 0 6px' };
  const mono: React.CSSProperties = {
    direction: 'ltr',
    fontFamily: 'ui-monospace, Consolas, monospace',
    fontSize: 12.5,
    wordBreak: 'break-all',
    background: 'var(--surface-soft, #f3f4f6)',
    borderRadius: 8,
    padding: '8px 10px',
    flex: 1,
  };

  return (
    <Modal onClose={close} boxClassName="edit-screen-box">
      <h2 style={{ marginTop: 0 }}>{settingsText('חיבור WhatsApp למשרד', 'ربط WhatsApp بالمكتب', 'Connect WhatsApp to the office')}</h2>

      {cfg?.connected ? (
        <div
          style={{
            background: '#ecfdf5',
            border: '1px solid #bbf7d0',
            color: '#15803d',
            borderRadius: 12,
            padding: '10px 14px',
            fontWeight: 800,
          }}
        >
          <i className="fas fa-circle-check" style={{ marginInlineEnd: 8 }} />
          {settingsText('מחובר', 'متصل', 'Connected')}: <span dir="ltr">{cfg.display_phone || cfg.phone_number_id}</span>
          {cfg.verified_name ? ` · ${cfg.verified_name}` : ''}
        </div>
      ) : (
        <p style={{ color: 'var(--muted)', fontSize: 13.5, lineHeight: 1.7 }}>
          {settingsText(
            'חבר מספר WhatsApp Business של המשרד, כדי שהודעות הלקוחות יגיעו למערכת, תוכל לענות מתוכה, והודעות קוליות יתומללו לטקסט.',
            'اربط رقم WhatsApp Business الخاص بالمكتب لتصل رسائل الموكلين إلى النظام، وتردّ منه، وتُفرَّغ الرسائل الصوتية إلى نص.',
            'Connect the office\'s WhatsApp Business number so that client messages arrive in the system, you can reply from within it, and voice messages are transcribed to text.',
          )}
        </p>
      )}

      <details style={{ margin: '12px 0', fontSize: 13, lineHeight: 1.8 }}>
        <summary style={{ cursor: 'pointer', fontWeight: 800 }}>
          {settingsText('איך משיגים את הפרטים ב-Meta (שלב אחר שלב)', 'كيف تحصل على البيانات من Meta (خطوة بخطوة)', 'How to get the details from Meta (step by step)')}
        </summary>
        <ol style={{ paddingInlineStart: 20 }}>
          <li>{settingsText('היכנס ל-developers.facebook.com וצור אפליקציה מסוג Business, והוסף לה את המוצר WhatsApp.', 'ادخل إلى developers.facebook.com وأنشئ تطبيقاً من نوع Business وأضف إليه منتج WhatsApp.', 'Go to developers.facebook.com, create an app of type Business, and add the WhatsApp product to it.')}</li>
          <li>{settingsText('ב-WhatsApp → API Setup הוסף את מספר הטלפון של המשרד ואמת אותו. העתק את Phone Number ID.', 'في WhatsApp ← API Setup أضف رقم هاتف المكتب وتحقّق منه، وانسخ Phone Number ID.', 'In WhatsApp → API Setup add the office\'s phone number and verify it. Copy the Phone Number ID.')}</li>
          <li>{settingsText('ב-Business Settings → System Users צור משתמש מערכת, תן לו גישה לאפליקציה ולחשבון WhatsApp, וצור Access Token קבוע עם ההרשאות whatsapp_business_messaging ו-whatsapp_business_management.', 'في Business Settings ← System Users أنشئ مستخدم نظام، وامنحه صلاحية على التطبيق وحساب WhatsApp، وأنشئ Access Token دائماً بصلاحيتَي whatsapp_business_messaging و whatsapp_business_management.', 'In Business Settings → System Users create a system user, give it access to the app and to the WhatsApp account, and create a permanent Access Token with the permissions whatsapp_business_messaging and whatsapp_business_management.')}</li>
          <li>{settingsText('ב-App Settings → Basic העתק את App Secret.', 'في App Settings ← Basic انسخ App Secret.', 'In App Settings → Basic copy the App Secret.')}</li>
          <li>{settingsText('הדבק את שלושת הערכים כאן ולחץ "שמירה ובדיקה".', 'الصق القيم الثلاث هنا واضغط "حفظ وفحص".', 'Paste the three values here and click "Save and check".')}</li>
          <li>{settingsText('ב-WhatsApp → Configuration הדבק את כתובת ה-webhook ומפתח האימות שיופיעו למטה, לחץ Verify and save, וסמן את השדה messages.', 'في WhatsApp ← Configuration الصق عنوان الـ webhook ورمز التحقق اللذين سيظهران أدناه، واضغط Verify and save، وفعّل الحقل messages.', 'In WhatsApp → Configuration paste the webhook URL and the verify token that appear below, click Verify and save, and tick the messages field.')}</li>
          <li>{settingsText('העבר את האפליקציה למצב Live, ושלח הודעת בדיקה למספר המשרד.', 'انقل التطبيق إلى وضع Live وأرسل رسالة تجريبية إلى رقم المكتب.', 'Switch the app to Live mode, and send a test message to the office number.')}</li>
        </ol>
      </details>

      <label style={label} htmlFor="wa-pnid">Phone Number ID</label>
      {/* A text box followed by a password box looks like a sign-in form, and the
          browser then fills in the office's saved e-mail and password. These
          are not sign-in details: "new-password" tells it to keep its saved
          ones out. */}
      <input id="wa-pnid" name="wa-phone-number-id" dir="ltr" style={field} value={phoneNumberId} onChange={(e) => setPhoneNumberId(e.target.value.replace(/\D/g, ''))} inputMode="numeric" autoComplete="off" />
      <label style={label} htmlFor="wa-token">
        Access Token{' '}
        {cfg?.connected && <span style={{ fontWeight: 400, color: 'var(--muted)' }}>({settingsText('שמור מוצפן — הזן רק כדי להחליף', 'محفوظ مشفّراً — أدخله فقط للاستبدال', 'Stored encrypted — enter only to replace')})</span>}
      </label>
      <input id="wa-token" name="wa-access-token" dir="ltr" type="password" style={field} value={accessToken} onChange={(e) => setAccessToken(e.target.value)} autoComplete="new-password" />
      <label style={label} htmlFor="wa-secret">App Secret</label>
      <input id="wa-secret" name="wa-app-secret" dir="ltr" type="password" style={field} value={appSecret} onChange={(e) => setAppSecret(e.target.value)} autoComplete="new-password" />

      <div style={{ display: 'flex', gap: 8, marginTop: 14, flexWrap: 'wrap' }}>
        <button
          type="button"
          className="btn btn-primary"
          disabled={busy || !phoneNumberId || !accessToken || !appSecret}
          onClick={() => void save()}
        >
          {busy ? '…' : settingsText('שמירה ובדיקה מול Meta', 'حفظ وفحص لدى Meta', 'Save and check with Meta')}
        </button>
        {cfg?.connected && (
          <button type="button" className="btn" disabled={busy} onClick={() => void disconnect()}>
            {settingsText('ניתוק', 'فصل', 'Disconnect')}
          </button>
        )}
      </div>

      {msg && (
        <div
          style={{
            marginTop: 12,
            borderRadius: 10,
            padding: '8px 12px',
            fontSize: 13,
            fontWeight: 700,
            color: msg.ok ? '#15803d' : '#be123c',
            background: msg.ok ? '#f0fdf4' : '#fff1f2',
            border: `1px solid ${msg.ok ? '#bbf7d0' : '#fecdd3'}`,
          }}
        >
          {msg.text}
        </div>
      )}

      {cfg?.connected && cfg.verify_token && (
        <div style={{ marginTop: 18 }}>
          <div style={{ fontWeight: 800, fontSize: 13, marginBottom: 6 }}>
            {settingsText('להדבקה ב-Meta (WhatsApp → Configuration):', 'للصق في Meta (WhatsApp ← Configuration):', 'To paste into Meta (WhatsApp → Configuration):')}
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--muted)', marginBottom: 4 }}>Callback URL</div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <div style={mono}>{cfg.webhook_url}</div>
            <button type="button" className="mini-btn" onClick={() => copy(cfg.webhook_url)}>
              {settingsText('העתקה', 'نسخ', 'Copy')}
            </button>
          </div>
          <div style={{ fontSize: 12.5, color: 'var(--muted)', margin: '10px 0 4px' }}>Verify token</div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <div style={mono}>{cfg.verify_token}</div>
            <button type="button" className="mini-btn" onClick={() => copy(cfg.verify_token || '')}>
              {settingsText('העתקה', 'نسخ', 'Copy')}
            </button>
          </div>
        </div>
      )}
    </Modal>
  );
}
