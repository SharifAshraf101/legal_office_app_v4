// Texts of the console's frame that are not part of any module.

import type { Dict } from './common';

const he = {
  serverOutdatedTitle: 'השרת עדיין לא עודכן',
  serverOutdatedText:
    'מרכז הבקרה החדש צריך את גרסת השרת החדשה, והיא עדיין לא הועלתה. המסכים ייפתחו אחרי שהשרת והאתר יעלו יחד.',
};
export type ShellTexts = typeof he;

const ar: ShellTexts = {
  serverOutdatedTitle: 'لم يُحدَّث الخادم بعد',
  serverOutdatedText:
    'مركز الإدارة الجديد يحتاج إلى نسخة الخادم الجديدة، وهي لم تُرفع بعد. ستُفتح الشاشات بعد رفع الخادم والموقع معًا.',
};

const en: ShellTexts = {
  serverOutdatedTitle: 'The server has not been updated yet',
  serverOutdatedText:
    'The new control center needs the new server version, which has not been deployed yet. The screens will open once the server and the site are deployed together.',
};

export const shellTexts: Dict<ShellTexts> = { he, ar, en };
