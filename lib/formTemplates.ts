// Form templates for the "useful forms" page.
//
// A template states, up front, which details its document needs: for every
// field — its name in the document, where the system may already hold it (the
// client's card, the case, the office's own details) or that it is typed for
// this form, whether it is required, and what kind of value it is. The page
// fills what is on record and asks only for the rest. Nothing is guessed.

import type { Case, Client } from '@/types';
import type { DocxParagraph } from './docxWriter';

export type FormCat = 'general' | 'execution' | 'family' | 'civil' | 'notary';

/** Where a field's value may come from. */
export type FieldSource = 'client' | 'case' | 'office' | 'input';
/** Where a value in a finished document actually came from. */
export type ValueOrigin = 'client' | 'case' | 'office' | 'entered';
export type FieldKind = 'text' | 'textarea' | 'date' | 'money';

export interface FormField {
  /** The field's name in the document: written there as {{key}}. */
  key: string;
  label: string;
  labelAr: string;
  labelEn?: string;
  source: FieldSource;
  /** The property holding it on the client / case / office record. */
  prop?: string;
  required: boolean;
  kind: FieldKind;
  /** A starting value for a typed field; 'today' is today's date. */
  def?: string;
}

export type BlockType = 'title' | 'heading' | 'p' | 'center' | 'sign' | 'gap';

export interface FormBlock {
  t: BlockType;
  text?: string;
  /** Leave the block out when this field has no value. */
  ifKey?: string;
}

export type CaseNeed = 'none' | 'optional' | 'required';

export interface FormTemplate {
  id: string;
  cat: FormCat;
  title: string;
  desc: string;
  caseNeed: CaseNeed;
  fields: FormField[];
  /** The wording, when the document is written by the system. */
  body: FormBlock[];
  /** Or: the office's own Word file (under /public), carrying {{key}} markers
   *  where the details go. When set, the file is filled and `body` is unused. */
  file?: string;
}

// ---- Fields shared by the templates ----------------------------------------

const f = (
  key: string,
  label: string,
  labelAr: string,
  source: FieldSource,
  kind: FieldKind,
  required: boolean,
  extra: Partial<FormField> = {},
): FormField => ({ key, label, labelAr, source, kind, required, ...extra });

const CLIENT_NAME = f('client_name', 'שם הלקוח', 'اسم الموكل', 'client', 'text', true, { prop: 'name', labelEn: 'Client name' });
const CLIENT_ID = f('client_id', 'תעודת זהות', 'رقم الهوية', 'client', 'text', true, { prop: 'idNumber', labelEn: 'ID number' });
const CLIENT_ADDRESS = f('client_address', 'כתובת הלקוח', 'عنوان الموكل', 'client', 'text', true, { prop: 'address', labelEn: 'Client address' });
const CASE_TITLE = f('case_title', 'נושא התיק / ההליך', 'موضوع الملف', 'case', 'text', true, { prop: 'title', labelEn: 'Subject of the case / proceeding' });
const CASE_COURT = f('case_court', 'ערכאה', 'المحكمة', 'case', 'text', true, { prop: 'court', labelEn: 'Court' });
const CASE_NUMBER = f('case_number', 'מספר ההליך', 'رقم الإجراء', 'case', 'text', true, { prop: 'caseNumber', labelEn: 'Proceeding number' });
const LAWYER_NAME = f('lawyer_name', 'שם עורך הדין', 'اسم المحامي', 'office', 'text', true, { prop: 'lawyerName', labelEn: 'Lawyer name' });
const LAWYER_LICENSE = f('lawyer_license', 'מספר רישיון', 'رقم الرخصة', 'office', 'text', true, { prop: 'lawyerLicense', labelEn: 'Licence number' });
const OFFICE_ADDRESS = f('office_address', 'כתובת המשרד', 'عنوان المكتب', 'office', 'text', true, { prop: 'officeAddress', labelEn: 'Office address' });
const DOC_DATE = f('date', 'תאריך המסמך', 'تاريخ المستند', 'input', 'date', true, { def: 'today', labelEn: 'Document date' });

// ---- The templates ----------------------------------------------------------
// SAMPLE wording, there to exercise the mechanism. The office's own approved
// forms replace these (same structure: fields + body).

