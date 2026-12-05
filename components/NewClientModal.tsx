'use client';

import { officeMarkup } from '@/lib/contentClass';
import { useLayoutEffect, useRef, useState, type FormEvent } from 'react';
import { useAppState } from '@/hooks/useAppState';
import { useModalStack } from '@/hooks/useModalStack';
import { useT } from '@/hooks/useT';
import { pick } from '@/lib/translations';
import { nextClientId } from '@/lib/clients';
import type { Client } from '@/types';

/**
 * Port of showNewClientModalFromContacts (source line 3930).
 *
 * Per-language layout:
 *   - In Hebrew mode the primary name field stores into name; the optional
 *     "other-language name" field stores into nameAr (and vice versa).
 *   - address / notes / addressAr / notesAr all start with the same value
 *     (source line 3963: `addressAr:address, notesAr:notes` — single-string mode).
 *   - New clients are unshifted to the front of the list (source line 3964).
 */
export function NewClientModal() {
  const { state, dispatch } = useAppState();
  const { t, lang } = useT();
  const modalStack = useModalStack();

  const [name, setName] = useState('');
  const [altName, setAltName] = useState('');
  const [phone, setPhone] = useState('');
  const [idNumber, setIdNumber] = useState('');
  const [address, setAddress] = useState('');
  const [photoUrl, setPhotoUrl] = useState('');
  const [notes, setNotes] = useState('');

  const close = () => modalStack.close(modalStack.topId() ?? 0);

  // On a desktop the window fills the work area — everything below the top
  // bar and beside the sidebar — instead of floating in the middle of it.
  const [area, setArea] = useState<{ top: number; left: number; right: number } | null>(null);
  useLayoutEffect(() => {
    const measure = () => {
      if (window.innerWidth <= 1050) return setArea(null);
      const bar = document.getElementById('topbar')?.getBoundingClientRect();
      const side = document.getElementById('sidebar')?.getBoundingClientRect();
      const vw = document.documentElement.clientWidth;
      const top = bar && bar.height ? Math.max(0, Math.round(bar.bottom)) : 0;
      let left = 0;
      let right = 0;
      if (side && side.width && side.height > window.innerHeight / 2) {
        if (side.left > vw / 2) right = Math.max(0, Math.round(vw - side.left));
        else left = Math.max(0, Math.round(side.right));
      }
      setArea({ top, left, right });
    };
    measure();
    window.addEventListener('resize', measure);
    return () => window.removeEventListener('resize', measure);
  }, []);
  // The designs' own stylesheets cap this window's width with !important
  // rules; only an inline !important wins over those.
  const boxRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const fill: Record<string, string> = {
      width: '100%',
      'max-width': 'none',
      'min-width': '0',
      height: '100%',
      'max-height': 'none',
      margin: '0',
      'justify-self': 'stretch',
      'align-self': 'stretch',
      'box-sizing': 'border-box',
    };
    for (const [k, v] of Object.entries(fill)) {
      if (area) el.style.setProperty(k, v, 'important');
      else el.style.removeProperty(k);
    }
  }, [area]);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) {
      alert(pick(lang, 'יש להזין שם לקוח', 'يجب إدخال اسم الموكل', 'Enter a client name'));
      return;
    }
    const nameHe = lang === 'ar' ? altName.trim() : trimmed;
    const nameAr = lang === 'ar' ? trimmed : altName.trim();
    const next: Client = {
      id: nextClientId(state.clients),
      name: nameHe,
      nameAr,
      phone: phone.trim(),
      email: '',
      idNumber: idNumber.trim(),
      address: address.trim(),
      addressAr: address.trim(),
      notes: notes.trim(),
      notesAr: notes.trim(),
      photoUrl: photoUrl.trim(),
      photoIcon: '\u{1F464}',
    };
    dispatch({ type: 'SET_CLIENTS', clients: [next, ...state.clients] });
    close();
  };

  const title = pick(lang, 'הוספת לקוח חדש', 'إضافة موكل جديد', 'Add new client');
  const nameLabel = t('clientName');
  const altNameLabel =
    pick(lang, 'שם הלקוח בשפה השנייה', 'اسم الموكل بالعبرية', 'Client name in second language');
  const altNamePlaceholder =
    pick(lang, 'اسم الموكل بالعربية', 'שם הלקוח בעברית', 'Client name in Arabic');
  const namePlaceholder =
    pick(lang, 'שם הלקוח המלא', 'اسم الموكل الكامل', 'Client\'s full name');
  const idPlaceholder = pick(lang, 'מספר תעודת זהות', 'رقم الهوية', 'ID number');
  const addressPlaceholder =
    pick(lang, 'כתובת הלקוח', 'عنوان الموكل', 'Client\'s address');
  const notesPlaceholder =
    pick(lang, 'הערות כלליות לגבי הלקוח', 'ملاحظات عامة حول الموكل', 'General notes about the client');
  const photoLabel =
    pick(lang, 'קישור לתמונת הלקוח', 'رابط صورة الموكل', 'Link to the client\'s photo');
  const notesLabel =
    pick(lang, 'הערות קשורות ללקוח', 'ملاحظات مرتبطة بالموكل', 'Notes about the client');

  // "Classic Design": the same form in the navy + gold look — reuses the
  // new-event window's classic styles (.ne-classic) plus .nc-classic rows.
  const ncClassic = officeMarkup(state.homeStyle);
  return (
    <div
      className="new-client-popup-overlay"
      // No backdrop-click close: this form closes ONLY via the X / cancel /
      // save buttons, so an accidental outside click never discards input.
      style={{
        position: 'fixed',
        inset: area ? `${area.top}px ${area.right}px 0 ${area.left}px` : 0,
        zIndex: 700,
        display: 'grid',
        placeItems: area ? 'stretch' : 'center',
        padding: area ? 0 : 18,
        pointerEvents: 'auto',
        background: 'transparent',
        backdropFilter: 'none',
      }}
    >
      <div
        ref={boxRef}
        className={'new-client-popup-box modal-box' + (ncClassic ? ' ne-classic nc-classic' : '')}
        style={{
          position: 'relative',
          width: ncClassic ? 'min(780px, 94vw)' : 'min(520px, 92vw)',
          maxHeight: 'min(88vh, 820px)',
          overflowY: 'auto',
          background: ncClassic ? undefined : '#FDFBF5',
          borderRadius: area ? 0 : 22,
          padding: ncClassic ? undefined : '60px 22px 22px',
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
        {ncClassic ? (
          <div className="ne-banner">
            <img src="/classic/client-art.jpg" alt="" className="ne-banner-art" aria-hidden />
            <i className="fas fa-user-plus ne-banner-fa" aria-hidden />
            <div className="ne-banner-text">
              <h2 className="ne-h">{title}</h2>
              <span className="ne-sub">{pick(lang, 'הוספת לקוח חדש למערכת', 'إضافة موكل جديد إلى النظام', 'Add a new client to the system')}</span>
            </div>
          </div>
        ) : (
          <h2 style={{ margin: 0, textAlign: 'center', padding: '0 48px' }}>{title}</h2>
        )}
      <form
        id="newClientForm"
        className="form-grid new-client-form"
        onSubmit={onSubmit}
      >
        <div className="form-field">
          <label>{nameLabel}</label>
          <input
            id="newClientNameInput"
            required
            placeholder={namePlaceholder}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        <div className="form-field">
          <label>{altNameLabel}</label>
          <input
            id="newClientAltNameInput"
            placeholder={altNamePlaceholder}
            value={altName}
            onChange={(e) => setAltName(e.target.value)}
          />
        </div>
        <div className="form-field">
          <label>{t('idNumber')}</label>
          <input
            id="newClientIdNumberInput"
            placeholder={idPlaceholder}
            value={idNumber}
            onChange={(e) => setIdNumber(e.target.value)}
          />
        </div>
        <div className="form-field">
          <label>{t('phone')}</label>
          <input
            id="newClientPhoneInput"
            inputMode="tel"
            placeholder="050-0000000"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </div>
        <div className="form-field">
          <label>{t('address')}</label>
          <input
            id="newClientAddressInput"
            placeholder={addressPlaceholder}
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />
        </div>
        <div className="form-field">
          <label>{photoLabel}</label>
          <input
            id="newClientPhotoInput"
            placeholder="https://..."
            value={photoUrl}
            onChange={(e) => setPhotoUrl(e.target.value)}
          />
        </div>
        <div className="form-field">
          <label>{notesLabel}</label>
          <textarea
            id="newClientNotesInput"
            placeholder={notesPlaceholder}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </div>
        <div className="form-actions">
          <button type="submit" className="btn btn-danger">
            <i className="fas fa-check" />
            {t('save')}
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            id="cancelNewClientBtn"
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
