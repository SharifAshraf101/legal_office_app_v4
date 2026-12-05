'use client';

import { officeMarkup } from '@/lib/contentClass';
import { useMemo, useState, type FormEvent } from 'react';
import { useAppState } from '@/hooks/useAppState';
import { useModalStack } from '@/hooks/useModalStack';
import { useT } from '@/hooks/useT';
import { pick } from '@/lib/translations';
import { useWorkAreaFill } from '@/hooks/useWorkAreaFill';
import { clientDisplayName } from '@/lib/clients';
import { nextCaseId } from '@/lib/cases';
import { courtLabel, filterCourts } from '@/lib/courts';
import type { Case, TimelineItem } from '@/types';

/**
 * Port of showNewCaseModalFromCases (source line 3970).
 *
 * Includes the inline client-search dropdown that lets users pick an existing
 * client by name / id / phone before filling out the case fields. On submit
 * the case is pushed to the end of casesArr (source line 4017) and a "case
 * opened" timeline entry is added (line 4018).
 */
export function NewCaseModal() {
  const { state, dispatch } = useAppState();
  const { t, lang } = useT();
  const modalStack = useModalStack();
  // On a desktop the window fills the work area, like the clients screen.
  const { overlayRef, boxRef } = useWorkAreaFill(true);

  const [clientQuery, setClientQuery] = useState('');
  const [selectedClientId, setSelectedClientId] = useState('');
  const [showResults, setShowResults] = useState(false);
  const [title, setTitle] = useState('');
  const [court, setCourt] = useState('');
  const [showCourtResults, setShowCourtResults] = useState(false);
  const [caseNumber, setCaseNumber] = useState('');
  const [fee, setFee] = useState('');
  const [desc, setDesc] = useState('');

  const close = () => modalStack.close(modalStack.topId() ?? 0);

  // Court/tribunal picker: filter the reference list by the typed text (a
  // category keyword like שלום/שרעי/משפחה/מחוזי/עבודה or a city). Selecting a
  // row stores the short "<category> <city>" label in the court field; the user
  // can still type a free-text court that isn't in the list.
  const courtResults = useMemo(() => filterCourts(court), [court]);

  const clientResults = useMemo(() => {
    const q = clientQuery.trim().toLowerCase();
    const list = q
      ? state.clients.filter((c) =>
          [c.name, c.nameAr, c.idNumber, c.phone]
            .filter(Boolean)
            .join(' · ')
            .toLowerCase()
            .includes(q),
        )
      : state.clients;
    return list.slice(0, 12);
  }, [state.clients, clientQuery]);

  const onChooseClient = (id: string) => {
    const c = state.clients.find((x) => x.id === id);
    if (!c) return;
    setSelectedClientId(c.id);
    setClientQuery(clientDisplayName(c, lang));
    setShowResults(false);
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const clientId = selectedClientId;
    if (!clientId) {
      alert(pick(lang, 'יש לבחור לקוח מהרשימה', 'يجب اختيار موكل من القائمة', 'Choose a client from the list'));
      return;
    }
    const tTitle = title.trim();
    const tCourt = court.trim();
    const tNumber = caseNumber.trim();
    if (!tTitle || !tCourt || !tNumber) {
      alert(pick(lang, 'יש להשלים את השדות הנדרשים', 'أكمل الحقول المطلوبة', 'Fill in the required fields'));
      return;
    }
    const tDesc = desc.trim();
    const tFee = parseFloat(fee) || 0;
    const newCase: Case = {
      id: nextCaseId(state.casesArr),
      clientId,
      caseNumber: tNumber,
      title: tTitle,
      titleAr: tTitle,
      status: 'active',
      description: tDesc,
      descriptionAr: tDesc,
      court: tCourt,
      courtAr: tCourt,
      agreedFee: tFee,
      lastHearing: '',
    };
    const today = new Date().toISOString().slice(0, 10);
    const entry: TimelineItem = {
      id: 'NOTE-NEW-' + Date.now(),
      caseId: newCase.id,
      type: 'note',
      title: 'פתיחת תיק',
      titleAr: 'فتح ملف',
      date: today,
      description: tDesc || 'נפתח תיק חדש',
      descriptionAr: tDesc || 'تم فتح ملف جديد',
    };
    dispatch({ type: 'SET_CASES', cases: [...state.casesArr, newCase] });
    dispatch({ type: 'SET_TIMELINE', timeline: [...state.timelineItems, entry] });
    dispatch({ type: 'SET_TAB', tab: 'cases' });
    close();
  };

  // "Classic Design": the same form in the navy + gold look (the new-client
  // window's classic styles: .ne-classic .nc-classic, plus .nk-classic).
  const nkClassic = officeMarkup(state.homeStyle);
  return (
    <div
      ref={overlayRef}
      className="new-case-popup-overlay"
      // No backdrop-click close: this form closes ONLY via the X / cancel /
      // save buttons, so an accidental outside click never discards input.
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 700,
        display: 'grid',
        placeItems: 'center',
        padding: 18,
        pointerEvents: 'auto',
        background: 'transparent',
        backdropFilter: 'none',
      }}
    >
      <div
        ref={boxRef}
        className={'new-case-popup-box modal-box' + (nkClassic ? ' ne-classic nc-classic nk-classic' : '')}
        style={{
          position: 'relative',
          width: nkClassic ? 'min(780px, 94vw)' : 'min(520px, 92vw)',
          maxHeight: 'min(88vh, 820px)',
          overflowY: 'auto',
          background: nkClassic ? undefined : '#FDFBF5',
          borderRadius: 22,
          padding: nkClassic ? undefined : '60px 22px 22px',
          boxShadow:
            '0 28px 70px rgba(15,23,42,.55), 0 0 0 1px rgba(15,23,42,.08)',
        }}
      >
        <button
          type="button"
          aria-label={pick(lang, 'סגור', 'إغلاق', 'Close')}
          onClick={close}
          className="modal-close-x"
          style={{
            position: 'absolute',
            top: 14,
            left: '0.25cm',
            width: 38,
            height: 38,
            display: 'inline-grid',
            placeItems: 'center',
            border: '1px solid #e2ebf6',
            borderRadius: 0,
            background: '#FFFBF2',
            color: '#0f172a',
            cursor: 'pointer',
            fontWeight: 900,
            fontSize: 18,
            zIndex: 70,
          }}
        >
          ×
        </button>
        {nkClassic ? (
          <div className="ne-banner">
            <img src="/classic/case-art.jpg" alt="" className="ne-banner-art" aria-hidden />
            <i className="fas fa-folder-plus ne-banner-fa" aria-hidden />
            <div className="ne-banner-text">
              <h2 className="ne-h">{pick(lang, 'תיק חדש', 'ملف جديد', 'New case')}</h2>
              <span className="ne-sub">{pick(lang, 'פתיחת תיק חדש במערכת', 'إنشاء ملف/قضية جديدة في النظام', 'Open a new case in the system')}</span>
            </div>
          </div>
        ) : (
          <h2 style={{ margin: 0, textAlign: 'center', padding: '0 48px' }}>
            {pick(lang, 'תיק חדש', 'ملف جديد', 'New case')}
          </h2>
        )}
      <form id="newCaseForm" className="form-grid new-case-form" onSubmit={onSubmit}>
        <div className="form-field search-box">
          <label>{pick(lang, 'חיפוש לקוח', 'بحث عن موكل', 'Search for a client')}</label>
          <input
            id="newCaseClientSearchInput"
            autoComplete="off"
            placeholder={
              lang === 'ar'
                ? 'بحث بحسب الاسم، الهوية أو الهاتف'
                : lang === 'en'
                  ? 'Search by name, ID number or phone number'
                  : 'חיפוש לפי שם, תעודת זהות או מספר טלפון'
            }
            value={clientQuery}
            onChange={(e) => {
              setClientQuery(e.target.value);
              setShowResults(true);
            }}
            onFocus={() => setShowResults(true)}
            onBlur={() => setTimeout(() => setShowResults(false), 180)}
          />
          <div
            id="newCaseClientResults"
            className={'case-results' + (showResults ? '' : ' is-hidden')}
          >
            {clientResults.length === 0 ? (
              <div className="case-result">
                <strong>{pick(lang, 'לא נמצאו תוצאות', 'لا توجد نتائج', 'No results found')}</strong>
              </div>
            ) : (
              clientResults.map((c) => (
                <div
                  key={c.id}
                  className="case-result"
                  data-client-id={c.id}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    onChooseClient(c.id);
                  }}
                  onTouchStart={(e) => {
                    e.preventDefault();
                    onChooseClient(c.id);
                  }}
                >
                  <strong>{clientDisplayName(c, lang)}</strong>
                </div>
              ))
            )}
          </div>
        </div>

        <div className="form-field">
          <label>{t('caseType')}</label>
          <input
            id="newCaseTypeInput"
            required
            placeholder={
              pick(lang, 'לדוגמה: משמורת, מזונות, נזיקין', 'مثال: حضانة، نفقة، أضرار', 'For example: custody, maintenance, torts')
            }
            value={title}
            onChange={(e) => setTitle(e.target.value)}
          />
        </div>
        <div className="form-field search-box">
          <label>{t('court')}</label>
          <input
            id="newCaseCourtInput"
            required
            autoComplete="off"
            placeholder={
              lang === 'ar'
                ? 'اكتب نوع المحكمة أو المدينة (شرعي، صلح، عائلة، حيفا…)'
                : lang === 'en'
                  ? 'Type a court type or city, in Hebrew (שלום, שרעי, משפחה, מחוזי, חיפה…)'
                  : 'הקלד ערכאה או עיר (שלום, שרעי, משפחה, מחוזי, חיפה…)'
            }
            value={court}
            onChange={(e) => {
              setCourt(e.target.value);
              setShowCourtResults(true);
            }}
            onFocus={() => setShowCourtResults(true)}
            onBlur={() => setTimeout(() => setShowCourtResults(false), 180)}
          />
          <div
            id="newCaseCourtResults"
            className={'case-results' + (showCourtResults ? '' : ' is-hidden')}
          >
            {courtResults.length === 0 ? (
              <div className="case-result">
                <strong>{pick(lang, 'לא נמצאו תוצאות', 'لا توجد نتائج', 'No results found')}</strong>
              </div>
            ) : (
              courtResults.map((c) => {
                const label = courtLabel(c);
                return (
                  <div
                    key={c.name}
                    className="case-result"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      setCourt(label);
                      setShowCourtResults(false);
                    }}
                    onTouchStart={(e) => {
                      e.preventDefault();
                      setCourt(label);
                      setShowCourtResults(false);
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 2,
                        minWidth: 0,
                      }}
                    >
                      <strong>{label}</strong>
                      <span style={{ fontSize: 12, color: 'var(--muted)' }}>
                        {c.name}
                      </span>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>
        <div className="form-field">
          <label>{t('caseNumber')}</label>
          <input
            id="newCaseNumberInput"
            required
            placeholder={pick(lang, 'מספר התביעה', 'رقم الدعوى', 'Claim number')}
            value={caseNumber}
            onChange={(e) => setCaseNumber(e.target.value)}
          />
        </div>
        <div className="form-field">
          <label>{t('agreedFee')}</label>
          <input
            id="newCaseFeeInput"
            type="number"
            min="0"
            step="1"
            required
            placeholder="0"
            value={fee}
            onChange={(e) => setFee(e.target.value)}
          />
        </div>
        <div className="form-field">
          <label>{t('description')}</label>
          <textarea
            id="newCaseDescInput"
            placeholder={pick(lang, 'הסבר קצר על התיק', 'شرح موجز عن الملف', 'A short explanation of the case')}
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
          />
        </div>

        <div className="form-actions">
          <button type="submit" className="btn btn-warning">
            <i className="fas fa-check" />
            {t('save')}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            id="cancelNewCaseBtn"
            onClick={close}
          >
            {t('cancel')}
          </button>
        </div>
      </form>
      </div>
    </div>
  );
}