export const FORM_TEMPLATES: FormTemplate[] = [
  {
    id: 'poa',
    cat: 'general',
    title: 'ייפוי כוח – נוסח לדוגמה',
    desc: 'ייפוי כוח לעורך הדין לייצוג הלקוח. פרטי הלקוח ועורך הדין נשלפים מהמערכת; יש להשלים את העניין ואת היקף ההרשאה.',
    caseNeed: 'optional',
    fields: [
      CLIENT_NAME,
      CLIENT_ID,
      CLIENT_ADDRESS,
      LAWYER_NAME,
      LAWYER_LICENSE,
      OFFICE_ADDRESS,
      { ...CASE_COURT, required: false },
      { ...CASE_NUMBER, required: false },
      f('matter', 'העניין שבו ניתן ייפוי הכוח', 'موضوع التوكيل', 'input', 'text', true, { labelEn: 'Matter the power of attorney is given for' }),
      f('scope', 'היקף ההרשאה', 'نطاق التوكيل', 'input', 'textarea', true, {
        labelEn: 'Scope of the authorisation',
        def:
          '1. לחתום על כל תביעה, בקשה, הגנה, ערעור וכל הליך אחר, ולהגישם.\n' +
          '2. להופיע בשמי בפני כל בית משפט, בית דין, רשות או גוף אחר.\n' +
          '3. להתפשר, לוותר ולהגיע להסדר בכל עניין הנוגע לנושא ייפוי כוח זה.\n' +
          '4. לקבל בשמי כל מסמך וכל כסף המגיעים לי בעניין זה.\n' +
          '5. להעביר ייפוי כוח זה, כולו או מקצתו, לעורך דין אחר.',
      }),
      DOC_DATE,
    ],
    body: [
      { t: 'title', text: 'ייפוי כוח' },
      {
        t: 'p',
        text:
          'אני הח"מ, {{client_name}}, ת.ז. {{client_id}}, מ{{client_address}}, ממנה בזה את עו"ד {{lawyer_name}}, מ.ר. {{lawyer_license}}, מ{{office_address}}, להיות בא כוחי בעניין: {{matter}}.',
      },
      { t: 'p', text: 'ההליך: {{case_court}}, {{case_number}}.', ifKey: 'case_number' },
      {
        t: 'p',
        text: 'מבלי לפגוע בכלליות המינוי, בא כוחי רשאי לעשות ולפעול בשמי ובמקומי בכל הפעולות הבאות, כולן או מקצתן:',
      },
      { t: 'p', text: '{{scope}}' },
      { t: 'gap' },
      { t: 'p', text: 'ולראיה באתי על החתום, היום {{date}}.' },
      { t: 'sign', text: '{{client_name}}' },
      { t: 'gap' },
      { t: 'p', text: 'אני מאשר את חתימת מרשי.' },
      { t: 'sign', text: 'עו"ד {{lawyer_name}}' },
    ],
  },
  {
    id: 'affidavit',
    cat: 'general',
    title: 'תצהיר – נוסח לדוגמה',
    desc: 'תצהיר של הלקוח עם אזהרה ואישור עורך דין. אם נבחר תיק, כותרת ההליך נוספת בראש התצהיר.',
    caseNeed: 'optional',
    fields: [
      CLIENT_NAME,
      CLIENT_ID,
      CLIENT_ADDRESS,
      LAWYER_NAME,
      LAWYER_LICENSE,
      OFFICE_ADDRESS,
      { ...CASE_COURT, required: false },
      { ...CASE_NUMBER, required: false },
      f('content', 'תוכן התצהיר (כל סעיף בשורה)', 'مضمون التصريح (كل بند في سطر)', 'input', 'textarea', true, { labelEn: 'Content of the affidavit (one clause per line)' }),
      DOC_DATE,
    ],
    body: [
      { t: 'center', text: '{{case_court}}', ifKey: 'case_court' },
      { t: 'center', text: '{{case_number}}', ifKey: 'case_number' },
      { t: 'title', text: 'תצהיר' },
      {
        t: 'p',
        text:
          'אני הח"מ, {{client_name}}, ת.ז. {{client_id}}, מ{{client_address}}, לאחר שהוזהרתי כי עליי לומר את האמת וכי אהיה צפוי לעונשים הקבועים בחוק אם לא אעשה כן, מצהיר בזה כדלקמן:',
      },
      { t: 'p', text: '{{content}}' },
      { t: 'p', text: 'זהו שמי, זו חתימתי ותוכן תצהירי אמת.' },
      { t: 'sign', text: '{{client_name}}' },
      { t: 'gap' },
      { t: 'heading', text: 'אישור' },
      {
        t: 'p',
        text:
          'אני הח"מ, עו"ד {{lawyer_name}}, מ.ר. {{lawyer_license}}, מ{{office_address}}, מאשר כי ביום {{date}} הופיע בפניי {{client_name}}, שזיהה עצמו בת.ז. {{client_id}}, ולאחר שהזהרתיו כי עליו לומר את האמת וכי יהיה צפוי לעונשים הקבועים בחוק אם לא יעשה כן, אישר את נכונות הצהרתו וחתם עליה בפניי.',
      },
      { t: 'sign', text: 'עו"ד {{lawyer_name}}' },
    ],
  },
  {
    id: 'fee',
    cat: 'general',
    title: 'הסכם שכר טרחה – נוסח לדוגמה',
    desc: 'הסכם שכר טרחה בין המשרד ללקוח: פרטי הצדדים, העניין, הסכום, אבני הדרך ותנאי התשלום.',
    caseNeed: 'optional',
    fields: [
      CLIENT_NAME,
      CLIENT_ID,
      CLIENT_ADDRESS,
      LAWYER_NAME,
      LAWYER_LICENSE,
      OFFICE_ADDRESS,
      { ...CASE_TITLE, required: false },
      { ...CASE_COURT, required: false },
      { ...CASE_NUMBER, required: false },
      f('fee_matter', 'העניין שבו יינתן השירות', 'موضوع الخدمة', 'input', 'text', true, { labelEn: 'Matter the service is given for' }),
      f('fee_amount', 'שכר הטרחה (₪)', 'الأتعاب (₪)', 'case', 'money', true, { prop: 'agreedFee', labelEn: 'Fee (₪)' }),
      f('fee_vat', 'מע"מ', 'ضريبة القيمة المضافة', 'input', 'text', true, { def: 'בתוספת מע"מ כדין', labelEn: 'VAT' }),
      f('fee_milestones', 'אבני דרך לתשלום', 'مراحل الدفع', 'input', 'textarea', true, { labelEn: 'Payment milestones' }),
      f('fee_terms', 'תנאי תשלום', 'شروط الدفع', 'input', 'textarea', true, {
        labelEn: 'Payment terms',
        def: 'כל תשלום ישולם בתוך 7 ימים ממועד דרישתו. אגרות והוצאות אינן כלולות בשכר הטרחה וישולמו על ידי הלקוח.',
      }),
      DOC_DATE,
    ],
    body: [
      { t: 'title', text: 'הסכם שכר טרחה' },
      { t: 'center', text: 'שנערך ונחתם ביום {{date}}' },
      { t: 'p', text: 'בין: עו"ד {{lawyer_name}}, מ.ר. {{lawyer_license}}, מ{{office_address}} (להלן: "עורך הדין")' },
      { t: 'p', text: 'לבין: {{client_name}}, ת.ז. {{client_id}}, מ{{client_address}} (להלן: "הלקוח")' },
      { t: 'heading', text: '1. השירות' },
      { t: 'p', text: 'הלקוח מוסר לעורך הדין, ועורך הדין מקבל על עצמו, את הטיפול בעניין: {{fee_matter}}.' },
      { t: 'p', text: 'התיק: {{case_title}}; {{case_court}}, {{case_number}}.', ifKey: 'case_number' },
      { t: 'heading', text: '2. שכר הטרחה' },
      { t: 'p', text: 'בתמורה לשירות ישלם הלקוח לעורך הדין שכר טרחה בסך {{fee_amount}}, {{fee_vat}}.' },
      { t: 'heading', text: '3. אבני דרך לתשלום' },
      { t: 'p', text: '{{fee_milestones}}' },
      { t: 'heading', text: '4. תנאי תשלום' },
      { t: 'p', text: '{{fee_terms}}' },
      { t: 'gap' },
      { t: 'p', text: 'ולראיה באו הצדדים על החתום:' },
      { t: 'sign', text: 'עו"ד {{lawyer_name}}' },
      { t: 'sign', text: '{{client_name}}' },
    ],
  },
];

