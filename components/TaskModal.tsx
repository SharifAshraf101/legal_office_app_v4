'use client';

import { officeMarkup } from '@/lib/contentClass';
import { useMemo, useState, type FormEvent } from 'react';
import { useAppState } from '@/hooks/useAppState';
import { useModalStack } from '@/hooks/useModalStack';
import { useT } from '@/hooks/useT';
import { pick } from '@/lib/translations';
import { useWorkAreaFill } from '@/hooks/useWorkAreaFill';
import { useBackHandler } from '@/hooks/useBackHandler';
import { useDeleteConfirm } from '@/hooks/useDeleteConfirm';
import { caseName, clientName } from '@/lib/cases';
import {
  nextTaskId,
  removeTaskEverywhere,
  taskPriorityLabel,
  taskStatusLabel,
  taskText,
} from '@/lib/tasks';
import type { Task } from '@/types';

/**
 * Port of showTaskModal (source line 5058) + saveTaskForm (around 5060).
 *
 * Opens for both "new task" (no editTaskId) and "edit existing task" flows.
 * If a `preselectedCaseId` is passed (e.g. clicked "new task" from inside
 * CaseDetail) the case selector starts on that case.
 */
export interface TaskModalProps {
  preselectedCaseId?: string;
  editTaskId?: string;
}

