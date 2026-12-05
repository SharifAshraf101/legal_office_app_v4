'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { useModalStack } from '@/hooks/useModalStack';
import { useT } from '@/hooks/useT';
import { pick } from '@/lib/translations';
import { FORM_FILES, FORM_TEMPLATES, type FormCat, type FormTemplate } from '@/lib/formTemplates';
import {
  OFFICE_FORM_ACCEPT,
  OFFICE_FORM_MAX_BYTES,
  deleteOfficeForm,
  downloadOfficeForm,
  listOfficeForms,
  uploadOfficeForm,
  type OfficeForm,
} from '@/lib/officeForms';
import { isOperatorOffice } from '@/lib/officeToken';
import { FormWizard } from './FormWizard';
import { Modal } from './Modal';

interface CatalogItem {
  id: string;
  cat: FormCat;
  title: string;
  desc: string;
  /** Set when the form can be filled and produced. */
  tpl?: FormTemplate;
  /** Set when the original file can be downloaded. */
  file?: string;
  saveAs?: string;
  operatorOnly?: boolean;
}

/** The office's forms by subject, then the system-written sample templates. */
const CATALOG: CatalogItem[] = [
  ...FORM_FILES,
  ...FORM_TEMPLATES.map((tpl) => ({ id: tpl.id, cat: tpl.cat, title: tpl.title, desc: tpl.desc, tpl })),
];

const CATS: Array<{ key: 'all' | FormCat; he: string; ar: string; en: string }> = [
  { key: 'all', he: 'הכל', ar: 'الكل', en: 'All' },
  { key: 'family', he: 'משפחה ושרעי', ar: 'العائلة والشرعي', en: 'Family and Sharia' },
  { key: 'execution', he: 'הוצאה לפועל', ar: 'دائرة الإجراء', en: 'Execution Office' },
  { key: 'civil', he: 'בית משפט אזרחי', ar: 'المحكمة المدنية', en: 'Civil court' },
  { key: 'notary', he: 'אישורים נוטריונים', ar: 'تصديقات كاتب العدل', en: 'Notarial certifications' },
  { key: 'general', he: 'כללי', ar: 'عام', en: 'General' },
];

/** "Useful forms" — opened from the home page (every design): a searchable,
 *  filterable page of downloadable forms. */