/** A form kept as the original file (the court's / the registry's own layout).
 *  It is downloaded as it is; once its Word file carries {{field}} markers it
 *  becomes a template that the system fills. */
export interface FormFile {
  id: string;
  cat: FormCat;
  title: string;
  desc: string;
  /** Where the file is served from. Absent: the form is listed, not yet available. */
  file?: string;
  /** The name the downloaded file gets. */
  saveAs?: string;
  /** The office's own document (its letterhead, its lawyer's name): shown to
   *  that office only. */
  operatorOnly?: boolean;
}

const ff = (id: string, cat: FormCat, title: string, desc: string, file: string): FormFile => ({
  id,
  cat,
  title,
  desc,
  file: '/forms/' + file,
  saveAs: title.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim() + file.slice(file.lastIndexOf('.')),
});
const own = (id: string, title: string, desc: string): FormFile => ({ id, cat: 'general', title, desc, operatorOnly: true });

/** The office's forms folder, by subject. */
export const FORM_FILES: FormFile[] = [
  // General - the office's own documents (not yet uploaded: see the note in the page).
  own('own-fee', 'הסכם שכר טרחה (ערבית)', 'הסכם שכר טרחה ומתן שירותים משפטיים בנוסח המשרד, בערבית.'),
  own('own-poa-he', 'ייפוי כוח (עברית)', 'ייפוי כוח רגיל לעורך הדין, בנוסח המשרד.'),
  own('own-poa-ar', 'ייפוי כוח (ערבית)', 'וכאלה ח\'אצה – ייפוי כוח לעורך הדין בערבית, בנוסח המשרד.'),
  own('own-affidavit-ar', 'תצהיר (ערבית)', 'תצהיר בערבית עם אזהרה ואישור עורך הדין.'),
  own('own-delivery', 'אישור מסירה', 'אישור על מסירת כתבי בי-דין.'),
  own('own-letter', 'מכתב על נייר המשרד', 'דף מכתבים עם הלוגו ופרטי המשרד.'),
  // Execution office
  ff('ex-21', 'execution', 'שאלון חייב וכתב ויתור על סודיות (טופס 21)', 'שאלון החייב וכתב הוויתור על סודיות, המצורפים לבקשה לצו חיוב בתשלומים ולבקשות נוספות בתיק ההוצאה לפועל.', 'hotzlap-debtor-questionnaire-21.docx'),
  ff('ex-paid', 'execution', 'בקשת חייב בטענת פרעתי', 'בקשת חייב בטענה כי החוב שולם או שפסק הדין קוים, כולל דף הסבר להגשה.', 'hotzlap-paid-claim.docx'),
  ff('ex-reduce', 'execution', 'בקשה להקטנת קרן חוב', 'בקשה להקטנת החוב בתיק ההוצאה לפועל, למשל בעקבות תשלום ישיר לזוכה או טעות בחישוב.', 'hotzlap-debt-reduction.docx'),
  ff('ex-arrest', 'execution', 'בקשה לצו מאסר בתיק מזונות', 'בקשת זוכה לצו מאסר נגד חייב בגין חוב מזונות שלא שולם, כולל דף הסבר.', 'hotzlap-arrest-order.docx'),
  // Family and Sharia
  ff('fam-settle', 'family', 'בקשה ליישוב סכסוך – בית המשפט לענייני משפחה', 'טופס 1 לפי תקנה 2 לתקנות להסדר התדיינויות בסכסוכי משפחה, התשע"ו-2016.', 'family-dispute-settlement.pdf'),
  ff('fam-settle-ar', 'family', 'בקשה ליישוב סכסוך – בית הדין השרעי (ערבית)', 'طلب لتسوية النزاع – النموذج 1 بموجب المادة 2 من نظام تنظيم التقاضي في النزاعات العائلية لسنة 2016.', 'sharia-dispute-settlement-ar.pdf'),
  ff('fam-protect', 'family', 'בקשה לצו הגנה', 'בקשה לצו הגנה לפי סעיף 3 לחוק למניעת אלימות במשפחה, התשנ"א-1991, עם התצהיר, האישור וכתב הערובה.', 'family-protection-order-252.pdf'),
  ff('fam-main', 'family', 'הרצאת פרטים בתיק עיקרי', 'טופס 3 – הרצאת פרטים בתיק עיקרי בבית המשפט לענייני משפחה.', 'family-particulars-main-261.pdf'),
  ff('fam-alimony', 'family', 'הרצאת פרטים בתביעה למזונות', 'טופס 4 – הרצאת פרטים בתביעה למזונות בבית המשפט לענייני משפחה.', 'family-particulars-alimony-262.pdf'),
  // Civil court
  ff('civ-harass', 'civil', 'בקשה לצו מניעת הטרדה מאיימת במעמד צד אחד', 'בקשה ותצהיר לפי החוק למניעת הטרדה מאיימת, התשס"ב-2001.', 'civil-harassment-order-116.pdf'),
  ff('civ-guarantee', 'civil', 'כתב ערבות צד ג\' – סעד זמני', 'כתב ערבות צד שלישי המצורף לבקשה לסעד זמני, עם אישור עורך הדין.', 'civil-third-party-guarantee.pdf'),
  ff('civ-undertake', 'civil', 'התחייבות עצמית – בקשת סעד זמני', 'כתב התחייבות עצמית המצורף לבקשה לסעד זמני, עם אישור עורך הדין.', 'civil-self-undertaking.pdf'),
  // Notarial certificates
  ff('not-1-he', 'notary', 'אימות חתימה – יחיד (טופס 1)', 'אישור נוטריוני על אימות חתימת יחיד, בעברית.', 'notary-01-signature-he.docx'),
  ff('not-1-ar', 'notary', 'אימות חתימה – יחיד (טופס 1, ערבית)', 'مصادقة على توقيع – نموذج رقم 1.', 'notary-01-signature-ar.docx'),
  ff('not-6-he', 'notary', 'אישור העתק נאמן למקור (טופס 6)', 'אישור נוטריוני כי העתק מתאים למסמך המקור, בעברית.', 'notary-06-true-copy-he.docx'),
  ff('not-6-ar', 'notary', 'אישור העתק נאמן למקור (טופס 6, ערבית)', 'مصادقة على نسخة – نموذج رقم 6.', 'notary-06-true-copy-ar.docx'),
  ff('not-7-he', 'notary', 'אישור נכונות תרגום (טופס 7)', 'אישור נוטריוני על נכונות תרגום, בעברית.', 'notary-07-translation-he.docx'),
  ff('not-7-ar', 'notary', 'אישור נכונות תרגום (טופס 7, ערבית)', 'تصديق صحة الترجمة – نموذج رقم 7.', 'notary-07-translation-ar.docx'),
  ff('not-12-he', 'notary', 'אימות הסכם ממון שנכרת לפני הנישואין (טופס 12)', 'אימות נוטריוני לפי סעיף 2(ג1) לחוק יחסי ממון בין בני זוג, התשל"ג-1973, בעברית.', 'notary-12-prenup-he.docx'),
  ff('not-12-ar', 'notary', 'אימות הסכם ממון שנכרת לפני הנישואין (טופס 12, ערבית)', 'אימות הסכם ממון, בערבית.', 'notary-12-prenup-ar.docx'),
  ff('not-13-he', 'notary', 'אישור עשיית צוואה (טופס 13)', 'אישור נוטריוני על עשיית צוואה לפי סעיף 22 לחוק הירושה, התשכ"ה-1965, בעברית.', 'notary-13-will-he.docx'),
  ff('not-13-ar', 'notary', 'אישור עשיית צוואה (טופס 13, ערבית)', 'مصادقة على إعداد وصية بموجب المادة 22 من قانون الوراثة – نموذج رقم 13.', 'notary-13-will-ar.docx'),
];

