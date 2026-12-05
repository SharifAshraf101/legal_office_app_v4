// A page that shows one of the system's two legal documents (the terms of use,
// the privacy policy) in Hebrew or in Arabic, as the reader chooses at its top.
// The Hebrew text is the binding one (lib/legalTexts.ts); the Arabic is its
// translation (lib/legalTextsAr.ts), and says so.
//
// Public and standalone: it is read before an account exists, so it shares
// nothing with the office app's screens and uses inline styles only.

import type { CSSProperties } from 'react';
import { PROVIDER, TERMS_DATE, TERMS_DATE_AR, TERMS_VERSION, type LegalDocument } from '@/lib/legalTexts';

export type LegalLang = 'he' | 'ar';

/** The language a page was asked for (`?lang=ar`); Hebrew otherwise. */
export function legalLang(value: string | string[] | undefined): LegalLang {
  return (Array.isArray(value) ? value[0] : value) === 'ar' ? 'ar' : 'he';
}

const ink = '#16223b';
const muted = '#5b6475';
const navy = '#12305a';

const link: CSSProperties = { color: navy, fontWeight: 700 };

export function LegalDocumentPage({
  lang,
  path,
  doc,
  other,
}: {
  lang: LegalLang;
  /** This page's own address, for the language choice. */
  path: string;
  doc: LegalDocument;
  /** The other document, linked from the top of this one. */
  other: { path: string; title: string };
}) {
  const ar = lang === 'ar';
  const L = (he: string, a: string) => (ar ? a : he);
  const withLang = (p: string, l: LegalLang) => (l === 'ar' ? p + '?lang=ar' : p);
  const choice = (l: LegalLang, label: string) => {
    const on = l === lang;
    return (
      <a
        href={withLang(path, l)}
        lang={l}
        aria-current={on ? 'true' : undefined}
        style={{
          padding: '8px 18px',
          borderRadius: 999,
          fontWeight: 800,
          fontSize: 14,
          textDecoration: 'none',
          background: on ? navy : 'transparent',
          color: on ? '#fff' : navy,
        }}
      >
        {label}
      </a>
    );
  };

  return (
    <div
      dir="rtl"
      lang={lang}
      style={{
        // The app's own stylesheet fixes the body to the screen's height and
        // switches its scrolling off (the office screens scroll inside
        // themselves), so this page scrolls inside its own frame.
        position: 'fixed',
        inset: 0,
        overflowY: 'auto',
        WebkitOverflowScrolling: 'touch',
        background: 'linear-gradient(180deg, #fdfbf5, #f3ecdd)',
        fontFamily: ar ? 'Cairo, Tajawal, Arial, sans-serif' : 'Heebo, Arial, sans-serif',
        color: ink,
        padding: '24px 14px 48px',
      }}
    >
      <article
        style={{
          maxWidth: 820,
          margin: '0 auto',
          background: '#fff',
          border: '1px solid #e8e2d4',
          borderRadius: 22,
          boxShadow: '0 18px 44px rgba(15,23,42,.10)',
          padding: 'clamp(20px, 5vw, 44px)',
        }}
      >
        <header style={{ borderBottom: '1px solid #ece6d8', paddingBottom: 18, marginBottom: 22 }}>
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              flexWrap: 'wrap',
              gap: 12,
              marginBottom: 14,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src="/icons/app-icon-192.png?v=3" alt="" width={44} height={44} style={{ borderRadius: 10 }} />
              <span style={{ fontWeight: 800, fontSize: 15, color: muted }}>
                {L(PROVIDER.system, PROVIDER.systemAr)}
              </span>
            </div>
            {/* the reader's choice of language */}
            <nav
              aria-label="שפה · اللغة"
              style={{ display: 'flex', gap: 4, padding: 4, border: `1px solid ${navy}`, borderRadius: 999 }}
            >
              {choice('he', 'עברית')}
              {choice('ar', 'العربية')}
            </nav>
          </div>
          <h1 style={{ margin: '0 0 8px', fontSize: 'clamp(24px, 5vw, 32px)', color: navy }}>{doc.title}</h1>
          <p style={{ margin: 0, fontSize: 13.5, color: muted }}>
            {L('עודכן לאחרונה', 'آخر تحديث')}: {L(TERMS_DATE, TERMS_DATE_AR)} · {L('גרסה', 'النسخة')} {TERMS_VERSION} ·{' '}
            <a href={withLang(other.path, lang)} style={link}>
              {other.title}
            </a>
          </p>
        </header>

        {ar && (
          <p
            style={{
              margin: '0 0 18px',
              padding: '12px 16px',
              background: '#fff7e6',
              border: '1px solid #f3d9a4',
              borderRadius: 14,
              fontSize: 14.5,
              lineHeight: 1.8,
              fontWeight: 700,
            }}
          >
            هذه ترجمة عربية معدّة للتيسير. النص الملزِم هو{' '}
            <a href={path} style={link}>
              النص العبري
            </a>
            ، وعند أي تعارض يغلب النص العبري.
          </p>
        )}

        {doc.intro.map((p, i) => (
          <p key={i} style={{ margin: '0 0 12px', fontSize: 15.5, lineHeight: 1.85 }}>
            {p}
          </p>
        ))}

        {doc.sections.map((section, s) => (
          <section key={s} style={{ marginTop: 26 }}>
            <h2 style={{ margin: '0 0 10px', fontSize: 18.5, color: navy }}>
              {s + 1}. {section.title}
            </h2>
            {section.items.map((item, i) => (
              <p
                key={i}
                style={{
                  margin: '0 0 9px',
                  fontSize: 15,
                  lineHeight: 1.85,
                  display: 'grid',
                  gridTemplateColumns: '44px 1fr',
                  columnGap: 6,
                }}
              >
                <span style={{ color: muted, fontWeight: 700 }}>
                  {s + 1}.{i + 1}
                </span>
                <span>{item}</span>
              </p>
            ))}
          </section>
        ))}

        <footer
          style={{
            marginTop: 30,
            paddingTop: 18,
            borderTop: '1px solid #ece6d8',
            fontSize: 14,
            lineHeight: 1.9,
            color: muted,
          }}
        >
          <div style={{ fontWeight: 800, color: ink }}>{L('פרטי המפעיל', 'بيانات المشغّل')}</div>
          <div>{L(PROVIDER.name, PROVIDER.nameAr)}</div>
          <div>{L(PROVIDER.address, PROVIDER.addressAr)}</div>
          <div>
            {L('טלפון', 'هاتف')}:{' '}
            <a href={`tel:${PROVIDER.phone.replace(/[^0-9+]/g, '')}`} style={link} dir="ltr">
              {PROVIDER.phone}
            </a>
          </div>
          <div>
            {L('דוא"ל', 'بريد إلكتروني')}:{' '}
            <a href={`mailto:${PROVIDER.email}`} style={link} dir="ltr">
              {PROVIDER.email}
            </a>
          </div>
          <div style={{ marginTop: 14 }}>
            <a href="/" style={link}>
              {L('חזרה למערכת', 'العودة إلى النظام')}
            </a>
          </div>
        </footer>
      </article>
    </div>
  );
}
