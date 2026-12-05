'use client';

// The office's automatic WhatsApp conversation with senders who are NOT its
// clients (worker/src/prospectBot.ts). The office writes its own details here
// and switches the conversation on; it runs on the office's own connected
// number. Everything the assistant says about the office comes from this form.

import { useCallback, useEffect, useState } from 'react';
import { useModalStack } from '@/hooks/useModalStack';
import { useT } from '@/hooks/useT';
import { officeAuthHeader } from '@/lib/officeToken';
import { Modal } from './Modal';

const WORKER_URL = process.env.NEXT_PUBLIC_WORKER_URL || '';

interface Settings {
  enabled: boolean;
  office_name: string;
  lawyer_name: string;
  phone: string;
  address: string;
  hours: string;
  practice_areas: string;
  consultation_fee: string;
  extra: string;
  max_replies: number;
}

const EMPTY: Settings = {
  enabled: false,
  office_name: '',
  lawyer_name: '',
  phone: '',
  address: '',
  hours: '',
  practice_areas: '',
  consultation_fee: '',
  extra: '',
  max_replies: 15,
};

export function ProspectBotModal() {
  const { settingsText } = useT();
  const modalStack = useModalStack();
  const close = () => modalStack.close(modalStack.topId() ?? 0);
  const [s, setS] = useState<Settings>(EMPTY);
  const [connected, setConnected] = useState(true);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch(WORKER_URL + '/api/prospect-bot', {
        headers: officeAuthHeader(),
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(String(res.status));
      const data = (await res.json()) as { settings?: Settings; whatsapp_connected?: boolean };
      const got = { ...EMPTY, ...(data.settings || {}) };
      // First time: start from what the office already wrote in its settings.
      if (!got.office_name) {
        try {
          got.office_name = localStorage.getItem('law_office_name') || '';
          got.address = got.address || localStorage.getItem('law_office_address') || '';
        } catch {
          /* ignore */
        }
      }
      setS(got);
      setConnected(data.whatsapp_connected !== false);
      setLoaded(true);
    } catch {
      setMsg({ ok: false, text: settingsText('טעינת ההגדרות נכשלה.', 'فشل تحميل الإعدادات.', 'Loading the settings failed.') });
    }
  }, [settingsText]);

  useEffect(() => {
    void load();
  }, [load]);

  const set = <K extends keyof Settings>(k: K, v: Settings[K]) => setS((x) => ({ ...x, [k]: v }));
  const missing = s.enabled && (!s.office_name.trim() || !s.phone.trim());

  const save = async () => {
    setBusy(true);
    setMsg(null);
    try {
      const res = await fetch(WORKER_URL + '/api/prospect-bot', {
        method: 'POST',
        headers: { ...officeAuthHeader(), 'Content-Type': 'application/json' },
        body: JSON.stringify(s),
      });
      const data = (await res.json().catch(() => ({}))) as Settings & { code?: string };
      if (!res.ok) {
        setMsg({
          ok: false,
          text:
            data.code === 'missing_details'
              ? settingsText('כדי להפעיל יש למלא את שם המשרד ואת הטלפון.', 'للتفعيل يجب تعبئة اسم المكتب والهاتف.', 'To switch it on, fill in the office name and the phone.')
              : res.status === 402
                ? settingsText('המנוי אינו פעיל — אי אפשר לשמור שינויים.', 'الاشتراك غير فعّال — لا يمكن حفظ التغييرات.', 'The subscription is not active — changes cannot be saved.')
                : settingsText('השמירה נכשלה.', 'فشل الحفظ.', 'Saving failed.'),
        });
        return;
      }
      setS({ ...EMPTY, ...data });
      setMsg({
        ok: true,
        text: data.enabled
          ? settingsText('נשמר. השיחה האוטומטית פעילה.', 'تم الحفظ. المحادثة الآلية فعّالة.', 'Saved. The automatic conversation is on.')
          : settingsText('נשמר. השיחה האוטומטית כבויה.', 'تم الحفظ. المحادثة الآلية متوقفة.', 'Saved. The automatic conversation is off.'),
      });
    } catch {
      setMsg({ ok: false, text: settingsText('שגיאת רשת.', 'خطأ في الشبكة.', 'Network error.') });
    } finally {
      setBusy(false);
    }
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

  const input = (k: keyof Settings, he: string, ar: string, en: string, opts: { ltr?: boolean; area?: boolean; hint?: string } = {}) => (
    <>
      <label style={label} htmlFor={'pb-' + k}>
        {settingsText(he, ar, en)}
      </label>
      {opts.area ? (
        <textarea
          id={'pb-' + k}
          style={{ ...field, minHeight: 90, resize: 'vertical' }}
          value={String(s[k])}
          onChange={(e) => set(k, e.target.value as never)}
          placeholder={opts.hint}
        />
      ) : (
        <input
          id={'pb-' + k}
          dir={opts.ltr ? 'ltr' : undefined}
          style={field}
          value={String(s[k])}
          onChange={(e) => set(k, e.target.value as never)}
          placeholder={opts.hint}
          autoComplete="off"
        />
      )}
    </>
  );

  return (
    <Modal onClose={close} boxClassName="edit-screen-box">
      <h2 style={{ marginTop: 0 }}>
        {settingsText('שיחה אוטומטית עם פונים שאינם לקוחות', 'محادثة آلية مع متوجّهين ليسوا موكّلين', 'Automatic conversation with enquirers who are not clients')}
      </h2>
      <p style={{ color: 'var(--muted)', fontSize: 13.5, lineHeight: 1.7 }}>
        {settingsText(
          'מי שכותב למספר ה-WhatsApp של המשרד ואינו לקוח יקבל מענה אוטומטי: מידע משפטי כללי ופרטי המשרד שתמלא כאן. בשאלה על עניינו האישי הוא יופנה לייעוץ טלפוני עם עורך הדין. הודעה שאינה טקסט אינה נענית.',
          'من يكتب إلى رقم WhatsApp الخاص بالمكتب وليس موكّلاً يتلقى رداً آلياً: معلومات قانونية عامة وبيانات المكتب التي تعبّئها هنا. عند سؤاله عن شأنه الشخصي يُحال إلى استشارة هاتفية مع المحامي. الرسالة غير النصية لا يُرد عليها.',
          'Anyone who writes to the office\'s WhatsApp number and is not a client receives an automatic reply: general legal information and the office details you fill in here. On a question about their personal matter they are referred to a phone consultation with the lawyer. A message that is not text is not answered.',
        )}
      </p>

      {loaded && !connected && (
        <div
          style={{
            background: '#fffbeb',
            border: '1px solid #fde68a',
            color: '#92400e',
            borderRadius: 12,
            padding: '10px 14px',
            fontSize: 13,
            fontWeight: 700,
          }}
        >
          {settingsText(
            'עדיין לא חובר מספר WhatsApp למשרד. אפשר לשמור את ההגדרות, והשיחה תפעל אחרי החיבור.',
            'لم يُربط بعد رقم WhatsApp بالمكتب. يمكن حفظ الإعدادات، وستعمل المحادثة بعد الربط.',
            'No WhatsApp number has been connected to the office yet. You can save the settings, and the conversation will work once it is connected.',
          )}
        </div>
      )}

      <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontWeight: 800, margin: '14px 0 4px', cursor: 'pointer' }}>
        <input
          type="checkbox"
          checked={s.enabled}
          onChange={(e) => set('enabled', e.target.checked)}
          style={{ width: 18, height: 18 }}
        />
        {settingsText('השיחה האוטומטית פעילה', 'المحادثة الآلية فعّالة', 'The automatic conversation is on')}
      </label>

      {input('office_name', 'שם המשרד (חובה)', 'اسم المكتب (إلزامي)', 'Office name (required)')}
      {input('lawyer_name', 'שם עורך הדין', 'اسم المحامي', 'Lawyer\'s name')}
      {input('phone', 'טלפון לפניות ולתיאום ייעוץ (חובה)', 'هاتف للتواصل وتحديد استشارة (إلزامي)', 'Phone for enquiries and booking a consultation (required)', { ltr: true })}
      {input('address', 'כתובת המשרד', 'عنوان المكتب', 'Office address')}
      {input('hours', 'שעות פעילות', 'ساعات العمل', 'Opening hours')}
      {input('practice_areas', 'תחומי עיסוק', 'مجالات العمل', 'Practice areas')}
      {input('consultation_fee', 'שכר פגישת ייעוץ', 'أتعاب جلسة الاستشارة', 'Consultation fee')}
      {input('extra', 'מידע נוסף שהעוזר רשאי למסור (חניה, הגעה, מה להביא לפגישה…)', 'معلومات إضافية يجوز للمساعد تقديمها (موقف، الوصول، ما يُحضَر للجلسة…)', 'Additional information the assistant may give (parking, directions, what to bring to the meeting…)', { area: true })}

      <label style={label} htmlFor="pb-max">
        {settingsText('מספר התשובות המרבי בשיחה אחת', 'الحد الأقصى للردود في محادثة واحدة', 'Maximum number of replies in one conversation')}
      </label>
      <input
        id="pb-max"
        type="number"
        min={3}
        max={30}
        style={{ ...field, width: 110 }}
        value={s.max_replies}
        onChange={(e) => set('max_replies', Number(e.target.value) || 0)}
      />
      <div style={{ color: 'var(--muted)', fontSize: 12.5, lineHeight: 1.7, marginTop: 6 }}>
        {settingsText(
          'בתשובה האחרונה העוזר ממליץ לפנות לעורך הדין בטלפון, ולאחריה ההודעות נשמרות ואינן נענות. אחרי הפסקה של חצי שעה הספירה מתחילה מחדש.',
          'في الرد الأخير يوصي المساعد بالتوجه إلى المحامي هاتفياً، وبعده تُحفظ الرسائل دون رد. بعد توقف نصف ساعة يبدأ العدّ من جديد.',
          'In the last reply the assistant recommends contacting the lawyer by phone, and after it messages are saved and not answered. After a pause of half an hour the count starts again.',
        )}
      </div>

      <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
        <button type="button" className="btn btn-primary" disabled={busy || !loaded || missing} onClick={() => void save()}>
          {busy ? '…' : settingsText('שמירה', 'حفظ', 'Save')}
        </button>
      </div>
      {missing && (
        <div style={{ color: '#be123c', fontSize: 12.5, marginTop: 8, fontWeight: 700 }}>
          {settingsText('כדי להפעיל יש למלא את שם המשרד ואת הטלפון.', 'للتفعيل يجب تعبئة اسم المكتب والهاتف.', 'To switch it on, fill in the office name and the phone.')}
        </div>
      )}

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
    </Modal>
  );
}