// ---- The office's own details -----------------------------------------------
// The office name and address live in the app's settings. The lawyer's name and
// licence number have no place there, so what is typed once is kept on this
// device and offered again next time.

export interface OfficeProfile {
  officeName?: string;
  officeAddress?: string;
  lawyerName?: string;
  lawyerLicense?: string;
}

const PROFILE_KEY = 'forms_office_profile_v1';

export function loadOfficeProfile(): OfficeProfile {
  try {
    const raw = window.localStorage.getItem(PROFILE_KEY);
    const v = raw ? (JSON.parse(raw) as OfficeProfile) : {};
    return v && typeof v === 'object' ? v : {};
  } catch {
    return {};
  }
}

export function saveOfficeProfile(patch: OfficeProfile): void {
  try {
    window.localStorage.setItem(PROFILE_KEY, JSON.stringify({ ...loadOfficeProfile(), ...patch }));
  } catch {
    /* storage unavailable: the value is simply asked again next time */
  }
}

// ---- Filling a template -----------------------------------------------------

export interface FieldValue {
  value: string;
  origin: ValueOrigin;
}
export type FormValues = Record<string, FieldValue>;

export interface FillContext {
  client: Client | null;
  caseObj: Case | null;
  office: OfficeProfile;
}

function todayIso(): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Jerusalem' }).format(new Date());
}

