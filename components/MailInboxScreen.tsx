'use client';

import { useCallback, useEffect, useState } from 'react';
import { useT } from '@/hooks/useT';
import { useDeleteConfirm } from '@/hooks/useDeleteConfirm';
import { removeDocumentEverywhere } from '@/lib/documents';
import { useAppState } from '@/hooks/useAppState';
import { formatDMYTime } from '@/lib/dates';
import { officeAuthHeader } from '@/lib/officeToken';

/**
 * "דואר נכנס" — documents that reach the office by e-mail and are filed in
 * the client's case (worker/src/mailinbox.ts). Shown to every office but the
 * operator as the "מיילים" tab of its "סנכרון נט" screen.
 *
 * Every office has an address of its own on the system's mail domain. The
 * office sets its mailbox to forward its mail there; each attached document is
 * filed in the case when the case is certain, and otherwise waits here until
 * the lawyer picks the case. The operator office has the same thing on its
 * "סנכרון נט" screen (its mailbox is watched by a make.com scenario).
 */

type Doc = {
  id: number;
  title: string | null;
  case_number: string | null;
  first_seen_at: string;
  reviewed: number;
  doc_date: string | null;
  doc_type: string | null;
  summary: string | null;
  case_name: string | null;
  has_file: number;
  filed_doc_id: string | null;
  filed_case_id: string | null;
  filing_status: string | null;
};
type Overview = {
  available: boolean;
  address: string;
  enabled: boolean;
  confirm: { code: string; link: string; mailbox: string; at: string } | null;
  last_mail_at: string | null;
  documents: Doc[];
};

const WORKER_URL = (process.env.NEXT_PUBLIC_WORKER_URL || '').replace(/\/$/, '');

