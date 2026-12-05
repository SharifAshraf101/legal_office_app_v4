'use client';

// Fills one form template, step by step:
//   client → case / proceeding → the details still missing → preview → produce.
// What the system already holds is taken from the client's card, the case and
// the office's details; only the rest is asked. Every value keeps its origin,
// and the preview marks it, so the details can be checked before the document
// is produced.

import { useMemo, useRef, useState } from 'react';
import { useAppState } from '@/hooks/useAppState';
import { useT } from '@/hooks/useT';
import { pick } from '@/lib/translations';
import { nextCaseId } from '@/lib/cases';
import { clientSearchText, nextClientId } from '@/lib/clients';
import { convertToPdfViaWorker, uploadDocumentViaWorker } from '@/lib/cloudflare';
import { isOfficeDevice } from '@/lib/device';
import { saveDocumentToLegalOfficeFolder } from '@/lib/disk';
import { fillDocx } from '@/lib/docxFill';
import { buildDocx } from '@/lib/docxWriter';
import { nextDocumentNumber } from '@/lib/documents';
import { isFileSystemAccessAvailable } from '@/lib/dropbox';
import {
  activeFields,
  displayValue,
  loadOfficeProfile,
  prefill,
  renderTemplate,
  saveOfficeProfile,
  toDocxParagraphs,
  type FieldSource,
  type FormField,
  type FormTemplate,
  type FormValues,
  type OfficeProfile,
  type ValueOrigin,
} from '@/lib/formTemplates';
import { isOperatorOffice } from '@/lib/officeToken';
import type { Case, Client, DocumentRecord, TimelineItem } from '@/types';

type Step = 'client' | 'case' | 'details' | 'preview' | 'done';
type FileTo = 'case' | 'client' | 'none';

/** Asked for a NEW client / proceeding even when the template has no use for
 *  them, so the record that gets created is a usable one. */
const NEW_CLIENT_EXTRA: FormField[] = [
  { key: 'client_name', label: 'שם הלקוח', labelAr: 'اسم الموكل', labelEn: 'Client name', source: 'client', prop: 'name', required: true, kind: 'text' },
  { key: 'client_id', label: 'תעודת זהות', labelAr: 'رقم الهوية', labelEn: 'ID number', source: 'client', prop: 'idNumber', required: false, kind: 'text' },
  { key: 'client_phone', label: 'טלפון', labelAr: 'هاتف', labelEn: 'Phone', source: 'client', prop: 'phone', required: false, kind: 'text' },
  { key: 'client_address', label: 'כתובת הלקוח', labelAr: 'عنوان الموكل', labelEn: 'Client address', source: 'client', prop: 'address', required: false, kind: 'text' },
];
const NEW_CASE_EXTRA: FormField[] = [
  { key: 'case_title', label: 'נושא התיק / ההליך', labelAr: 'موضوع الملف', labelEn: 'Subject of the case / proceeding', source: 'case', prop: 'title', required: true, kind: 'text' },
  { key: 'case_court', label: 'ערכאה', labelAr: 'المحكمة', labelEn: 'Court', source: 'case', prop: 'court', required: false, kind: 'text' },
  { key: 'case_number', label: 'מספר ההליך', labelAr: 'رقم الإجراء', labelEn: 'Proceeding number', source: 'case', prop: 'caseNumber', required: false, kind: 'text' },
];

const SOURCES: FieldSource[] = ['client', 'case', 'office', 'input'];