/** The fields this run of the form uses: case fields drop out without a case. */
export function activeFields(tpl: FormTemplate, withCase: boolean): FormField[] {
  return tpl.fields.filter((fl) => withCase || fl.source !== 'case' || fl.kind === 'money');
}

function recordValue(rec: unknown, prop: string | undefined): string {
  if (!rec || !prop) return '';
  const v = (rec as Record<string, unknown>)[prop];
  if (v === undefined || v === null) return '';
  if (typeof v === 'number') return v > 0 ? String(v) : '';
  return String(v).trim();
}

/** Everything the system already holds for the template, each with its origin.
 *  Typed fields get their starting value (origin "entered"). */
export function prefill(tpl: FormTemplate, ctx: FillContext): FormValues {
  const out: FormValues = {};
  for (const fl of activeFields(tpl, !!ctx.caseObj)) {
    let value = '';
    let origin: ValueOrigin = 'entered';
    if (fl.source === 'client') {
      value = recordValue(ctx.client, fl.prop);
      origin = 'client';
    } else if (fl.source === 'case') {
      value = recordValue(ctx.caseObj, fl.prop);
      origin = 'case';
    } else if (fl.source === 'office') {
      value = recordValue(ctx.office, fl.prop);
      origin = 'office';
    }
    if (!value && fl.def) {
      value = fl.def === 'today' ? todayIso() : fl.def;
      origin = 'entered';
    }
    if (value) out[fl.key] = { value, origin };
  }
  return out;
}

