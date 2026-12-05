// Texts of the Users module. Pattern: see ./common.ts.

import type { Dict } from './common';

const he = {
  subtitle: 'כל המשתמשים בכל המשרדים — לצפייה בלבד.',
  searchPlaceholder: 'חיפוש לפי דוא״ל, שם המשתמש או שם המשרד…',
  cols: {
    name: 'שם',
    email: 'דוא״ל',
    office: 'משרד',
    officeId: 'מזהה המשרד',
    role: 'תפקיד',
    joined: 'הצטרף למשרד',
    lastSignIn: 'כניסה אחרונה',
    id: 'מזהה המשתמש',
  },
  help:
    '"כניסה אחרונה" היא תחילת החיבור האחרון שעדיין קיים לחשבון — לא יומן של כל הכניסות. חיבור מסתיים אחרי 30 ימים ללא שימוש, בהתנתקות ובאיפוס סיסמה; אז מוצג "אין חיבור פעיל".',
  noName: 'לא נרשם שם',
  officeGone: 'המשרד אינו קיים עוד',
  openOffice: (name: string) => `פתיחת פרופיל המשרד ${name}`,
  noUsers: 'עדיין אין משתמשים רשומים.',
};

export type UsersTexts = typeof he;

const ar: UsersTexts = {
  subtitle: 'جميع المستخدمين في جميع المكاتب — للعرض فقط.',
  searchPlaceholder: 'بحث بالبريد الإلكتروني أو اسم المستخدم أو اسم المكتب…',
  cols: {
    name: 'الاسم',
    email: 'البريد الإلكتروني',
    office: 'المكتب',
    officeId: 'معرّف المكتب',
    role: 'الدور',
    joined: 'انضمّ إلى المكتب',
    lastSignIn: 'آخر تسجيل دخول',
    id: 'معرّف المستخدم',
  },
  help:
    '«آخر تسجيل دخول» هو بداية آخر جلسة ما زالت قائمة للحساب — وليس سجلًّا لكل عمليات الدخول. تنتهي الجلسة بعد 30 يومًا دون استخدام، وعند تسجيل الخروج وعند إعادة تعيين كلمة المرور؛ عندها يظهر «لا توجد جلسة نشطة».',
  noName: 'لم يُسجَّل اسم',
  officeGone: 'المكتب لم يعد موجودًا',
  openOffice: (name: string) => `فتح ملف المكتب ${name}`,
  noUsers: 'لا يوجد مستخدمون مسجّلون بعد.',
};

const en: UsersTexts = {
  subtitle: 'Every user in every office — read-only.',
  searchPlaceholder: 'Search by e-mail, user name or office name…',
  cols: {
    name: 'Name',
    email: 'E-mail',
    office: 'Office',
    officeId: 'Office ID',
    role: 'Role',
    joined: 'Joined the office',
    lastSignIn: 'Last sign-in',
    id: 'User ID',
  },
  help:
    '"Last sign-in" is the start of the newest session the account still has — not a log of every sign-in. A session ends after 30 unused days, on sign-out and on a password reset; "no active session" is shown then.',
  noName: 'No name recorded',
  officeGone: 'The office no longer exists',
  openOffice: (name: string) => `Open the profile of ${name}`,
  noUsers: 'No users registered yet.',
};

export const usersTexts: Dict<UsersTexts> = { he, ar, en };