const L = {
  he: {
    intro:
      'מסמכים שמגיעים למשרד בדואר אלקטרוני מתויקים כאן בתיק הלקוח. כשהתיק ודאי (מספר תיק, או לקוח ונושא שמתאימים לתיק אחד) המסמך מתויק לבד; אחרת הוא ממתין כאן עד שתבחר את התיק.',
    lastMail: 'דואר אחרון התקבל',
    never: 'טרם התקבל דואר',
    refresh: 'רענון',
    refreshing: 'מרענן…',
    loading: 'טוען נתונים…',
    error: 'לא ניתן לטעון את הנתונים כרגע.',
    retry: 'נסה שוב',
    notYet: 'קבלת דואר למשרדים עדיין לא הופעלה במערכת. כשתופעל, תופיע כאן כתובת התיוק של המשרד.',
    addrTitle: 'כתובת התיוק של המשרד',
    addrHelp: 'כל מסמך שיישלח או יועבר לכתובת הזו ייקלט במערכת. הכתובת שייכת למשרד שלך בלבד, אין למסור אותה לאחרים.',
    copy: 'העתקה',
    copied: 'הועתק',
    on: 'קבלת דואר פעילה',
    off: 'קבלת דואר כבויה',
    turnOff: 'כיבוי',
    turnOn: 'הפעלה',
    howTitle: 'איך מחברים את תיבת הדואר של המשרד',
    gmail: 'Gmail',
    g1: 'ב-Gmail במחשב: הגדרות ← "הצגת כל ההגדרות" ← הלשונית "העברה ו-POP/IMAP" ← "הוספת כתובת להעברה", ולהדביק את כתובת התיוק.',
    g2: 'Gmail שולח לכתובת הודעת אישור. היא תופיע כאן בתוך דקה: לוחצים "אישור ההעברה", או מעתיקים את הקוד ל-Gmail.',
    g3: 'חוזרים ל-Gmail, לאותה לשונית, ובוחרים "העברת עותק של דואר נכנס אל" עם כתובת התיוק, ושומרים. הדואר נשאר גם בתיבה שלך.',
    g4: 'כדי להעביר רק דואר עם קבצים: במקום שלב 3, יוצרים מסנן (חיפוש "has:attachment" ← "יצירת מסנן" ← "העברה אל" כתובת התיוק).',
    outlook: 'Outlook / Microsoft 365',
    o1: 'ב-Outlook באינטרנט: הגדרות ← דואר ← כללים ← "הוספת כלל חדש": תנאי "יש קובץ מצורף", פעולה "העבר אל" כתובת התיוק, ושמירה.',
    other: 'תיבה אחרת, או מסמך בודד',
    x1: 'בכל תיבת דואר אפשר להגדיר העברה אוטומטית לכתובת התיוק, או פשוט להעביר (Forward) אליה מייל עם הקובץ.',
    confirmTitle: 'Gmail מבקש לאשר את ההעברה',
    confirmFor: 'עבור התיבה',
    confirmCode: 'קוד אישור',
    confirmOpen: 'אישור ההעברה',
    confirmDone: 'אישרתי, הסתר',
    colDate: 'התקבל',
    colDoc: 'מסמך',
    colCase: 'מספר תיק',
    colName: 'לקוח',
    colFiling: 'תיוק בתיק',
    untitled: 'מסמך ללא כותרת',
    openFile: 'פתיחת המסמך',
    fileError: 'לא ניתן לפתוח את המסמך כרגע.',
    empty: 'עדיין לא התקבלו קבצים בדואר האלקטרוני.',
    pickCase: 'בחירת תיק לתיוק…',
    fileNow: 'תייק בתיק',
    fileAnyway: 'תייק בכל זאת',
    filing: 'מתייק…',
    stNoMatch: 'לא זוהה תיק מתוך המייל',
    stAmbiguous: 'לא ברור לאיזה תיק שייך המייל',
    stNoCase: 'אין במערכת תיק עם מספר התיק הזה',
    stDuplicate: 'נראה שכבר מתויק בתיק',
    stError: 'התיוק נכשל',
    mark: 'נבדק',
    del: 'מחיקה',
    delAsk: 'למחוק את המסמך שהגיע במייל? הרשומה והקובץ יימחקו.',
    delAskFiled: (doc: string, cs: string) => `למחוק את המסמך שהגיע במייל? הוא יוסר גם מהתיק ${cs} (${doc}), יחד עם הסיכום שלו.`,
    unmark: 'החזר לחדשים',
  },
  ar: {
    intro:
      'المستندات التي تصل إلى المكتب بالبريد الإلكتروني تُحفظ هنا في ملف الموكّل. عندما يكون الملف مؤكدًا (رقم الملف، أو موكّل وموضوع يطابقان ملفًا واحدًا) يُحفظ المستند تلقائيًا؛ وإلا فينتظر هنا حتى تختار الملف.',
    lastMail: 'آخر بريد وصل',
    never: 'لم يصل بريد بعد',
    refresh: 'تحديث',
    refreshing: 'جارٍ التحديث…',
    loading: 'جارٍ تحميل البيانات…',
    error: 'تعذّر تحميل البيانات الآن.',
    retry: 'حاول مجددًا',
    notYet: 'استقبال البريد للمكاتب لم يُفعَّل في النظام بعد. عند تفعيله سيظهر هنا عنوان الحفظ الخاص بالمكتب.',
    addrTitle: 'عنوان الحفظ الخاص بالمكتب',
    addrHelp: 'كل مستند يُرسل أو يُحوَّل إلى هذا العنوان يدخل النظام. العنوان خاص بمكتبك فقط، فلا تعطه لغيرك.',
    copy: 'نسخ',
    copied: 'تم النسخ',
    on: 'استقبال البريد فعّال',
    off: 'استقبال البريد متوقف',
    turnOff: 'إيقاف',
    turnOn: 'تفعيل',
    howTitle: 'كيف تربط بريد المكتب',
    gmail: 'Gmail',
    g1: 'في Gmail على الحاسوب: الإعدادات ← "عرض كل الإعدادات" ← تبويب "إعادة التوجيه و POP/IMAP" ← "إضافة عنوان لإعادة التوجيه"، والصق عنوان الحفظ.',
    g2: 'يرسل Gmail رسالة تأكيد إلى العنوان. ستظهر هنا خلال دقيقة: اضغط "تأكيد إعادة التوجيه"، أو انسخ الرمز إلى Gmail.',
    g3: 'ارجع إلى Gmail، إلى التبويب نفسه، واختر "إعادة توجيه نسخة من البريد الوارد إلى" مع عنوان الحفظ، واحفظ. البريد يبقى أيضًا في صندوقك.',
    g4: 'لتحويل البريد الذي فيه ملفات فقط: بدل الخطوة 3 أنشئ فلترًا (بحث "has:attachment" ← "إنشاء فلتر" ← "إعادة التوجيه إلى" عنوان الحفظ).',
    outlook: 'Outlook / Microsoft 365',
    o1: 'في Outlook على الويب: الإعدادات ← البريد ← القواعد ← "إضافة قاعدة جديدة": الشرط "يحتوي مرفقًا"، الإجراء "إعادة توجيه إلى" عنوان الحفظ، ثم حفظ.',
    other: 'بريد آخر، أو مستند واحد',
    x1: 'في أي بريد يمكن ضبط تحويل تلقائي إلى عنوان الحفظ، أو ببساطة تحويل (Forward) رسالة فيها الملف إليه.',
    confirmTitle: 'Gmail يطلب تأكيد إعادة التوجيه',
    confirmFor: 'للبريد',
    confirmCode: 'رمز التأكيد',
    confirmOpen: 'تأكيد إعادة التوجيه',
    confirmDone: 'أكّدت، أخفِ',
    colDate: 'وصل',
    colDoc: 'مستند',
    colCase: 'رقم الملف',
    colName: 'الموكّل',
    colFiling: 'الحفظ في الملف',
    untitled: 'مستند بلا عنوان',
    openFile: 'فتح المستند',
    fileError: 'تعذّر فتح المستند الآن.',
    empty: 'لم تصل ملفات بالبريد الإلكتروني بعد.',
    pickCase: 'اختر ملفًا للحفظ…',
    fileNow: 'احفظ في الملف',
    fileAnyway: 'احفظ على أي حال',
    filing: 'جارٍ الحفظ…',
    stNoMatch: 'لم يُعرف الملف من الرسالة',
    stAmbiguous: 'غير واضح لأي ملف تتبع الرسالة',
    stNoCase: 'لا يوجد في النظام ملف بهذا الرقم',
    stDuplicate: 'يبدو أنه محفوظ في الملف من قبل',
    stError: 'فشل الحفظ',
    mark: 'تمت المراجعة',
    del: 'حذف',
    delAsk: 'هل تريد حذف المستند الذي وصل بالبريد؟ سيُحذف السجل والملف.',
    delAskFiled: (doc: string, cs: string) => `هل تريد حذف المستند الذي وصل بالبريد؟ سيُزال أيضًا من الملف ${cs} (${doc}) مع ملخّصه.`,
    unmark: 'أعد إلى الجديدة',
  },
  en: {
    intro:
      'Documents that reach the office by e-mail are filed here in the client\'s case. When the case is certain (a case number, or a client and a subject that match one case) the document is filed by itself; otherwise it waits here until you choose the case.',
    lastMail: 'Last mail received',
    never: 'No mail has been received yet',
    refresh: 'Refresh',
    refreshing: 'Refreshing…',
    loading: 'Loading data…',
    error: 'The data cannot be loaded right now.',
    retry: 'Try again',
    notYet: 'Receiving mail for offices has not been switched on in the system yet. When it is, the office\'s filing address will appear here.',
    addrTitle: 'The office\'s filing address',
    addrHelp: 'Every document sent or forwarded to this address is taken into the system. The address belongs to your office only; do not give it to others.',
    copy: 'Copy',
    copied: 'Copied',
    on: 'Receiving mail is on',
    off: 'Receiving mail is off',
    turnOff: 'Turn off',
    turnOn: 'Turn on',
    howTitle: 'How to connect the office\'s mailbox',
    gmail: 'Gmail',
    g1: 'In Gmail on a computer: Settings → "See all settings" → the "Forwarding and POP/IMAP" tab → "Add a forwarding address", and paste the filing address.',
    g2: 'Gmail sends a confirmation message to the address. It will appear here within a minute: click "Confirm forwarding", or copy the code into Gmail.',
    g3: 'Go back to Gmail, to the same tab, choose "Forward a copy of incoming mail to" with the filing address, and save. The mail stays in your mailbox as well.',
    g4: 'To forward only mail with files: instead of step 3, create a filter (search "has:attachment" → "Create filter" → "Forward it to" the filing address).',
    outlook: 'Outlook / Microsoft 365',
    o1: 'In Outlook on the web: Settings → Mail → Rules → "Add new rule": condition "Has attachment", action "Forward to" the filing address, and save.',
    other: 'Another mailbox, or a single document',
    x1: 'In any mailbox you can set automatic forwarding to the filing address, or simply forward an e-mail with the file to it.',
    confirmTitle: 'Gmail asks to confirm the forwarding',
    confirmFor: 'For the mailbox',
    confirmCode: 'Confirmation code',
    confirmOpen: 'Confirm forwarding',
    confirmDone: 'Confirmed, hide',
    colDate: 'Received',
    colDoc: 'Document',
    colCase: 'Case number',
    colName: 'Client',
    colFiling: 'Filing in the case',
    untitled: 'Untitled document',
    openFile: 'Open the document',
    fileError: 'The document cannot be opened right now.',
    empty: 'No files have been received by e-mail yet.',
    pickCase: 'Choose a case to file in…',
    fileNow: 'File in the case',
    fileAnyway: 'File anyway',
    filing: 'Filing…',
    stNoMatch: 'No case was identified from the e-mail',
    stAmbiguous: 'It is unclear which case the e-mail belongs to',
    stNoCase: 'There is no case with this case number in the system',
    stDuplicate: 'It seems to be filed in the case already',
    stError: 'Filing failed',
    mark: 'Checked',
    del: 'Delete',
    delAsk: 'Delete the document that arrived by e-mail? The record and the file will be deleted.',
    delAskFiled: (doc: string, cs: string) => `Delete the document that arrived by e-mail? It will also be removed from case ${cs} (${doc}), together with its summary.`,
    unmark: 'Move back to new',
  },
};