function downloadBlob(blob: Blob, name: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

export function FormWizard({ tpl, onBack, onClose }: { tpl: FormTemplate; onBack: () => void; onClose: () => void }) {
  const { state, dispatch } = useAppState();
  const { lang } = useT();
  const ar = lang === 'ar';
  const L = (he: string, arText: string, en: string) => pick(lang, he, arText, en);
  const fieldLabel = (fl: FormField) => pick(lang, fl.label, fl.labelAr, fl.labelEn || fl.label);

  const [step, setStep] = useState<Step>('client');
  const [clientMode, setClientMode] = useState<'existing' | 'new'>('existing');
  const [clientId, setClientId] = useState('');
  const [clientQuery, setClientQuery] = useState('');
  const [caseMode, setCaseMode] = useState<'existing' | 'new' | 'none'>(tpl.caseNeed === 'required' ? 'existing' : 'none');
  const [caseId, setCaseId] = useState('');
  const [edits, setEdits] = useState<Record<string, string>>({});
  const [showAll, setShowAll] = useState(false);
  const [format, setFormat] = useState<'word' | 'pdf'>('word');
  const [fileTo, setFileTo] = useState<FileTo>('client');
  const [updateCards, setUpdateCards] = useState(true);
  const [busy, setBusy] = useState(false);
  const [doneNote, setDoneNote] = useState('');
  // Records created by a first attempt are reused if producing is tried again.
  const created = useRef<{ client?: Client; caseObj?: Case }>({});

  const usesCase = tpl.caseNeed !== 'none';
  const withCase = usesCase && caseMode !== 'none';
  const client = clientMode === 'existing' ? state.clients.find((c) => c.id === clientId) ?? null : null;
  const caseObj = withCase && caseMode === 'existing' ? state.casesArr.find((c) => c.id === caseId) ?? null : null;
  const clientCases = useMemo(
    () => (client ? state.casesArr.filter((c) => c.clientId === client.id) : []),
    [client, state.casesArr],
  );

  const office: OfficeProfile = useMemo(() => {
    const saved = loadOfficeProfile();
    return {
      ...saved,
      officeName: state.officeName || saved.officeName,
      officeAddress: state.officeAddress || saved.officeAddress,
    };
  }, [state.officeName, state.officeAddress]);

  /** Every field of this run: the template's, plus what a new record needs. */
  const fields = useMemo(() => {
    const list = [...activeFields(tpl, withCase)];
    const add = (extra: FormField[]) => {
      for (const fl of extra) if (!list.some((x) => x.key === fl.key)) list.push(fl);
    };
    if (clientMode === 'new') add(NEW_CLIENT_EXTRA);
    if (withCase && caseMode === 'new') add(NEW_CASE_EXTRA);
    return list.map((fl) => {
      // A record being created must at least have its name / subject.
      const must =
        (clientMode === 'new' && fl.key === 'client_name') || (withCase && caseMode === 'new' && fl.key === 'case_title');
      return must ? { ...fl, required: true } : fl;
    });
  }, [tpl, withCase, clientMode, caseMode]);

  /** What the system holds, before anything is typed. */
  const base: FormValues = useMemo(
    () => prefill({ ...tpl, fields }, { client, caseObj, office }),
    [tpl, fields, client, caseObj, office],
  );

  /** The values as they stand: on record, unless typed over. */
  const values: FormValues = useMemo(() => {
    const out: FormValues = {};
    for (const fl of fields) {
      const typed = edits[fl.key];
      const held = base[fl.key];
      if (typed !== undefined && typed.trim() !== (held?.value ?? '')) {
        if (typed.trim()) out[fl.key] = { value: typed.trim(), origin: 'entered' };
      } else if (held) out[fl.key] = held;
    }
    return out;
  }, [fields, edits, base]);

  const missing = fields.filter((fl) => fl.required && !values[fl.key]?.value);
  /** Asked in the completion window: what is not on record, and what is typed
   *  for this form anyway. */
  const asked = fields.filter((fl) => showAll || fl.source === 'input' || base[fl.key]?.origin === 'entered' || !base[fl.key]);
  const held = fields.filter((fl) => base[fl.key] && base[fl.key].origin !== 'entered');

  const steps: Array<{ id: Step; label: string }> = [
    { id: 'client', label: L('לקוח', 'الموكل', 'Client') },
    ...(usesCase ? [{ id: 'case' as Step, label: L('תיק / הליך', 'ملف / إجراء', 'Case / proceeding') }] : []),
    { id: 'details', label: L('השלמת פרטים', 'استكمال البيانات', 'Complete details') },
    { id: 'preview', label: L('תצוגה מקדימה והפקה', 'معاينة وإصدار', 'Preview and produce') },
  ];
  const stepIndex = steps.findIndex((s) => s.id === step);

  const originLabel = (o: ValueOrigin | 'missing') =>
    o === 'client'
      ? L('מכרטיס הלקוח', 'من بطاقة الموكل', 'From the client card')
      : o === 'case'
        ? L('מהתיק', 'من الملف', 'From the case')
        : o === 'office'
          ? L('מפרטי המשרד', 'من بيانات المكتب', 'From the office details')
          : o === 'entered'
            ? L('הוזן עכשיו', 'أُدخل الآن', 'Entered now')
            : L('חסר', 'ناقص', 'Missing');
  const sourceTitle = (s: FieldSource) =>
    s === 'client'
      ? L('פרטי הלקוח', 'بيانات الموكل', 'Client details')
      : s === 'case'
        ? L('פרטי התיק / ההליך', 'بيانات الملف / الإجراء', 'Case / proceeding details')
        : s === 'office'
          ? L('פרטי המשרד ועורך הדין', 'بيانات المكتب والمحامي', 'Office and lawyer details')
          : L('פרטי הטופס', 'بيانات النموذج', 'Form details');

  const goFromClient = () => {
    if (clientMode === 'existing' && !client) {
      window.alert(L('יש לבחור לקוח או לסמן "לקוח חדש".', 'اختر موكلاً أو حدّد «موكل جديد».', 'Choose a client or select "New client".'));
      return;
    }
    if (clientMode === 'new' && caseMode === 'existing') setCaseMode(tpl.caseNeed === 'required' ? 'new' : 'none');
    setStep(usesCase ? 'case' : 'details');
  };
  const goFromCase = () => {
    if (caseMode === 'existing' && !caseObj) {
      window.alert(L('יש לבחור תיק, או לסמן הליך חדש.', 'اختر ملفاً أو حدّد إجراءً جديداً.', 'Choose a case, or select a new proceeding.'));
      return;
    }
    setFileTo(caseMode === 'none' ? 'client' : 'case');
    setStep('details');
  };
  const goFromDetails = () => {
    if (missing.length) {
      window.alert(
        L('חסרים פרטי חובה: ', 'بيانات إلزامية ناقصة: ', 'Required details are missing: ') + missing.map((fl) => fieldLabel(fl)).join(', '),
      );
      return;
    }
    setStep('preview');
  };

  const val = (key: string) => values[key]?.value ?? '';
  const isBlankOnRecord = (rec: unknown, prop: string) => {
    const v = (rec as Record<string, unknown>)[prop];
    return v === undefined || v === null || v === '' || v === 0;
  };

  /** Create the new records, and write newly learnt details onto the cards. */
  const settleRecords = (): { client: Client; caseObj: Case | null } => {
    let c = client ?? created.current.client ?? null;
    let clients = state.clients;
    if (!c) {
      c = {
        id: nextClientId(state.clients),
        name: val('client_name'),
        nameAr: '',
        phone: val('client_phone'),
        email: '',
        idNumber: val('client_id'),
        address: val('client_address'),
        addressAr: val('client_address'),
        notes: '',
        notesAr: '',
        photoUrl: '',
        photoIcon: '\u{1F464}',
      };
      created.current.client = c;
      clients = [c, ...clients];
      dispatch({ type: 'SET_CLIENTS', clients });
    } else if (client && updateCards) {
      // Only blanks are filled; a detail already on the card is never replaced.
      const patch: Record<string, string> = {};
      for (const fl of fields) {
        if (fl.source !== 'client' || !fl.prop || !values[fl.key] || values[fl.key].origin !== 'entered') continue;
        if (isBlankOnRecord(client, fl.prop)) patch[fl.prop] = values[fl.key].value;
      }
      if (Object.keys(patch).length) {
        c = { ...client, ...patch } as Client;
        const next = c;
        dispatch({ type: 'SET_CLIENTS', clients: clients.map((x) => (x.id === next.id ? next : x)) });
      }
    }

    let k: Case | null = caseObj ?? created.current.caseObj ?? null;
    if (withCase && !k) {
      const fee = Number(val('fee_amount')) || 0;
      k = {
        id: nextCaseId(state.casesArr),
        clientId: c.id,
        caseNumber: val('case_number'),
        title: val('case_title'),
        titleAr: val('case_title'),
        status: 'active',
        description: '',
        descriptionAr: '',
        court: val('case_court'),
        courtAr: val('case_court'),
        agreedFee: fee,
        lastHearing: '',
      };
      created.current.caseObj = k;
      const entry: TimelineItem = {
        id: 'NOTE-NEW-' + Date.now(),
        caseId: k.id,
        type: 'note',
        title: 'פתיחת תיק',
        titleAr: 'فتح ملف',
        date: new Date().toISOString().slice(0, 10),
        description: 'נפתח תיק חדש מתוך טופס: ' + tpl.title,
        descriptionAr: 'فُتح ملف جديد من النموذج: ' + tpl.title,
      };
      dispatch({ type: 'SET_CASES', cases: [...state.casesArr, k] });
      dispatch({ type: 'SET_TIMELINE', timeline: [...state.timelineItems, entry] });
    } else if (caseObj && updateCards) {
      const patch: Record<string, string | number> = {};
      for (const fl of fields) {
        if (fl.source !== 'case' || !fl.prop || !values[fl.key] || values[fl.key].origin !== 'entered') continue;
        if (!isBlankOnRecord(caseObj, fl.prop)) continue;
        patch[fl.prop] = fl.kind === 'money' ? Number(values[fl.key].value) || 0 : values[fl.key].value;
        if (fl.prop === 'title') patch.titleAr = values[fl.key].value;
        if (fl.prop === 'court') patch.courtAr = values[fl.key].value;
      }
      if (Object.keys(patch).length) {
        k = { ...caseObj, ...patch } as Case;
        const next = k;
        dispatch({ type: 'SET_CASES', cases: state.casesArr.map((x) => (x.id === next.id ? next : x)) });
      }
    }

    // The lawyer's details are typed once and offered again next time.
    const profile: Record<string, string> = {};
    for (const fl of fields) {
      if (fl.source === 'office' && fl.prop && values[fl.key]?.origin === 'entered') profile[fl.prop] = values[fl.key].value;
    }
    if (Object.keys(profile).length) saveOfficeProfile(profile);
    return { client: c, caseObj: withCase ? k : null };
  };

  const buildWord = async (): Promise<Blob> => {
    if (tpl.file) {
      const res = await fetch(tpl.file);
      if (!res.ok) throw new Error('template file not found');
      const shown: Record<string, string> = {};
      for (const fl of fields) if (values[fl.key]) shown[fl.key] = displayValue(fl, values[fl.key].value);
      return fillDocx(await res.arrayBuffer(), shown);
    }
    return buildDocx(toDocxParagraphs(renderTemplate({ ...tpl, fields }, values)));
  };

  const produce = async () => {
    if (busy) return;
    setBusy(true);
    try {
      const safe = (s: string) => s.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 100);
      const baseName = safe(tpl.title + ' - ' + (val('client_name') || 'לקוח'));
      let blob = await buildWord();
      let ext = 'docx';
      if (format === 'pdf') {
        const pdf = await convertToPdfViaWorker(new File([blob], baseName + '.docx', { type: blob.type }));
        if (pdf.ok) {
          blob = pdf.pdf;
          ext = 'pdf';
        } else if (
          !window.confirm(
            pdf.reason === 'unavailable'
              ? L('הפקת PDF אינה זמינה למשרד זה כרגע. להפיק את המסמך כקובץ Word?', 'إصدار PDF غير متاح لهذا المكتب حالياً. هل تُصدر المستند كملف Word؟', 'PDF output is not available for this office at the moment. Produce the document as a Word file?')
              : L('המרת המסמך ל-PDF נכשלה. להפיק אותו כקובץ Word?', 'فشل تحويل المستند إلى PDF. هل تُصدره كملف Word؟', 'Converting the document to PDF failed. Produce it as a Word file?'),
          )
        ) {
          return;
        }
      }
      const rec = settleRecords();
      const file = new File([blob], baseName + '.' + ext, {
        type: ext === 'pdf' ? 'application/pdf' : blob.type,
      });
      downloadBlob(file, file.name);

      if (fileTo === 'none') {
        setDoneNote(L('המסמך הופק והורד למחשב. הוא לא נרשם במערכת.', 'صدر المستند ونُزّل إلى الجهاز. لم يُسجَّل في النظام.', 'The document was produced and downloaded to the computer. It was not recorded in the system.'));
        setStep('done');
        return;
      }
      const target = fileTo === 'case' ? rec.caseObj : null;
      const docId = nextDocumentNumber(state.documentsArr);
      let relativePath = '';
      let failure = '';
      if (isOperatorOffice() && isOfficeDevice() && isFileSystemAccessAvailable()) {
        const saved = await saveDocumentToLegalOfficeFolder(file, {
          caseId: target?.id,
          clientId: rec.client.id,
          caseObj: target,
          client: rec.client,
          lang,
          docId,
        });
        if (saved) relativePath = saved.relativePath;
        else failure = L('שמירת הקובץ לתיקייה המקומית בוטלה או נכשלה.', 'أُلغي حفظ الملف في المجلد المحلي أو فشل.', 'Saving the file to the local folder was cancelled or failed.');
      } else {
        const up = await uploadDocumentViaWorker(file, { client: rec.client, caseObj: target, lang, docId });
        if (up.ok) relativePath = up.relativePath;
        else failure = up.error;
      }
      if (!relativePath) {
        setDoneNote(
          L('המסמך הופק והורד למחשב, אך רישומו במערכת נכשל: ', 'صدر المستند ونُزّل إلى الجهاز، لكن تسجيله في النظام فشل: ', 'The document was produced and downloaded to the computer, but recording it in the system failed: ') + failure,
        );
        setStep('done');
        return;
      }
      const doc: DocumentRecord = {
        id: docId,
        caseId: target?.id,
        clientId: rec.client.id,
        title: tpl.title,
        titleAr: tpl.title,
        description: 'הופק מעמוד הטפסים השימושיים',
        descriptionAr: 'صدر من صفحة النماذج المفيدة',
        fileName: file.name,
        relativePath,
        date: new Date().toISOString().slice(0, 10),
        uploadedAt: new Date().toISOString(),
        type: file.type,
        size: file.size,
      };
      dispatch({ type: 'SET_DOCUMENTS', documents: [...state.documentsArr, doc] });
      setDoneNote(
        target
          ? L(`המסמך הופק, הורד למחשב ונרשם בתיק ${target.id} (${docId}).`, `صدر المستند ونُزّل وسُجّل في الملف ${target.id} (${docId}).`, `The document was produced, downloaded to the computer and recorded in case ${target.id} (${docId}).`)
          : L(`המסמך הופק, הורד למחשב ונרשם בכרטיס הלקוח ${rec.client.id} (${docId}).`, `صدر المستند ونُزّل وسُجّل في بطاقة الموكل ${rec.client.id} (${docId}).`, `The document was produced, downloaded to the computer and recorded on the client card ${rec.client.id} (${docId}).`),
      );
      setStep('done');
    } catch (e) {
      console.warn('[forms] producing the document failed', e);
      window.alert(L('הפקת המסמך נכשלה. נסה שוב.', 'فشل إصدار المستند. حاول مجدداً.', 'Producing the document failed. Try again.'));
    } finally {
      setBusy(false);
    }
  };

  const fieldInput = (fl: FormField) => {
    const current = edits[fl.key] ?? base[fl.key]?.value ?? '';
    const set = (v: string) => setEdits((e) => ({ ...e, [fl.key]: v }));
    const origin = base[fl.key] && edits[fl.key] === undefined ? base[fl.key].origin : null;
    return (
      <label key={fl.key} className={'uf-field' + (fl.kind === 'textarea' ? ' wide' : '')}>
        <span className="uf-field-l">
          {fieldLabel(fl)}
          {fl.required && <em> *</em>}
          {origin && origin !== 'entered' && <small className={'uf-o uf-o-' + origin}>{originLabel(origin)}</small>}
        </span>
        {fl.kind === 'textarea' ? (
          <textarea rows={5} value={current} onChange={(e) => set(e.target.value)} />
        ) : (
          <input
            type={fl.kind === 'date' ? 'date' : fl.kind === 'money' ? 'number' : 'text'}
            min={fl.kind === 'money' ? 0 : undefined}
            value={current}
            onChange={(e) => set(e.target.value)}
          />
        )}
      </label>
    );
  };

  const shownClients = useMemo(() => {
    const q = clientQuery.trim().toLowerCase();
    return state.clients.filter((c) => !q || clientSearchText(c).toLowerCase().includes(q)).slice(0, 40);
  }, [state.clients, clientQuery]);

  const rendered = step === 'preview' && !tpl.file ? renderTemplate({ ...tpl, fields }, values) : [];

  return (
    <div className="uf-wiz">
      <div className="uf-wiz-head">
        <button type="button" className="uf-back uf-back-inline" onClick={onBack}>
          <span>{L('לכל הטפסים', 'كل النماذج', 'All forms')}</span>
          <i className="fas fa-arrow-left" aria-hidden />
        </button>
        <h2 className="uf-wiz-h">{tpl.title}</h2>
      </div>

      {step !== 'done' && (
        <ol className="uf-steps">
          {steps.map((s, i) => (
            <li key={s.id} className={i === stepIndex ? 'on' : i < stepIndex ? 'past' : ''}>
              <b>{i + 1}</b>
              <span>{s.label}</span>
            </li>
          ))}
        </ol>
      )}

      {step === 'client' && (
        <section className="uf-panel">
          <div className="uf-opts">
            <button type="button" className={'uf-opt' + (clientMode === 'existing' ? ' on' : '')} onClick={() => setClientMode('existing')}>
              {L('לקוח קיים', 'موكل موجود', 'Existing client')}
            </button>
            <button
              type="button"
              className={'uf-opt' + (clientMode === 'new' ? ' on' : '')}
              onClick={() => {
                setClientMode('new');
                setClientId('');
              }}
            >
              {L('לקוח חדש', 'موكل جديد', 'New client')}
            </button>
          </div>
          {clientMode === 'existing' ? (
            <>
              <input
                className="uf-find"
                type="search"
                value={clientQuery}
                onChange={(e) => setClientQuery(e.target.value)}
                placeholder={L('חיפוש לקוח לפי שם, ת.ז. או טלפון...', 'ابحث عن موكل بالاسم أو الهوية أو الهاتف...', 'Search for a client by name, ID number or phone...')}
              />
              <div className="uf-picks">
                {shownClients.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    className={'uf-pick' + (c.id === clientId ? ' on' : '')}
                    onClick={() => {
                      setClientId(c.id);
                      setCaseId('');
                    }}
                  >
                    <b>{(ar && c.nameAr) || c.name}</b>
                    <span dir="ltr">{c.id}</span>
                    <span>{c.idNumber || ''}</span>
                  </button>
                ))}
                {shownClients.length === 0 && <p className="uf-none">{L('לא נמצאו לקוחות.', 'لم يُعثر على موكلين.', 'No clients found.')}</p>}
              </div>
            </>
          ) : (
            <p className="uf-hint">
              {L(
                'פרטי הלקוח החדש יתבקשו בשלב "השלמת פרטים", וכרטיס לקוח ייפתח עם הפקת המסמך.',
                'ستُطلب بيانات الموكل الجديد في مرحلة «استكمال البيانات»، وتُفتح له بطاقة عند إصدار المستند.',
                'The new client\'s details will be requested at the "Complete details" step, and a client card will be opened when the document is produced.',
              )}
            </p>
          )}
          <div className="uf-actions">
            <button type="button" className="uf-btn primary" onClick={goFromClient}>
              {L('המשך', 'متابعة', 'Continue')}
            </button>
          </div>
        </section>
      )}

      {step === 'case' && (
        <section className="uf-panel">
          <div className="uf-opts">
            {clientMode === 'existing' && (
              <button type="button" className={'uf-opt' + (caseMode === 'existing' ? ' on' : '')} onClick={() => setCaseMode('existing')}>
                {L('תיק קיים', 'ملف موجود', 'Existing case')}
              </button>
            )}
            <button
              type="button"
              className={'uf-opt' + (caseMode === 'new' ? ' on' : '')}
              onClick={() => {
                setCaseMode('new');
                setCaseId('');
              }}
            >
              {L('הליך חדש', 'إجراء جديد', 'New proceeding')}
            </button>
            {tpl.caseNeed === 'optional' && (
              <button
                type="button"
                className={'uf-opt' + (caseMode === 'none' ? ' on' : '')}
                onClick={() => {
                  setCaseMode('none');
                  setCaseId('');
                }}
              >
                {L('ללא תיק', 'بدون ملف', 'No case')}
              </button>
            )}
          </div>
          {caseMode === 'existing' && (
            <div className="uf-picks">
              {clientCases.map((c) => (
                <button key={c.id} type="button" className={'uf-pick' + (c.id === caseId ? ' on' : '')} onClick={() => setCaseId(c.id)}>
                  <b>{(ar && c.titleAr) || c.title || c.id}</b>
                  <span dir="ltr">{c.id}</span>
                  <span>{[c.court, c.caseNumber].filter(Boolean).join(' · ')}</span>
                </button>
              ))}
              {clientCases.length === 0 && (
                <p className="uf-none">{L('ללקוח זה אין תיקים. אפשר לבחור "הליך חדש".', 'لا ملفات لهذا الموكل. يمكن اختيار «إجراء جديد».', 'This client has no cases. You can choose "New proceeding".')}</p>
              )}
            </div>
          )}
          {caseMode === 'new' && (
            <p className="uf-hint">
              {L(
                'פרטי ההליך יתבקשו בשלב "השלמת פרטים", ותיק חדש ייפתח ללקוח עם הפקת המסמך.',
                'ستُطلب بيانات الإجراء في مرحلة «استكمال البيانات»، ويُفتح ملف جديد للموكل عند إصدار المستند.',
                'The proceeding\'s details will be requested at the "Complete details" step, and a new case will be opened for the client when the document is produced.',
              )}
            </p>
          )}
          <div className="uf-actions">
            <button type="button" className="uf-btn" onClick={() => setStep('client')}>
              {L('חזרה', 'رجوع', 'Back')}
            </button>
            <button type="button" className="uf-btn primary" onClick={goFromCase}>
              {L('המשך', 'متابعة', 'Continue')}
            </button>
          </div>
        </section>
      )}

      {step === 'details' && (
        <section className="uf-panel">
          {held.length > 0 && (
            <label className="uf-check">
              <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} />
              <span>
                {L(`להציג ולתקן גם את ${held.length} הפרטים שנשלפו מהמערכת`, `عرض وتعديل البيانات المسحوبة من النظام أيضاً (${held.length})`, `Also show and correct the ${held.length} details taken from the system`)}
              </span>
            </label>
          )}
          {asked.length === 0 && <p className="uf-hint">{L('כל הפרטים הדרושים לטופס כבר קיימים במערכת.', 'كل البيانات اللازمة للنموذج موجودة في النظام.', 'All the details the form needs are already in the system.')}</p>}
          {SOURCES.map((src) => {
            const list = asked.filter((fl) => fl.source === src);
            if (!list.length) return null;
            return (
              <div key={src} className="uf-sec">
                <h3>{sourceTitle(src)}</h3>
                <div className="uf-fields">{list.map(fieldInput)}</div>
              </div>
            );
          })}
          <div className="uf-actions">
            <button type="button" className="uf-btn" onClick={() => setStep(usesCase ? 'case' : 'client')}>
              {L('חזרה', 'رجوع', 'Back')}
            </button>
            <button type="button" className="uf-btn primary" onClick={goFromDetails}>
              {L('לתצוגה מקדימה', 'إلى المعاينة', 'To preview')}
            </button>
          </div>
        </section>
      )}

      {step === 'preview' && (
        <section className="uf-panel">
          <div className="uf-legend">
            {(['client', 'case', 'office', 'entered'] as ValueOrigin[]).map((o) => (
              <span key={o} className={'uf-o uf-o-' + o}>
                {originLabel(o)}
              </span>
            ))}
          </div>
          {tpl.file ? (
            <>
              <p className="uf-hint">
                {L(
                  'טופס זה ממולא על גבי קובץ ה-Word המקורי. להלן הפרטים שייכתבו בו ומקור כל אחד מהם.',
                  'يُملأ هذا النموذج فوق ملف Word الأصلي. فيما يلي البيانات التي ستُكتب فيه ومصدر كل منها.',
                  'This form is filled in on top of the original Word file. Below are the details that will be written in it and the source of each one.',
                )}
              </p>
              <div className="uf-vals">
                {fields.map((fl) => (
                  <div key={fl.key} className="uf-val">
                    <span>{fieldLabel(fl)}</span>
                    <b className={'uf-o uf-o-' + (values[fl.key]?.origin ?? 'missing')}>
                      {values[fl.key] ? displayValue(fl, values[fl.key].value) : '—'}
                    </b>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="uf-paper" dir="rtl">
              {rendered.map((b, i) =>
                b.t === 'gap' ? (
                  <div key={i} className="uf-p-gap" />
                ) : (
                  <p key={i} className={'uf-p uf-p-' + b.t}>
                    {b.t === 'sign' && <span className="uf-p-line" />}
                    {b.runs.map((r, j) =>
                      r.origin ? (
                        <mark key={j} className={'uf-o uf-o-' + r.origin} title={originLabel(r.origin)}>
                          {r.text}
                        </mark>
                      ) : (
                        <span key={j}>{r.text}</span>
                      ),
                    )}
                  </p>
                ),
              )}
            </div>
          )}

          <div className="uf-sec">
            <h3>{L('סוג הקובץ', 'نوع الملف', 'File type')}</h3>
            <div className="uf-opts">
              <button type="button" className={'uf-opt' + (format === 'word' ? ' on' : '')} onClick={() => setFormat('word')}>
                Word
              </button>
              <button type="button" className={'uf-opt' + (format === 'pdf' ? ' on' : '')} onClick={() => setFormat('pdf')}>
                PDF
              </button>
            </div>
          </div>
          <div className="uf-sec">
            <h3>{L('רישום המסמך', 'تسجيل المستند', 'Recording the document')}</h3>
            <div className="uf-opts">
              {withCase && (
                <button type="button" className={'uf-opt' + (fileTo === 'case' ? ' on' : '')} onClick={() => setFileTo('case')}>
                  {L('בתיק', 'في الملف', 'In the case')}
                </button>
              )}
              <button type="button" className={'uf-opt' + (fileTo === 'client' ? ' on' : '')} onClick={() => setFileTo('client')}>
                {L('בכרטיס הלקוח', 'في بطاقة الموكل', 'On the client card')}
              </button>
              <button type="button" className={'uf-opt' + (fileTo === 'none' ? ' on' : '')} onClick={() => setFileTo('none')}>
                {L('הורדה בלבד, ללא רישום', 'تنزيل فقط دون تسجيل', 'Download only, without recording')}
              </button>
            </div>
          </div>
          {(client || caseObj) && (
            <label className="uf-check">
              <input type="checkbox" checked={updateCards} onChange={(e) => setUpdateCards(e.target.checked)} />
              <span>
                {L(
                  'לעדכן את כרטיס הלקוח והתיק בפרטים שהושלמו עכשיו (רק שדות ריקים)',
                  'تحديث بطاقة الموكل والملف بالبيانات المستكملة الآن (الحقول الفارغة فقط)',
                  'Update the client card and the case with the details completed now (empty fields only)',
                )}
              </span>
            </label>
          )}
          <div className="uf-actions">
            <button type="button" className="uf-btn" onClick={() => setStep('details')} disabled={busy}>
              {L('חזרה לתיקון', 'رجوع للتعديل', 'Back to correct')}
            </button>
            <button type="button" className="uf-btn primary" onClick={() => void produce()} disabled={busy}>
              <i className={'fas ' + (busy ? 'fa-spinner fa-spin' : 'fa-file-export')} aria-hidden />
              <span>{busy ? L('מפיק...', 'جارٍ الإصدار...', 'Producing...') : L('הפקת המסמך', 'إصدار المستند', 'Produce the document')}</span>
            </button>
          </div>
        </section>
      )}

      {step === 'done' && (
        <section className="uf-panel uf-done">
          <i className="fas fa-circle-check" aria-hidden />
          <p>{doneNote}</p>
          <div className="uf-actions">
            <button type="button" className="uf-btn" onClick={onBack}>
              {L('טופס נוסף', 'نموذج آخر', 'Another form')}
            </button>
            <button type="button" className="uf-btn primary" onClick={onClose}>
              {L('סגירה', 'إغلاق', 'Close')}
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
