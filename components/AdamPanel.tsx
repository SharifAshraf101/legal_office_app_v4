'use client';

import { useCallback, useEffect, useState } from 'react';
import { answerAdam, applyAdamDraft, cancelAdamJob, caseAdamJobs, latestAdamJob, sendToAdam, type AdamJob, type AdamPackage } from '@/lib/adam';
import { langDir, pick } from '@/lib/translations';
import type { Lang } from '@/types';

/**
 * "טיוטת אדם" — the case-brain card for the Adam bridge. "שלח לאדם" stores a
 * request (document, current draft, decode, notes, case details); Adam picks
 * it up on the lawyer's computer, consults Yosef (ChatGPT) and Saeed (Gemini)
 * with identifying details removed, and returns a merged draft, a comparison
 * table and the disputed points — shown here in tabs.
 */
export function AdamPanel({
  caseId,
  documentId,
  lang,
  buildPackage,
  onOpenWord,
  onApplied,
  onShowDocument,
  className = '',
}: {
  caseId: string;
  documentId?: string;
  lang: Lang;
  buildPackage: (request: string) => AdamPackage;
  onOpenWord: (text: string) => void;
  /** Called after Adam's draft became the document's reply draft. */
  onApplied?: (text: string) => void;
  /** Show another document of the case (one Adam has a request for). */
  onShowDocument?: (documentId: string) => void;
  className?: string;
}) {
  const p = (he: string, ar: string, en: string) => pick(lang, he, ar, en);
  const L = {
    title: p('טיוטת אדם', 'مسودة آدم', 'Adam\'s draft'),
    intro: p(
      'אדם מכין טיוטה לאחר התייעצות עם יוסף (ChatGPT) וסעיד (Gemini), ומוחק פרטים מזהים לפני השליחה.',
      'يعدّ آدم مسودة بعد التشاور مع يوسف (ChatGPT) وسعيد (Gemini)، مع حذف تفاصيل الهوية قبل الإرسال.',
      'Adam prepares a draft after consulting Yosef (ChatGPT) and Saeed (Gemini), and removes identifying details before sending.',
    ),
    ask: p('שלח לאדם', 'إرسال إلى آدم', 'Send to Adam'),
    again: p('בקשה חדשה מאדם', 'طلب جديد من آدم', 'New request to Adam'),
    cancel: p('בטל בקשה', 'إلغاء الطلب', 'Cancel request'),
    placeholder: p('הנחיות לאדם (לא חובה)…', 'تعليمات لآدم (اختياري)…', 'Instructions for Adam (optional)…'),
    pending: p(
      'הבקשה נשמרה. אדם יתחיל לעבוד עליה אוטומטית תוך כדקה ויתייעץ עם יוסף וסעיד — בתנאי שמחשב המשרד דלוק ודפדפן Chrome פתוח.',
      'تم حفظ الطلب. سيبدأ آدم العمل عليه تلقائياً خلال دقيقة تقريباً ويتشاور مع يوسف وسعيد — بشرط أن يكون حاسوب المكتب مشغّلاً ومتصفّح Chrome مفتوحاً.',
      'The request was saved. Adam will start working on it automatically within about a minute and will consult Yosef and Saeed — provided the office computer is on and the Chrome browser is open.',
    ),
    working: p('אדם עובד על הטיוטה…', 'آدم يعمل على المسودة…', 'Adam is working on the draft…'),
    error: p('אדם לא הצליח להשלים את הבקשה:', 'تعذّر على آدم إكمال الطلب:', 'Adam could not complete the request:'),
    word: p('פתח ב-Word', 'فتح في Word', 'Open in Word'),
    tabs: pick(
      lang,
      { draft: 'טיוטה משולבת', table: 'השוואה', disputes: 'מחלוקות', yosef: 'יוסף', saeed: 'סעיד' },
      { draft: 'المسودة الموحّدة', table: 'المقارنة', disputes: 'نقاط الخلاف', yosef: 'يوسف', saeed: 'سعيد' },
      { draft: 'Merged draft', table: 'Comparison', disputes: 'Disputed points', yosef: 'Yosef', saeed: 'Saeed' },
    ),
    cols: pick(
      lang,
      ['הטענה', 'אדם', 'יוסף', 'סעיד', 'הערכה', 'המלצה'],
      ['الادعاء', 'آدم', 'يوسف', 'سعيد', 'التقييم', 'التوصية'],
      ['Claim', 'Adam', 'Yosef', 'Saeed', 'Assessment', 'Recommendation'],
    ),
    toVerify: p('להשלמה / לאימות', 'للاستكمال / للتحقق', 'To complete / to verify'),
    devil: p('פרקליט השטן', 'محامي الشيطان', 'Devil\'s advocate'),
    none: p('אין.', 'لا يوجد.', 'None.'),
    sending: p('שולח…', 'جارٍ الإرسال…', 'Sending…'),
    qTitle: p('אדם צריך ממך מידע:', 'آدم يحتاج إلى معلومات منك:', 'Adam needs information from you:'),
    qSend: p('שלח תשובות לאדם', 'إرسال الأجوبة لآدم', 'Send answers to Adam'),
    qPh: p('התשובה…', 'الجواب…', 'The answer…'),
    apply: p('העבר לטיוטת התגובה', 'اعتماد كمسودة الرد', 'Move to the response draft'),
    applied: p('הועבר לטיוטת התגובה', 'اعتُمدت كمسودة الرد', 'Moved to the response draft'),
    answered: p('התשובות נשלחו. אדם ממשיך לעבוד…', 'أُرسلت الأجوبة. آدم يتابع العمل…', 'The answers were sent. Adam is continuing to work…'),
  };
  const [job, setJob] = useState<AdamJob | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [askOpen, setAskOpen] = useState(false);
  const [req, setReq] = useState('');
  const [tab, setTab] = useState<'draft' | 'table' | 'disputes' | 'yosef' | 'saeed'>('draft');
  // Answers typed into Adam's questions form, keyed by question id.
  const [ans, setAns] = useState<Record<string, string>>({});

  // Adam's requests for the OTHER documents of this case. A request belongs to
  // one document, and the screen opens on the newest document — so a request
  // sent a moment ago for another document would otherwise look as if it was
  // gone (and get sent again).
  const [others, setOthers] = useState<AdamJob[]>([]);

  const refresh = useCallback(async () => {
    try {
      const [mine, all] = await Promise.all([latestAdamJob(caseId, documentId), caseAdamJobs(caseId)]);
      setJob(mine);
      const seen = new Set<string>();
      setOthers(
        all.filter((j) => {
          const d = String(j.documentId || '');
          if (!d || d === String(documentId || '') || seen.has(d)) return false;
          seen.add(d); // newest request per document
          return j.status !== 'error';
        }),
      );
    } finally {
      setLoaded(true);
    }
  }, [caseId, documentId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);
  // Poll while Adam has the request.
  const live = (j: AdamJob | null) => !!j && ['pending', 'working', 'question', 'answered'].includes(j.status);
  const anyLive = live(job) || others.some(live);
  useEffect(() => {
    if (!anyLive) return;
    const t = setInterval(() => void refresh(), 15000);
    return () => clearInterval(t);
  }, [anyLive, refresh]);

  const send = async () => {
    setBusy(true);
    try {
      const j = await sendToAdam(buildPackage(req.trim()));
      if (j) setJob(j);
      setAskOpen(false);
      setReq('');
    } finally {
      setBusy(false);
    }
  };
  const submitAnswers = async () => {
    if (!job) return;
    setBusy(true);
    try {
      const j = await answerAdam(job.id, ans);
      if (j) {
        setJob(j);
        setAns({});
      }
    } finally {
      setBusy(false);
    }
  };
  const apply = async () => {
    if (!job || !job.result) return;
    setBusy(true);
    try {
      const j = await applyAdamDraft(job.id);
      if (j) {
        setJob(j);
        onApplied?.(job.result.draft);
      }
    } finally {
      setBusy(false);
    }
  };
  const cancel = async () => {
    if (!job) return;
    setBusy(true);
    try {
      await cancelAdamJob(job.id);
      await refresh();
    } finally {
      setBusy(false);
    }
  };

  const r = job?.status === 'done' ? job.result : null;
  const open = job && (job.status === 'pending' || job.status === 'working' || job.status === 'answered');
  const asking = job?.status === 'question' && !!job.questions?.length;

  return (
    <section className={'adam-box ' + className} dir={langDir(lang)} lang={lang}>
      <header className="adam-top">
        <span className="adam-mark" aria-hidden>
          <i className="fas fa-user-tie" />
        </span>
        <b className="adam-h">{L.title}</b>
        {job && <span className={'adam-state adam-s-' + job.status}>{statusLabel(job.status, lang)}</span>}
      </header>

      {!loaded ? null : asking ? (
        <div className="adam-qs">
          <b className="adam-qs-h">
            <i className="fas fa-circle-question" aria-hidden /> {L.qTitle}
          </b>
          {job!.questions!.map((q, i) => (
            <label key={q.id} className="adam-q">
              <span>
                {i + 1}. {q.q}
              </span>
              {q.hint && <small>{q.hint}</small>}
              <textarea
                rows={2}
                value={ans[q.id] || ''}
                placeholder={L.qPh}
                onChange={(e) => setAns((p) => ({ ...p, [q.id]: e.target.value }))}
              />
            </label>
          ))}
          <div className="adam-acts">
            <button type="button" className="adam-go" disabled={busy} onClick={submitAnswers}>
              <i className="fas fa-paper-plane" aria-hidden /> {busy ? L.sending : L.qSend}
            </button>
            <button type="button" className="adam-link" disabled={busy} onClick={cancel}>
              {L.cancel}
            </button>
          </div>
        </div>
      ) : open ? (
        <div className="adam-wait">
          <i className={'fas ' + (job!.status === 'working' ? 'fa-spinner fa-spin' : 'fa-hourglass-half')} aria-hidden />
          <span>{job!.status === 'working' ? job!.note || L.working : job!.status === 'answered' ? L.answered : L.pending}</span>
          <button type="button" className="adam-link" disabled={busy} onClick={cancel}>
            {L.cancel}
          </button>
        </div>
      ) : r ? (
        <>
          {r.summary && <p className="adam-sum" dir={lang === 'en' ? 'auto' : undefined}>{r.summary}</p>}
          <nav className="adam-tabs" role="tablist">
            {(Object.keys(L.tabs) as (keyof typeof L.tabs)[]).map((k) => (
              <button key={k} type="button" role="tab" aria-selected={tab === k} className={'adam-tab' + (tab === k ? ' adam-on' : '')} onClick={() => setTab(k)}>
                {L.tabs[k]}
                {k === 'disputes' && r.disputes?.length ? <em>{r.disputes.length}</em> : null}
              </button>
            ))}
          </nav>
          <div className="adam-body" dir={lang === 'en' ? 'auto' : undefined}>
            {tab === 'draft' && (
              <>
                <pre className="adam-text">{r.draft}</pre>
                {!!r.toVerify?.length && (
                  <div className="adam-verify">
                    <b>{L.toVerify}</b>
                    <ul>
                      {r.toVerify.map((x, i) => (
                        <li key={i}>{x}</li>
                      ))}
                    </ul>
                  </div>
                )}
                {r.devilsAdvocate && (
                  <div className="adam-verify adam-devil">
                    <b>{L.devil}</b>
                    <p>{r.devilsAdvocate}</p>
                  </div>
                )}
              </>
            )}
            {tab === 'table' &&
              (r.comparison?.length ? (
                <div className="adam-scroll">
                  <table className="adam-grid">
                    <thead>
                      <tr>
                        {L.cols.map((c) => (
                          <th key={c}>{c}</th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {r.comparison.map((x, i) => (
                        <tr key={i}>
                          <td>{x.claim}</td>
                          <td>{x.adam || '—'}</td>
                          <td>{x.yosef || '—'}</td>
                          <td>{x.saeed || '—'}</td>
                          <td>{x.assessment || '—'}</td>
                          <td>{x.recommendation || '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <p className="adam-sum">{L.none}</p>
              ))}
            {tab === 'disputes' &&
              (r.disputes?.length ? (
                <ol className="adam-disputes">
                  {r.disputes.map((d, i) => (
                    <li key={i}>
                      <b>{d.point}</b>
                      {d.adam && <span><i>{p('אדם', 'آدم', 'Adam')}:</i> {d.adam}</span>}
                      {d.yosef && <span><i>{p('יוסף', 'يوسف', 'Yosef')}:</i> {d.yosef}</span>}
                      {d.saeed && <span><i>{p('סעיד', 'سعيد', 'Saeed')}:</i> {d.saeed}</span>}
                    </li>
                  ))}
                </ol>
              ) : (
                <p className="adam-sum">{L.none}</p>
              ))}
            {tab === 'yosef' && <pre className="adam-text">{r.yosef || L.none}</pre>}
            {tab === 'saeed' && <pre className="adam-text">{r.saeed || L.none}</pre>}
          </div>
          <div className="adam-acts">
            <button type="button" className="adam-go" onClick={() => onOpenWord(r.draft)}>
              <i className="far fa-file-word" aria-hidden /> {L.word}
            </button>
            <button type="button" className="adam-go" disabled={busy || !!r.appliedAt} onClick={apply}>
              <i className={'fas ' + (r.appliedAt ? 'fa-check' : 'fa-file-import')} aria-hidden /> {r.appliedAt ? L.applied : L.apply}
            </button>
            <button type="button" className="adam-go adam-go2" onClick={() => setAskOpen((v) => !v)}>
              <i className="fas fa-rotate" aria-hidden /> {L.again}
            </button>
          </div>
        </>
      ) : (
        <>
          <p className="adam-sum">{job?.status === 'error' ? `${L.error} ${job.note}` : L.intro}</p>
          {!askOpen && (
            <div className="adam-acts">
              <button type="button" className="adam-go" onClick={() => setAskOpen(true)}>
                <i className="fas fa-paper-plane" aria-hidden /> {L.ask}
              </button>
            </div>
          )}
        </>
      )}

      {loaded && others.length > 0 && (
        <ul className="adam-others">
          {others.map((o) => (
            <li key={o.id}>
              <i
                className={
                  'fas ' +
                  (o.status === 'done' ? 'fa-circle-check' : o.status === 'question' ? 'fa-circle-question' : 'fa-spinner fa-spin')
                }
                aria-hidden
              />
              <span>
                {(o.status === 'done'
                  ? p('טיוטת אדם מוכנה למסמך: ', 'مسودة آدم جاهزة للمستند: ', "Adam's draft is ready for the document: ")
                  : o.status === 'question'
                    ? p('אדם מחכה לתשובות שלך במסמך: ', 'آدم ينتظر إجاباتك في المستند: ', 'Adam is waiting for your answers on the document: ')
                    : p('אדם עובד כעת על מסמך אחר בתיק: ', 'آدم يعمل الآن على مستند آخر في هذا الملف: ', 'Adam is now working on another document of this case: ')) + (o.title || o.documentId || '')}
              </span>
              {onShowDocument && o.documentId && (
                <button type="button" className="adam-link" onClick={() => onShowDocument(String(o.documentId))}>
                  {p('הצג', 'عرض', 'Show')}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}

      {askOpen && (
        <div className="adam-ask">
          <textarea value={req} onChange={(e) => setReq(e.target.value)} placeholder={L.placeholder} rows={3} />
          <div className="adam-acts">
            <button type="button" className="adam-go" disabled={busy} onClick={send}>
              <i className="fas fa-paper-plane" aria-hidden /> {busy ? L.sending : L.ask}
            </button>
            <button type="button" className="adam-link" onClick={() => setAskOpen(false)}>
              {p('סגור', 'إغلاق', 'Close')}
            </button>
          </div>
        </div>
      )}
    </section>
  );
}

function statusLabel(s: AdamJob['status'], lang: Lang): string {
  const he = { pending: 'ממתין', working: 'בעבודה', question: 'שאלות אליך', answered: 'נענה', done: 'מוכן', error: 'שגיאה', cancelled: 'בוטל' };
  const a = { pending: 'بالانتظار', working: 'قيد العمل', question: 'أسئلة لك', answered: 'تمّت الإجابة', done: 'جاهز', error: 'خطأ', cancelled: 'ملغى' };
  const en = { pending: 'Pending', working: 'In progress', question: 'Questions for you', answered: 'Answered', done: 'Ready', error: 'Error', cancelled: 'Cancelled' };
  return pick(lang, he, a, en)[s];
}