/** A value as the document shows it. */
export function displayValue(fl: FormField | undefined, value: string): string {
  if (!value) return '';
  if (fl?.kind === 'date') {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
    return m ? `${m[3]}.${m[2]}.${m[1]}` : value;
  }
  if (fl?.kind === 'money') {
    const n = Number(String(value).replace(/[^\d.]/g, ''));
    return Number.isFinite(n) && n > 0 ? n.toLocaleString('en-US') + ' ₪' : value;
  }
  return value;
}

export interface RenderedRun {
  text: string;
  /** Set on a filled-in value; 'missing' marks a blank still to be filled. */
  origin?: ValueOrigin | 'missing';
}
export interface RenderedBlock {
  t: BlockType;
  runs: RenderedRun[];
}

const BLANK = '__________';

/** The document, with every value kept apart from the fixed wording so the
 *  preview can mark where it came from. */
export function renderTemplate(tpl: FormTemplate, values: FormValues): RenderedBlock[] {
  const byKey = new Map(tpl.fields.map((fl) => [fl.key, fl]));
  const out: RenderedBlock[] = [];
  for (const b of tpl.body) {
    if (b.ifKey && !values[b.ifKey]?.value) continue;
    // One block per line: a multi-line value becomes several paragraphs.
    let line: RenderedRun[] = [];
    const flush = () => {
      out.push({ t: b.t, runs: line });
      line = [];
    };
    const push = (text: string, origin?: RenderedRun['origin']) => {
      const rows = text.split(/\r?\n/);
      rows.forEach((row, i) => {
        if (i > 0) flush();
        if (row) line.push({ text: row, origin });
      });
    };
    const parts = (b.text ?? '').split(/(\{\{[a-z_0-9]+\}\})/i);
    for (const part of parts) {
      const m = /^\{\{([a-z_0-9]+)\}\}$/i.exec(part);
      if (!m) {
        if (part) push(part);
        continue;
      }
      const v = values[m[1]];
      if (v?.value) push(displayValue(byKey.get(m[1]), v.value), v.origin);
      else push(BLANK, 'missing');
    }
    flush();
  }
  return out;
}

/** The rendered document as Word paragraphs. */
export function toDocxParagraphs(blocks: RenderedBlock[]): DocxParagraph[] {
  const out: DocxParagraph[] = [];
  for (const b of blocks) {
    const text = b.runs.map((r) => r.text).join('');
    if (b.t === 'title') out.push({ text, bold: true, underline: true, size: 18, align: 'center', after: 18 });
    else if (b.t === 'heading') out.push({ text, bold: true, size: 13, after: 6 });
    else if (b.t === 'center') out.push({ text, align: 'center' });
    else if (b.t === 'gap') out.push({ text: '' });
    else if (b.t === 'sign') {
      out.push({ text: '', after: 14 });
      out.push({ text: '_____________________', after: 0 });
      out.push({ text, after: 12 });
    } else out.push({ text, align: 'justify' });
  }
  return out;
}
