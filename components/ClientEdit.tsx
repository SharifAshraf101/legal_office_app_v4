'use client';

import { useState, type FormEvent } from 'react';
import { useAppState } from '@/hooks/useAppState';
import { useModalStack } from '@/hooks/useModalStack';
import { useT } from '@/hooks/useT';
import { pick } from '@/lib/translations';
import { useDeleteConfirm } from '@/hooks/useDeleteConfirm';
import { clientDisplayName } from '@/lib/clients';
import { Modal } from './Modal';
import { ClientDetail } from './ClientDetail';

/**
 * Port of showClientEdit (source line 4269) + saveClientEdit (line 4282).
 *
 * Same per-language handling: in Arabic mode, the primary fields write
 * to nameAr/addressAr/notesAr; in Hebrew mode they write to name/address/notes.
 * The optional "other-language name" field always writes to the opposite
 * column, falling back to the primary value when blank.
 */
export interface ClientEditProps {
  clientId: string;
}

export function ClientEdit({ clientId }: ClientEditProps) {
  const { state, dispatch } = useAppState();
  const { t, lang } = useT();
  const modalStack = useModalStack();
  const confirmDelete = useDeleteConfirm();

  const c = state.clients.find((x) => x.id === clientId);

  // Hooks must run before the `if (!c)` early return (Rules of Hooks), so the
  // initial values are derived null-safely from `c`.
  const initialName = c ? clientDisplayName(c, lang) : '';
  const initialPhone = String(c?.phone || '');
  const initialIdNumber = String(c?.idNumber || '');
  const initialAddress =
    lang === 'ar' ? c?.addressAr || c?.address || '' : c?.address || c?.addressAr || '';
  const initialNotes =
    lang === 'ar' ? c?.notesAr || c?.notes || '' : c?.notes || c?.notesAr || '';
  const initialOtherName = lang === 'ar' ? c?.name || '' : c?.nameAr || '';
  const [name, setName] = useState(initialName);
  const [otherName, setOtherName] = useState(initialOtherName);
  const [phone, setPhone] = useState(initialPhone);
  const [idNumber, setIdNumber] = useState(initialIdNumber);
  const [address, setAddress] = useState(initialAddress);
  const [notes, setNotes] = useState(initialNotes);

  if (!c) return null;

  const onDeleteClient = async () => {
    const ok = await confirmDelete(
      pick(lang, 'האם למחוק את הלקוח ואת כל התיקים שלו לחלוטין?', 'هل تريد حذف هذا الموكل وكل قضاياه نهائياً؟', 'Delete the client and all of their cases permanently?'),
    );
    if (!ok) return;
    const clientCases = state.casesArr.filter((x) => x.clientId === clientId);
    const clientCaseIds = new Set(clientCases.map((x) => x.id));
    dispatch({
      type: 'SET_CLIENTS',
      clients: state.clients.filter((x) => x.id !== clientId),
    });
    dispatch({
      type: 'SET_CASES',
      cases: state.casesArr.filter((x) => x.clientId !== clientId),
    });
    dispatch({
      type: 'SET_EVENTS',
      events: state.eventsList.filter(
        (e) => e.clientId !== clientId && !clientCaseIds.has(e.caseId || ''),
      ),
    });
    dispatch({
      type: 'SET_TASKS',
      tasks: state.tasksArr.filter(
        (tk) => tk.clientId !== clientId && !clientCaseIds.has(tk.caseId || ''),
      ),
    });
    dispatch({
      type: 'SET_FINANCES',
      finances: state.finances.filter((f) => !clientCaseIds.has(f.caseId || '')),
    });
    dispatch({
      type: 'SET_DOCUMENTS',
      documents: state.documentsArr.filter(
        (d) => d.clientId !== clientId && !clientCaseIds.has(d.caseId || ''),
      ),
    });
    dispatch({
      type: 'SET_TIMELINE',
      timeline: state.timelineItems.filter(
        (ti) => !clientCaseIds.has(ti.caseId || ''),
      ),
    });
    modalStack.closeAll();
  };

  const otherNameLabel =
    pick(lang, 'שם הלקוח בערבית', 'اسم الموكل بالعبرية', 'Client name in Arabic');
  const title = pick(lang, 'פרטי לקוח', 'تفاصيل الموكل', 'Client details');
  const notesLabel =
    pick(lang, 'הערות קשורות ללקוח', 'ملاحظات مرتبطة بالموكل', 'Notes about the client');

  const close = () => modalStack.close(modalStack.topId() ?? 0);
  const backToDetail = () => {
    close();
    modalStack.open(<ClientDetail clientId={clientId} />);
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const updated = state.clients.map((x) => {
      if (x.id !== clientId) return x;
      const next = { ...x, phone, idNumber };
      if (lang === 'ar') {
        next.nameAr = name;
        next.addressAr = address;
        next.notesAr = notes;
        next.name = otherName;
        if (!next.address) next.address = address;
        if (!next.notes) next.notes = notes;
      } else {
        next.name = name;
        next.address = address;
        next.notes = notes;
        next.nameAr = otherName;
        if (!next.addressAr) next.addressAr = address;
        if (!next.notesAr) next.notesAr = notes;
      }
      return next;
    });
    dispatch({ type: 'SET_CLIENTS', clients: updated });
    backToDetail();
  };

  return (
    <Modal
      onClose={close}
      className="client-mobile-fullscreen client-details-existing-v137 client-detail-stable-v229"
      boxClassName="client-mobile-fullscreen-box client-detail-box-v225 client-detail-box-stable-v228 edit-screen-box"
    >
      <h2>{title}</h2>
      <div className="case-edit-toolbar client-edit-toolbar">
        <button type="button" className="case-edit-btn active">
          <i className="fas fa-pen" />
          <span>{t('edit')}</span>
        </button>
      </div>
      <form className="case-edit-form client-edit-form" onSubmit={onSubmit}>
        <label>
          {t('clientName')}
          <input
            id="editClientName"
            type="text"
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </label>
        <label>
          {otherNameLabel}
          <input
            id="editClientOtherName"
            type="text"
            value={otherName}
            onChange={(e) => setOtherName(e.target.value)}
          />
        </label>
        <label>
          {t('phone')}
          <input
            id="editClientPhone"
            type="tel"
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
          />
        </label>
        <label>
          {t('idNumber')}
          <input
            id="editClientIdNumber"
            type="text"
            value={idNumber}
            onChange={(e) => setIdNumber(e.target.value)}
          />
        </label>
        <label>
          {t('address')}
          <input
            id="editClientAddress"
            type="text"
            value={address}
            onChange={(e) => setAddress(e.target.value)}
          />
        </label>
        <label>
          {notesLabel}
          <textarea
            id="editClientNotes"
            rows={4}
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </label>
        <div className="case-edit-actions">
          <button type="button" className="cancel" onClick={backToDetail}>
            {t('cancel')}
          </button>
          <button
            type="button"
            className="edit-action-delete-btn"
            onClick={onDeleteClient}
          >
            {pick(lang, 'מחיקה', 'حذف', 'Delete')}
          </button>
          <button type="submit" className="save">
            {t('save')}
          </button>
        </div>
      </form>
    </Modal>
  );
}
