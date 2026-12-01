'use client';

import { useMemo, useState } from 'react';
import { useModalStack } from '@/hooks/useModalStack';
import { useT } from '@/hooks/useT';
import { FORM_FILES, FORM_TEMPLATES, type FormCat, type FormTemplate } from '@/lib/formTemplates';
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

const CATS: Array<{ key: 'all' | FormCat; he: string; ar: string }> = [
  { key: 'all', he: 'הכל', ar: 'الكل' },
  { key: 'family', he: 'משפחה ושרעי', ar: 'العائلة والشرعي' },
  { key: 'execution', he: 'הוצאה לפועל', ar: 'دائرة الإجراء' },
  { key: 'civil', he: 'בית משפט אזרחי', ar: 'المحكمة المدنية' },
  { key: 'notary', he: 'אישורים נוטריונים', ar: 'تصديقات كاتب العدل' },
  { key: 'general', he: 'כללי', ar: 'عام' },
];

/** "Useful forms" — opened from the home page (every design): a searchable,
 *  filterable page of downloadable forms. */
export function UsefulFormsModal() {
  const modalStack = useModalStack();
  const { lang } = useT();
  const ar = lang === 'ar';
  const [query, setQuery] = useState('');
  const [cat, setCat] = useState<'all' | FormCat>('all');
  const [openId, setOpenId] = useState<string | null>(null);
  const [active, setActive] = useState<FormTemplate | null>(null);
  const close = () => modalStack.close(modalStack.topId() ?? 0);

  const shown = useMemo(() => {
    const q = query.trim().toLowerCase();
    const operator = isOperatorOffice();
    return CATALOG.filter(
      (f) =>
        (!f.operatorOnly || operator) &&
        (cat === 'all' || f.cat === cat) && (!q || (f.title + ' ' + f.desc).toLowerCase().includes(q)),
    );
  }, [query, cat]);

  const soon = ar ? 'النموذج سيُضاف قريباً' : 'הטופס יתווסף בקרוב';
  const backLabel = ar ? 'رجوع' : 'חזרה';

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
            <span>{ar ? 'نماذج مفيدة' : 'טפסים שימושיים'}</span>
          </span>
          <h2 className="uf-h">{ar ? 'نماذج قانونية مفيدة' : 'טפסים משפטיים שימושיים'}</h2>
          <span className="uf-rule" aria-hidden />
          <p className="uf-sub">
            {ar
              ? 'نماذج المكتب حسب الموضوع – للتنزيل، وللتعبئة التلقائية من بيانات الموكل والملف.'
              : 'טפסי המשרד לפי נושא – להורדה, ולמילוי אוטומטי מפרטי הלקוח והתיק.'}
          </p>
          <label className="uf-search">
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder={ar ? 'ابحث عن نماذج...' : 'חפש טפסים...'}
              aria-label={ar ? 'بحث' : 'חיפוש'}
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
                {ar ? c.ar : c.he}
              </button>
            ))}
          </div>
        </div>
        <span className="uf-sep" aria-hidden />
        <p className="uf-note">
          <i className="fas fa-circle-info" aria-hidden />
          <span>
            {ar
              ? 'النماذج مقدَّمة كخدمة ولا تُعدّ استشارة قانونية. استخدامها على مسؤولية المستخدم وحده.'
              : 'הטפסים מוצעים כשירות ואינם מהווים ייעוץ משפטי. השימוש בהם הוא על אחריות המשתמש בלבד.'}
          </span>
        </p>
        {shown.length === 0 ? (
          <div className="uf-none">{ar ? 'لا توجد نماذج مطابقة.' : 'לא נמצאו טפסים מתאימים.'}</div>
        ) : (
          <div className="uf-grid">
            {shown.map((f) => (
              <article key={f.id} className="uf-card">
                <span className="uf-ico" aria-hidden>
                  <i className="far fa-file-lines" />
                </span>
                <h3 className="uf-title">{f.title}</h3>
                <p className={'uf-desc' + (openId === f.id ? ' open' : '')}>{f.desc}</p>
                <div className="uf-foot">
                  <button type="button" className="uf-more" onClick={() => setOpenId(openId === f.id ? null : f.id)}>
                    <span>{ar ? 'تفاصيل إضافية' : 'פרטים נוספים'}</span>
                    <i className={'fas ' + (openId === f.id ? 'fa-arrow-up' : 'fa-arrow-left')} aria-hidden />
                  </button>
                  {f.tpl ? (
                    <button type="button" className="uf-dl" onClick={() => setActive(f.tpl ?? null)}>
                      <i className="fas fa-pen-to-square" aria-hidden />
                      <span>{ar ? 'تعبئة وإصدار' : 'מילוי והפקה'}</span>
                    </button>
                  ) : f.file ? (
                    <a className="uf-dl" href={f.file} download={f.saveAs}>
                      <i className="fas fa-download" aria-hidden />
                      <span>{(ar ? 'تنزيل' : 'הורדה') + (f.file.endsWith('.pdf') ? ' · PDF' : ' · Word')}</span>
                    </a>
                  ) : (
                    <button type="button" className="uf-dl" aria-disabled="true" title={soon} onClick={(e) => e.preventDefault()}>
                      <i className="fas fa-clock" aria-hidden />
                      <span>{ar ? 'قريباً' : 'בקרוב'}</span>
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
  return lang === 'ar' ? 'نماذج مفيدة' : 'טפסים שימושיים';
}
