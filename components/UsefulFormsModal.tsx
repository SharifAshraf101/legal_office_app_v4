'use client';

import { useModalStack } from '@/hooks/useModalStack';
import { useT } from '@/hooks/useT';
import { Modal } from './Modal';

/** "Useful forms" — opened from the home page (every design). The window is
 *  in place; the forms themselves are still to be added. */
export function UsefulFormsModal() {
  const modalStack = useModalStack();
  const { lang } = useT();
  return (
    <Modal onClose={() => modalStack.close(modalStack.topId() ?? 0)}>
      <h2 style={{ margin: '0 0 12px', textAlign: 'center' }}>{usefulFormsLabel(lang)}</h2>
      <p style={{ margin: 0, textAlign: 'center' }}>
        {lang === 'ar' ? 'لم تُضف نماذج بعد.' : 'עדיין לא נוספו טפסים.'}
      </p>
    </Modal>
  );
}

export function usefulFormsLabel(lang: string): string {
  return lang === 'ar' ? 'نماذج مفيدة' : 'טפסים שימושיים';
}