export function UsefulFormsModal() {
  const modalStack = useModalStack();
  const { lang } = useT();
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState<'all' | FormCat>('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const [active, setActive] = useState<FormTemplate | null>(null);
  const close = () => modalStack.close(modalStack.topId() ?? 0);

  // The office's own forms: files it uploaded, kept in its own storage.
  const [own, setOwn] = useState<OfficeForm[]>([]);
  const [ownBusy, setOwnBusy] = useState(false);
  const [ownMsg, setOwnMsg] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    let alive = true;
    listOfficeForms().then((list) => {
      if (alive && list) setOwn(list);
    });
    return () => {
      alive = false;
    };
  }, []);

  const addOwn = async (file: File | undefined) => {
    if (!file) return;
    setOwnMsg('');
    if (file.size > OFFICE_FORM_MAX_BYTES) {
      setOwnMsg(pick(lang, 'הקובץ גדול מ-15 מ"ב.', 'الملف أكبر من 15 ميغابايت.', 'The file is larger than 15 MB.'));
      return;
    }
    const base = file.name.replace(/\.[^.]+$/, '');
    const title = (window.prompt(pick(lang, 'שם הטופס:', 'اسم النموذج:', 'Form name:'), base) || '').trim();
    if (!title) return;
    setOwnBusy(true);
    const r = await uploadOfficeForm(file, title);
    setOwnBusy(false);
    if (r.form) {
      setOwn((list) => [r.form as OfficeForm, ...list]);
      return;
    }
    const why: Record<string, [string, string, string]> = {
      unsupported_type: ['אפשר להעלות קובץ PDF או Word בלבד.', 'يمكن رفع ملف PDF أو Word فقط.', 'Only a PDF or Word file can be uploaded.'],
      file_too_large: ['הקובץ גדול מ-15 מ"ב.', 'الملف أكبر من 15 ميغابايت.', 'The file is larger than 15 MB.'],
      too_many_forms: ['הגעת למספר הטפסים המרבי (100).', 'بلغت الحد الأقصى لعدد النماذج (100).', 'You have reached the maximum number of forms (100).'],
      subscription_required: ['המנוי אינו פעיל – אי אפשר להוסיף טפסים.', 'الاشتراك غير فعّال – لا يمكن إضافة نماذج.', 'The subscription is not active – forms cannot be added.'],
    };
    const m = why[r.error || ''] || ['העלאת הטופס נכשלה. נסה שוב.', 'فشل رفع النموذج. حاول مرة أخرى.', 'Uploading the form failed. Try again.'];
    setOwnMsg(pick(lang, m[0], m[1], m[2]));
  };

  const removeOwn = async (f: OfficeForm) => {
    if (!window.confirm((pick(lang, 'למחוק את הטופס "', 'حذف النموذج "', 'Delete the form "')) + f.title + '"?')) return;
    if (await deleteOfficeForm(f.id)) setOwn((list) => list.filter((x) => x.id !== f.id));
    else setOwnMsg(pick(lang, 'מחיקת הטופס נכשלה.', 'فشل حذف النموذج.', 'Deleting the form failed.'));
  };

  const ownShown = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (cat !== 'all' && cat !== 'general') return [];
    return own.filter((f) => !q || f.title.toLowerCase().includes(q));
  }, [own, query, cat]);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const operator = isOperatorOffice();
    return CATALOG.filter(
      (f) =>
        (!f.operatorOnly || operator) &&
        (cat === 'all' || f.cat === cat) && (!q || (f.title + ' ' + f.desc).toLowerCase().includes(q)),
    );
  }, [query, cat]);

  const soon = pick(lang, 'הטופס יתווסף בקרוב', 'النموذج سيُضاف قريباً', 'The form will be added soon');
  const backLabel = pick(lang, 'חזרה', 'رجوع', 'Back');

  return (
    <Modal onClose={close} className="uf-modal" hideCloseX hideBackBtn fillWorkArea>
      {active ? (
        <div className="uf-page">
          <FormWizard key={active.id} tpl={active} onBack={() => setActive(null)} onClose={close} />
        </div>
      ) : (
      <div className="uf-page">
        <div className="uf-hero">
          <img src="/classic/modern-scales.png" alt="" className="uf-art" aria-hidden />
          <button type="button" className="uf-back" aria-label={backLabel} title={backLabel} onClick={close}>
            <span>{backLabel}</span>
            <i className="fas fa-arrow-left" aria-hidden />
          </button>
          <span className="uf-tag">
            <i className="far fa-file-lines" aria-hidden />
            <span>{pick(lang, 'טפסים שימושיים', 'نماذج مفيدة', 'Useful forms')}</span>
          </span>
          <h2 className="uf-h">{pick(lang, 'טפסים משפטיים שימושיים', 'نماذج قانونية مفيدة', 'Useful legal forms')}</h2>
          <span className="uf-rule" aria-hidden />
          <p className="uf-sub">
            {pick(
              lang,
              'טפסי המשרד לפי נושא – להורדה, ולמילוי אוטומטי מפרטי הלקוח והתיק.',
              'نماذج المكتب حسب الموضوع – للتنزيل، وللتعبئة التلقائية من بيانات الموكل والملف.',
              'The office\'s forms by subject – to download, and to fill in automatically from the client and case details.',
            )}
          </p>
          <label className="uf-search">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={pick(lang, 'חפש טפסים...', 'ابحث عن نماذج...', 'Search forms...')}
              aria-label={pick(lang, 'חיפוש', 'بحث', 'Search')}
            />
            <span className="uf-search-ico" aria-hidden>
              <i className="fas fa-magnifying-glass" />
            </span>
          </label>
          <div className="uf-cats">
            {CATS.map((c) => (
              <button
                key={c.key}
                type="button"
                className={'uf-cat' + (cat === c.key ? ' on' : '')}
                aria-pressed={cat === c.key}
                onClick={() => setCat(c.key)}
              >
                {pick(lang, c.he, c.ar, c.en)}
              </button>
            ))}
          </div>
        </div>
        <span className="uf-sep" aria-hidden />
        <p className="uf-note">
          <i className="fas fa-circle-info" aria-hidden />
          <span>
            {pick(
              lang,
              'הטפסים מוצעים כשירות ואינם מהווים ייעוץ משפטי. השימוש בהם הוא על אחריות המשתמש בלבד.',
              'النماذج مقدَّمة كخدمة ولا تُعدّ استشارة قانونية. استخدامها على مسؤولية المستخدم وحده.',
              'The forms are offered as a service and do not constitute legal advice. Using them is at the user\'s sole responsibility.',
            )}
          </span>
        </p>
        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 14, width: 'min(1080px, calc(100% - 64px))', margin: '14px auto 4px' }}>
          <input
            ref={fileRef}
            type="file"
            accept={OFFICE_FORM_ACCEPT}
            hidden
            onChange={(e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              void addOwn(f);
            }}
          />
          <button type="button" className="uf-dl" aria-disabled={ownBusy} onClick={() => !ownBusy && fileRef.current?.click()}>
            <i className={'fas ' + (ownBusy ? 'fa-spinner fa-spin' : 'fa-upload')} aria-hidden />
            <span>{ownBusy ? (pick(lang, 'מעלה...', 'جارٍ الرفع...', 'Uploading...')) : pick(lang, 'הוספת טופס של המשרד', 'إضافة نموذج خاص بالمكتب', 'Add an office form')}</span>
          </button>
          <span style={{ fontSize: 14, color: '#5b6b85' }}>
            {ownMsg || (pick(lang, 'קובץ PDF או Word – מוצג למשרד שלך בלבד.', 'ملف PDF أو Word – يظهر لمكتبك فقط.', 'PDF or Word file – shown to your office only.'))}
          </span>
        </div>
        {shown.length === 0 && ownShown.length === 0 ? (
          <div className="uf-none">{pick(lang, 'לא נמצאו טפסים מתאימים.', 'لا توجد نماذج مطابقة.', 'No matching forms found.')}</div>
        ) : (
          <div className="uf-grid">
            {ownShown.map((f) => (
              <article key={'own-' + f.id} className="uf-card">
                <span className="uf-ico" aria-hidden>
                  <i className="fas fa-building-columns" />
                </span>
                <h3 className="uf-title">{f.title}</h3>
                <p className="uf-desc">{pick(lang, 'טופס של המשרד', 'نموذج خاص بالمكتب', 'Office form')}</p>
                <div className="uf-foot">
                  <button type="button" className="uf-more" onClick={() => void removeOwn(f)}>
                    <i className="far fa-trash-can" aria-hidden />
                    <span>{pick(lang, 'מחיקה', 'حذف', 'Delete')}</span>
                  </button>
                  <button
                    type="button"
                    className="uf-dl"
                    onClick={async () => {
                      if (!(await downloadOfficeForm(f))) setOwnMsg(pick(lang, 'הורדת הטופס נכשלה.', 'فشل تنزيل النموذج.', 'Downloading the form failed.'));
                    }}
                  >
                    <i className="fas fa-download" aria-hidden />
                    <span>{(pick(lang, 'הורדה', 'تنزيل', 'Download')) + (f.ext === 'pdf' ? ' · PDF' : ' · Word')}</span>
                  </button>
                </div>
              </article>
            ))}
            {shown.map((f) => (
              <article key={f.id} className="uf-card">
                <span className="uf-ico" aria-hidden>
                  <i className="far fa-file-lines" />
                </span>
                <h3 className="uf-title">{f.title}</h3>
                <p className={'uf-desc' + (openId === f.id ? ' open' : '')}>{f.desc}</p>
                <div className="uf-foot">
                  <button type="button" className="uf-more" onClick={() => setOpenId(openId === f.id ? null : f.id)}>
                    <span>{pick(lang, 'פרטים נוספים', 'تفاصيل إضافية', 'More details')}</span>
                    <i className={'fas ' + (openId === f.id ? 'fa-arrow-up' : lang === 'en' ? 'fa-arrow-right' : 'fa-arrow-left')} aria-hidden />
                  </button>
                  {f.tpl ? (
                    <button type="button" className="uf-dl" onClick={() => setActive(f.tpl ?? null)}>
                      <i className="fas fa-pen-to-square" aria-hidden />
                      <span>{pick(lang, 'מילוי והפקה', 'تعبئة وإصدار', 'Fill in and produce')}</span>
                    </button>
                  ) : f.file ? (
                    <a className="uf-dl" href={f.file} download={f.saveAs}>
                      <i className="fas fa-download" aria-hidden />
                      <span>{(pick(lang, 'הורדה', 'تنزيل', 'Download')) + (f.file.endsWith('.pdf') ? ' · PDF' : ' · Word')}</span>
                    </a>
                  ) : (
                    <button type="button" className="uf-dl" aria-disabled="true" title={soon} onClick={(e) => e.preventDefault()}>
                      <i className="fas fa-clock" aria-hidden />
                      <span>{pick(lang, 'בקרוב', 'قريباً', 'Coming soon')}</span>
                    </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        )}
      </div>
      )}
    </Modal>
  );
}

export function usefulFormsLabel(lang: string): string {
  return lang === 'ar' ? 'نماذج مفيدة' : lang === 'en' ? 'Useful forms' : 'טפסים שימושיים';
}
