'use client';

import { officeMarkup } from '@/lib/contentClass';
import { useState, type FormEvent } from 'react';
import { useAppState } from '@/hooks/useAppState';
import { useModalStack } from '@/hooks/useModalStack';
import { useT } from '@/hooks/useT';
import { pick } from '@/lib/translations';
import { useWorkAreaFill } from '@/hooks/useWorkAreaFill';
import { caseName } from '@/lib/cases';
import { clientDisplayName } from '@/lib/clients';
import { defaultPaymentDescription, nextPaymentId } from '@/lib/finance';
import type { Finance } from '@/types';

/**
 * Port of showAddPaymentModal (source line 4024).
 *
 * Pulls the case from `selectedFinanceCaseId`, locks client and case-type as
 * read-only inputs, and stamps the payment with today's ISO date. Falls back
 * to the type-label as description when the user leaves it blank.
 */
export function AddPaymentModal() {
  const { state, dispatch } = useAppState();
  const { t, lang } = useT();
  const modalStack = useModalStack();
  // On a desktop the window fills the work area, like the clients screen.
  const { overlayRef, boxRef } = useWorkAreaFill(true);

  const c = state.casesArr.find((x) => x.id === state.selectedFinanceCaseId);
  const close = () => modalStack.close(modalStack.topId() ?? 0);

  // Hooks must run before any early return (Rules of Hooks). These initializers
  // don't depend on `c`, so declare them here, above the `if (!c)` guard.
  const [paymentType, setPaymentType] = useState('fee');
  const [amount, setAmount] = useState('');
  const [description, setDescription] = useState('');

  if (!c) {
    // Source alerts here; we close immediately and surface the alert too.
    if (typeof window !== 'undefined') {
      window.alert(pick(lang, 'יש לבחור תיק קודם', 'اختر ملفاً أولاً', 'Select a case first'));
    }
    setTimeout(close, 0);
    return null;
  }

  const client = state.clients.find((x) => x.id === c.clientId);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const amt = Number(amount);
    if (!amt || amt <= 0) {
      window.alert(pick(lang, 'יש להזין סכום תקין', 'أدخل مبلغاً صحيحاً', 'Enter a valid amount'));
      return;
    }
    const desc = description.trim();
    const today = new Date().toISOString().slice(0, 10);
    const heLabel = defaultPaymentDescription(paymentType, 'he');
    const arLabel = defaultPaymentDescription(paymentType, 'ar');
    const newPayment: Finance = {
      id: nextPaymentId(state.finances),
      caseId: c.id,
      description: desc || heLabel,
      descriptionAr: desc || arLabel,
      amount: amt,
      type: paymentType,
      date: today,
      paid: true,
    };
    dispatch({ type: 'SET_FINANCES', finances: [...state.finances, newPayment] });
    close();
  };

  return (
    <div
      ref={overlayRef}
      className="new-payment-popup-overlay"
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
        className={'new-payment-popup-box modal-box' + (officeMarkup(state.homeStyle) ? ' ne-classic nc-classic np-classic' : '')}
        style={{
          position: 'relative',
          width: officeMarkup(state.homeStyle) ? 'min(780px, 94vw)' : 'min(520px, 92vw)',
          maxHeight: 'min(88vh, 820px)',
          overflowY: 'auto',
          background: officeMarkup(state.homeStyle) ? undefined : '#FDFBF5',
          borderRadius: 22,
          padding: officeMarkup(state.homeStyle) ? undefined : '60px 22px 22px',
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
        {officeMarkup(state.homeStyle) ? (
          // "Classic Design": the office's banner (the new-event window's look).
          <div className="ne-banner">
            <img src="/classic/event-art.jpg" alt="" className="ne-banner-art" aria-hidden />
            <i className="fas fa-coins ne-banner-fa" aria-hidden />
            <div className="ne-banner-text">
              <h2 className="ne-h">{pick(lang, 'הוספת תשלום', 'إضافة دفعة', 'Add payment')}</h2>
              <span className="ne-sub">
                {pick(lang, 'הוספת תשלום חדש לתיק הלקוח', 'إضافة دفعة جديدة إلى ملف الموكل', 'Add a new payment to the client\'s case')}
              </span>
            </div>
          </div>
        ) : (
          <h2 style={{ margin: 0, textAlign: 'center', padding: '0 48px' }}>
            {pick(lang, 'הוספת תשלום', 'إضافة دفعة', 'Add payment')}
          </h2>
        )}
      <form id="addPaymentForm" className="form-grid finance-add-form" onSubmit={onSubmit}>
        <div className="form-field">
          <label>{t('clientName')}</label>
          <input id="paymentClientInput" value={clientDisplayName(client || ({} as never), lang)} readOnly />
        </div>
        <div className="form-field">
          <label>{t('caseType')}</label>
          <input id="paymentCaseInput" value={caseName(c, lang)} readOnly />
        </div>
        <div className="form-field">
          <label>{pick(lang, 'סוג התשלום', 'نوع الدفعة', 'Payment type')}</label>
          <select
            id="paymentTypeInput"
            required
            value={paymentType}
            onChange={(e) => setPaymentType(e.target.value)}
          >
            <option value="fee">{pick(lang, 'שכר טרחה', 'أتعاب', 'Fee')}</option>
            <option value="court_fee">{pick(lang, 'אגרה', 'رسوم', 'Court fee')}</option>
            <option value="deposit">{pick(lang, 'פיקדון', 'وديعة', 'Deposit')}</option>
            <option value="misc">{pick(lang, 'שונות', 'متفرقات', 'Miscellaneous')}</option>
          </select>
        </div>
        <div className="form-field">
          <label>{t('amount')}</label>
          <input
            id="paymentAmountInput"
            type="number"
            min="0"
            step="1"
            required
            placeholder="0"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </div>
        <div className="form-field">
          <label>{t('description')}</label>
          <textarea
            id="paymentDescInput"
            placeholder={pick(lang, 'תיאור התשלום', 'وصف الدفعة', 'Payment description')}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
        </div>
        <div className="modal-actions">
          <button type="submit" className="save-payment">
            {t('save')}
          </button>
          <button
            type="button"
            className="cancel-payment"
            id="cancelPaymentBtn"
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