function when(iso: string | null | undefined): string {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : formatDMYTime(d);
}

export function MailInboxScreen({ embedded = false }: { embedded?: boolean } = {}) {
  const { lang } = useT();
  const { state, dispatch } = useAppState();
  const t = L[lang];
  const [data, setData] = useState<Overview | null>(null);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState('');
  const [filingId, setFilingId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setError(false);
    try {
      const res = await fetch(WORKER_URL + '/api/mail-inbox', {
        headers: officeAuthHeader(),
        credentials: 'include',
        cache: 'no-store',
      });
      if (!res.ok) throw new Error(String(res.status));
      setData((await res.json()) as Overview);
    } catch {
      setError(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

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
    await post('/api/netmishpat/mail-delete', { id: d.id });
  };

  const post = async (path: string, body: unknown) => {
    try {
      await fetch(WORKER_URL + path, {
        method: 'POST',
        headers: { ...officeAuthHeader(), 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify(body),
      });
    } catch {
      /* the reload shows the stored state */
    }
    await load();
  };

  const copy = async (what: string) => {
    try {
      await navigator.clipboard.writeText(what);
      setCopied(what);
      setTimeout(() => setCopied(''), 1800);
    } catch {
      /* it is on the screen to copy by hand */
    }
  };

  // Opened in a new tab; the tab is opened at once (inside the click) so the
  // browser does not treat it as a pop-up.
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

  const fileToCase = async (id: number, force: boolean, caseId?: string) => {
    setFilingId(id);
    await post('/api/netmishpat/file-to-case', caseId ? { id, force, caseId } : { id, force });
    setFilingId(null);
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
    if (filingId === d.id) return <span className="ns-muted">{t.filing}</span>;
    const st = d.filing_status || '';
    const dup = st.startsWith('duplicate:');
    const why = dup
      ? `${t.stDuplicate} (${st.slice(10)})`
      : st === 'no_case_number'
        ? t.stNoMatch
        : st === 'ambiguous'
          ? t.stAmbiguous
          : st === 'no_case'
            ? t.stNoCase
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

  const docs = data?.documents || [];

  // Inside the "סנכרון נט" screen (its "מיילים" tab) the frame is that screen's.
  const Frame = embedded ? 'div' : 'section';

  return (
    <Frame className={embedded ? undefined : 'ns-root'} style={embedded ? { display: 'grid', gap: 12, padding: 12 } : undefined}>
      <header className="ns-head">
        <p className="ns-intro">
          {t.intro}{' '}
          <strong>
            {t.lastMail}: {data?.last_mail_at ? <span dir="ltr">{when(data.last_mail_at)}</span> : t.never}
          </strong>
        </p>
        <button
          type="button"
          className="ns-btn ns-btn-primary"
          disabled={busy}
          onClick={() => {
            setBusy(true);
            void Promise.all([load(), new Promise((r) => setTimeout(r, 500))]).then(() => setBusy(false));
          }}
        >
          <i className={'fas fa-rotate' + (busy ? ' fa-spin' : '')} aria-hidden="true" />{' '}
          <span aria-live="polite">{busy ? t.refreshing : t.refresh}</span>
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

      {data && !data.available && <p className="ns-warn">{t.notYet}</p>}

      {data && data.available && (
        <>
          {data.confirm && (
            <div className="ns-warn" role="status">
              <strong>{t.confirmTitle}</strong>
              {data.confirm.mailbox && (
                <>
                  {' '}
                  — {t.confirmFor} <span dir="ltr">{data.confirm.mailbox}</span>
                </>
              )}
              <span className="ns-url">
                {data.confirm.code && (
                  <>
                    <span>{t.confirmCode}:</span>
                    <code dir="ltr">{data.confirm.code}</code>
                    <button type="button" className="ns-btn" onClick={() => void copy(data.confirm!.code)}>
                      {copied === data.confirm.code ? t.copied : t.copy}
                    </button>
                  </>
                )}
                <a className="ns-btn ns-btn-primary" href={data.confirm.link} target="_blank" rel="noopener noreferrer">
                  {t.confirmOpen}
                </a>
                <button type="button" className="ns-btn" onClick={() => void post('/api/mail-inbox', { confirmed: true })}>
                  {t.confirmDone}
                </button>
              </span>
            </div>
          )}

          <div className="ns-panel">
            <div className="ns-setup">
              <h3>{t.addrTitle}</h3>
              <span className="ns-url">
                <code dir="ltr">{data.address}</code>
                <button type="button" className="ns-btn" onClick={() => void copy(data.address)}>
                  {copied === data.address ? t.copied : t.copy}
                </button>
                <span>{data.enabled ? t.on : t.off}</span>
                <button
                  type="button"
                  className="ns-btn"
                  onClick={() => void post('/api/mail-inbox', { enabled: !data.enabled })}
                >
                  {data.enabled ? t.turnOff : t.turnOn}
                </button>
              </span>
              <p>{t.addrHelp}</p>
              <details open={docs.length === 0}>
                <summary>
                  <strong>{t.howTitle}</strong>
                </summary>
                <p>
                  <strong>{t.gmail}</strong>
                </p>
                <ol>
                  <li>{t.g1}</li>
                  <li>{t.g2}</li>
                  <li>{t.g3}</li>
                  <li>{t.g4}</li>
                </ol>
                <p>
                  <strong>{t.outlook}</strong>
                </p>
                <ol>
                  <li>{t.o1}</li>
                </ol>
                <p>
                  <strong>{t.other}</strong>
                </p>
                <ol>
                  <li>{t.x1}</li>
                </ol>
              </details>
            </div>
          </div>

          <div className="ns-panel">
            {docs.length === 0 ? (
              <p className="ns-empty">{t.empty}</p>
            ) : (
              <div className="ns-table-wrap">
                <table className="ns-table">
                  <thead>
                    <tr>
                      <th>{t.colDate}</th>
                      <th>{t.colDoc}</th>
                      <th>{t.colCase}</th>
                      <th>{t.colName}</th>
                      <th>{t.colFiling}</th>
                      <th />
                    </tr>
                  </thead>
                  <tbody>
                    {docs.map((d) => (
                      <tr
                        key={d.id}
                        className={
                          d.filed_doc_id || (d.filing_status || '').startsWith('duplicate:')
                            ? 'ns-done'
                            : d.reviewed
                              ? ''
                              : 'ns-fresh'
                        }
                      >
                        <td dir="ltr">{when(d.first_seen_at)}</td>
                        <td>
                          {d.has_file ? (
                            <button type="button" className="ns-link" onClick={() => void openFile(d.id)} title={t.openFile}>
                              <i className="fas fa-file-lines" aria-hidden="true" /> {d.doc_type || d.title || t.untitled}
                            </button>
                          ) : (
                            <span>{d.doc_type || d.title || t.untitled}</span>
                          )}
                          {d.doc_type && d.title && <small className="ns-sub">{d.title}</small>}
                          {d.summary && <small className="ns-sub">{d.summary}</small>}
                        </td>
                        <td dir="ltr">{d.case_number || ''}</td>
                        <td>{d.case_name || ''}</td>
                        <td>{filingCell(d)}</td>
                        <td className="ns-actions">
                          {!d.filed_doc_id && (
                            <button
                              type="button"
                              className="ns-btn"
                              onClick={() => void post('/api/netmishpat/reviewed', { id: d.id, reviewed: !d.reviewed })}
                            >
                              {d.reviewed ? t.unmark : t.mark}
                            </button>
                          )}
                          <button type="button" className="ns-btn ns-btn-del" onClick={() => void deleteMail(d)} title={t.del} aria-label={t.del}>
                            <i className="fas fa-trash" aria-hidden="true" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </Frame>
  );
}