export function TaskModal({ preselectedCaseId = '', editTaskId = '' }: TaskModalProps) {
  const { state, dispatch } = useAppState();
  const { t, lang } = useT();
  const modalStack = useModalStack();
  // On a desktop the window fills the work area, like the clients screen.
  const { overlayRef, boxRef } = useWorkAreaFill(true);
  const confirmDelete = useDeleteConfirm();

  const existing = (state.tasksArr || []).find((x) => String(x.id) === String(editTaskId));

  const onDeleteTask = async () => {
    if (!existing) return;
    const ok = await confirmDelete(
      taskText('למחוק את המשימה מהרשימה?', 'حذف المهمة من القائمة؟', lang, 'Delete the task from the list?'),
    );
    if (!ok) return;
    const next = removeTaskEverywhere(
      String(existing.id),
      state.tasksArr,
      state.timelineItems,
    );
    dispatch({ type: 'SET_TASKS', tasks: next.tasks });
    dispatch({ type: 'SET_TIMELINE', timeline: next.timeline });
    modalStack.closeAll();
  };
  // New tasks start with an EMPTY case field — the office picks the case by
  // typing the client's name (see the case search-box below). Editing an
  // existing task, or "new task" launched from inside a case, pre-fills it.
  const defaultCaseId = existing?.caseId || preselectedCaseId || '';

  // "Client · case number · case title" — shown in the search input once a case
  // is picked, and as each result row's text.
  const caseLabelFor = (c: (typeof state.casesArr)[number]) =>
    [clientName(c.clientId, state.clients, lang), c.caseNumber, caseName(c, lang)]
      .filter(Boolean)
      .join(' · ');

  const [title, setTitle] = useState(existing?.title || '');
  const [caseId, setCaseId] = useState(defaultCaseId);
  const [caseQuery, setCaseQuery] = useState(() => {
    const c = state.casesArr.find((x) => String(x.id) === String(defaultCaseId));
    return c ? caseLabelFor(c) : '';
  });
  const [showCaseResults, setShowCaseResults] = useState(false);
  const [dueDate, setDueDate] = useState(existing?.dueDate || '');
  const [status, setStatus] = useState(existing?.status || 'open');
  const [priority, setPriority] = useState(existing?.priority || 'normal');
  const [notes, setNotes] = useState(existing?.notes || '');

  // Cases whose client name / number / title / court match what's typed.
  // Typing a client's name therefore lists exactly that client's cases.
  const caseResults = useMemo(() => {
    const q = caseQuery.trim().toLowerCase();
    const rows = state.casesArr.filter((c) => {
      if (!q) return true;
      const cl = state.clients.find((x) => x.id === c.clientId);
      const text = [cl?.name, cl?.nameAr, c.caseNumber, c.title, c.titleAr, c.court]
        .filter(Boolean)
        .join(' · ')
        .toLowerCase();
      return text.includes(q);
    });
    return rows.slice(0, 30);
  }, [caseQuery, state.casesArr, state.clients]);

  const pickCase = (id: string) => {
    const c = state.casesArr.find((x) => String(x.id) === String(id));
    if (!c) return;
    setCaseId(String(c.id));
    setCaseQuery(caseLabelFor(c));
    setShowCaseResults(false);
  };

  const close = () => modalStack.close(modalStack.topId() ?? 0);
  // The phone's BACK button closes this window, like its own X.
  useBackHandler(true, close);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) return;
    const c = state.casesArr.find((x) => String(x.id) === String(caseId));
    const isDone = status === 'done';

    if (existing) {
      const next = state.tasksArr.map((x) => {
        if (String(x.id) !== String(existing.id)) return x;
        return {
          ...x,
          title: trimmedTitle,
          caseId,
          clientId: c?.clientId || x.clientId || '',
          dueDate,
          status,
          priority,
          notes: notes.trim(),
          doneAt: isDone ? x.doneAt || new Date().toISOString() : '',
        };
      });
      dispatch({ type: 'SET_TASKS', tasks: next });
    } else {
      const newTask: Task = {
        id: nextTaskId(),
        createdAt: new Date().toISOString(),
        title: trimmedTitle,
        caseId,
        clientId: c?.clientId || '',
        dueDate,
        status,
        priority,
        notes: notes.trim(),
        doneAt: isDone ? new Date().toISOString() : '',
      };
      dispatch({ type: 'SET_TASKS', tasks: [...state.tasksArr, newTask] });
    }
    close();
  };

  const titleLabel = existing
    ? taskText('עריכת משימה', 'تعديل مهمة', lang, 'Edit task')
    : taskText('משימה חדשה', 'مهمة جديدة', lang, 'New task');

  return (
    <div
      ref={overlayRef}
      className="new-task-popup-overlay"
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
        className={
          'new-task-popup-box modal-box' +
          (existing ? ' edit-screen-box' : '') +
          (officeMarkup(state.homeStyle) ? ' ne-classic tk-classic' : '')
        }
        style={{
          position: 'relative',
          width: officeMarkup(state.homeStyle) ? 'min(800px, 94vw)' : 'min(520px, 92vw)',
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
            <i className="far fa-calendar-check ne-banner-fa" aria-hidden />
            <div className="ne-banner-text">
              <h2 className="ne-h">{titleLabel}</h2>
              <span className="ne-sub">
                {existing
                  ? taskText('עדכון פרטי המשימה במערכת', 'تحديث تفاصيل المهمة في النظام', lang, 'Update the task details in the system')
                  : taskText('הוספת משימה חדשה למערכת', 'إضافة مهمة جديدة إلى النظام', lang, 'Add a new task to the system')}
              </span>
            </div>
          </div>
        ) : (
          <h2 style={{ margin: 0, textAlign: 'center', padding: '0 48px' }}>
            {titleLabel}
          </h2>
        )}
      <form className="task-form" onSubmit={onSubmit}>
        <label className="full">
          <span className="tk-l">{taskText('שם המשימה', 'اسم المهمة', lang, 'Task name')}</span>
          <input
            id="taskTitleInput"
            type="text"
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={taskText(
              'לדוגמה: הכנת תגובה לבקשה',
              'مثال: إعداد رد على طلب',
              lang,
              'e.g. preparing a response to a motion',
            )}
          />
        </label>
        <label className="full">
          <span className="tk-l">{t('caseDetails')}</span>
          <div className="search-box">
            <input
              id="taskCaseInput"
              type="text"
              autoComplete="off"
              placeholder={taskText(
                'הקלד/י שם לקוח כדי לבחור תיק…',
                'اكتب اسم الموكل لاختيار الملف…',
                lang,
                'Type a client name to choose a case…',
              )}
              value={caseQuery}
              onChange={(e) => {
                setCaseQuery(e.target.value);
                setCaseId('');
                setShowCaseResults(true);
              }}
              onFocus={() => setShowCaseResults(true)}
              onBlur={() => setTimeout(() => setShowCaseResults(false), 160)}
            />
            <div className={'case-results' + (showCaseResults ? '' : ' is-hidden')}>
              {caseResults.length === 0 ? (
                <div className="case-result">
                  <strong>{taskText('לא נמצאו תוצאות', 'لا توجد نتائج', lang, 'No results found')}</strong>
                </div>
              ) : (
                caseResults.map((c) => (
                  <div
                    key={c.id}
                    className="case-result"
                    onMouseDown={(e) => {
                      e.preventDefault();
                      pickCase(String(c.id));
                    }}
                  >
                    <strong>{clientName(c.clientId, state.clients, lang)}</strong>
                    <span>{[c.caseNumber, caseName(c, lang)].filter(Boolean).join(' · ')}</span>
                  </div>
                ))
              )}
            </div>
          </div>
        </label>
        <label>
          <span className="tk-l">{taskText('תאריך יעד', 'تاريخ الاستحقاق', lang, 'Due date')}</span>
          <input
            id="taskDueInput"
            type="date"
            // en-IL: built-in calendar starts the week on Sunday (keeps DD/MM/YYYY).
            lang="en-IL"
            value={dueDate}
            onChange={(e) => setDueDate(e.target.value)}
          />
        </label>
        <label>
          <span className="tk-l">{t('status')}</span>
          <select
            id="taskStatusInput"
            value={status}
            onChange={(e) => setStatus(e.target.value)}
          >
            <option value="open">{taskStatusLabel('open', lang)}</option>
            <option value="progress">{taskStatusLabel('progress', lang)}</option>
            <option value="done">{taskStatusLabel('done', lang)}</option>
          </select>
        </label>
        <label>
          <span className="tk-l">{taskText('עדיפות', 'الأولوية', lang, 'Priority')}</span>
          <select
            id="taskPriorityInput"
            value={priority}
            onChange={(e) => setPriority(e.target.value)}
          >
            <option value="normal">{taskPriorityLabel('normal', lang)}</option>
            <option value="urgent">{taskPriorityLabel('urgent', lang)}</option>
            <option value="critical">{taskPriorityLabel('critical', lang)}</option>
          </select>
        </label>
        <label className="full">
          <span className="tk-l">{t('notes')}</span>
          <textarea
            id="taskNotesInput"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </label>
        <div className="task-form-actions">
          <button type="button" className="cancel" onClick={close}>
            {t('cancel')}
          </button>
          {existing && (
            <button
              type="button"
              className="edit-action-delete-btn"
              onClick={onDeleteTask}
            >
              <i className="fas fa-trash" />
              <span>{pick(lang, 'מחיקה', 'حذف', 'Delete')}</span>
            </button>
          )}
          <button type="submit" className="save">
            {t('save')}
          </button>
        </div>
      </form>
      </div>
    </div>
  );
}
