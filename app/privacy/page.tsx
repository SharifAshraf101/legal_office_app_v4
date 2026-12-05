import type { Metadata } from 'next';
import { LegalDocumentPage, legalLang } from '@/components/LegalDocumentPage';
import { PRIVACY_POLICY, TERMS_OF_USE } from '@/lib/legalTexts';
import { PRIVACY_POLICY_AR, TERMS_OF_USE_AR } from '@/lib/legalTextsAr';

export const metadata: Metadata = { title: 'מדיניות פרטיות · سياسة الخصوصية' };

export default async function PrivacyPage({
  searchParams,
}: {
  searchParams: Promise<{ lang?: string | string[] }>;
}) {
  const lang = legalLang((await searchParams).lang);
  const ar = lang === 'ar';
  return (
    <LegalDocumentPage
      lang={lang}
      path="/privacy/"
      doc={ar ? PRIVACY_POLICY_AR : PRIVACY_POLICY}
      other={{ path: '/terms/', title: (ar ? TERMS_OF_USE_AR : TERMS_OF_USE).title }}
    />
  );
}
