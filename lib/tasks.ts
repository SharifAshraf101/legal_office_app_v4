// Task helpers. Ports of source 5017-5025, 5038-5040, 5055. Names preserved.

import type { Case, Client, Lang, Task, TimelineItem } from '@/types';
import { formatDMY } from './dates';
import { caseName, clientName } from './cases';
import { clientDisplayName } from './clients';

/** Source line 5017. */
export function tasksLabel(lang: Lang): string {
  return lang === 'ar' ? 'المهام' : lang === 'en' ? 'Tasks' : 'משימות';
}

/** Source line 5018. */
export function taskText(he: string, ar: string, lang: Lang, en: string): string {
  return lang === 'ar' ? ar : lang === 'en' ? en : he;
}

/** Source line 5019. */
export function taskStatusLabel(status: string | undefined, lang: Lang): string {
  const map: Record<string, string> = {
    open: taskText('פתוחה', 'مفتوحة', lang, 'Open'),
    progress: taskText('בטיפול', 'قيد المعالجة', lang, 'In progress'),
    done: taskText('בוצעה', 'تمت', lang, 'Done'),
  };
  return map[status ?? 'open'] || map.open;
}

/** Source line 5020. */
export function taskPriorityLabel(priority: string | undefined, lang: Lang): string {
  const map: Record<string, string> = {
    normal: taskText('רגילה', 'عادية', lang, 'Normal'),
    urgent: taskText('דחופה', 'مستعجلة', lang, 'Urgent'),
    critical: taskText('דחופה מאוד', 'عاجلة جداً', lang, 'Very urgent'),
  };
  return map[priority ?? 'normal'] || map.normal;
}

/** Source line 5021. */
export function taskStatusClass(status: string | undefined): string {
  return status === 'done'
    ? 'task-status-done'
    : status === 'progress'
      ? 'task-status-progress'
      : 'task-status-open';
}

/** Source line 5022. */
export function taskPriorityClass(priority: string | undefined): string {
  return priority === 'critical'
    ? 'task-priority-critical'
    : priority === 'urgent'
      ? 'task-priority-urgent'
      : 'task-priority-normal';
}

/** Source line 5023. */
export function taskClient(
  task: Task,
  cases: Case[],
  clients: Client[],
): Client {
  const c = cases.find((x) => String(x.id) === String(task.caseId || ''));
  return (
    clients.find(
      (x) => String(x.id) === String(task.clientId || c?.clientId || ''),
    ) || ({} as Client)
  );
}

/** Source line 5024. */
export function taskCase(task: Task, cases: Case[]): Case {
  return cases.find((x) => String(x.id) === String(task.caseId || '')) || ({} as Case);
}

/** Source line 5025. Due-date display + row class for overdue / today / no-date. */
export function taskDueInfo(
  task: Task,
  lang: Lang,
): { text: string; cls: string } {
  if (!task.dueDate) return { text: '-', cls: '' };
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const d = new Date(task.dueDate + 'T00:00:00');
  if (isNaN(d.getTime())) return { text: task.dueDate, cls: '' };
  const diff = Math.round((d.getTime() - today.getTime()) / 86400000);
  let suffix = '';
  if (task.status !== 'done') {
    if (diff < 0) suffix = taskText(' · באיחור', ' · متأخرة', lang, ' · Overdue');
    else if (diff === 0) suffix = taskText(' · היום', ' · اليوم', lang, ' · Today');
    else if (diff === 1) suffix = taskText(' · מחר', ' · غداً', lang, ' · Tomorrow');
  }
  const cls =
    task.status === 'done'
      ? ''
      : diff < 0
        ? 'task-row-overdue'
        : diff === 0
          ? 'task-row-due-today'
          : '';
  return {
    text: formatDMY(d) + suffix,
    cls,
  };
}

/** Source line 5038. */
export function taskSearchText(
  task: Task,
  cases: Case[],
  clients: Client[],
  lang: Lang,
): string {
  const c = taskCase(task, cases);
  const cl = taskClient(task, cases, clients);
  return [
    task.title,
    task.notes,
    task.status,
    task.priority,
    task.dueDate,
    caseName(c, lang),
    c.caseNumber,
    clientDisplayName(cl, lang),
    cl.phone,
    cl.idNumber,
  ]
    .filter(Boolean)
    .join(' ');
}

/** Source line 5039. Open tasks first, then by due date asc, then by createdAt desc. */
export function sortedTasks(items: Task[]): Task[] {
  return [...(items || [])].sort((a, b) => {
    const ad = a.status === 'done' ? 1 : 0;
    const bd = b.status === 'done' ? 1 : 0;
    if (ad !== bd) return ad - bd;
    const dueCmp = String(a.dueDate || '9999-12-31').localeCompare(
      String(b.dueDate || '9999-12-31'),
    );
    if (dueCmp !== 0) return dueCmp;
    return String(b.createdAt || '').localeCompare(String(a.createdAt || ''));
  });
}

/** Source line 5055. Open tasks for a single case, sorted. */
export function caseTaskItems(caseId: string, tasks: Task[]): Task[] {
  return sortedTasks(
    (tasks || []).filter((x) => String(x.caseId) === String(caseId) && x.status !== 'done'),
  );
}

/** New TASK-NNN id matching source line 5063 pattern. */
export function nextTaskId(): string {
  return 'TASK-' + Date.now();
}

// ---- Cross-store task deletion + AI-import dedup --------------------------
//
// A task can live in BOTH `state.tasksArr` (a Task record) AND
// `state.timelineItems` (an entry with type 'task'), created with DIFFERENT
// ids, and can be duplicated in tasksArr (a manual task + an AI "decision
// task"). So deleting in one screen used to leave copies behind in the others.
// `removeTaskEverywhere` clears every copy from both stores at once.

/** Stable key for an AI-imported decision task, so it is imported at most once
 *  and never resurrected after the user deletes it. */
export function decisionTaskKey(caseId: string, title: string): string {
  return 'task:' + String(caseId) + ':' + (title || '').trim();
}

const DECISION_IMPORT_KEYS_LS = 'law_decision_import_keys_v1';

/** Load the persisted set of already-imported / dismissed decision keys.
 *  Persisting across reloads is what stops a deleted AI task from coming back
 *  (the in-memory module Set used to reset on every page load). */
export function loadDecisionImportKeys(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = localStorage.getItem(DECISION_IMPORT_KEYS_LS);
    return new Set(raw ? (JSON.parse(raw) as string[]) : []);
  } catch {
    return new Set();
  }
}

/** Remember a decision key (imported or dismissed) so it survives reloads. */
export function rememberDecisionImportKey(set: Set<string>, key: string): void {
  set.add(key);
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(DECISION_IMPORT_KEYS_LS, JSON.stringify([...set]));
  } catch {
    /* ignore quota / serialization errors */
  }
}

// ---- One task, many copies ------------------------------------------------
// The same logical task can sit in tasksArr, in the timeline (type 'task') and
// as a calendar reminder titled "מועד דיוני: <title>" — under different ids and
// sometimes different dates. They are matched by (case, core title).

/** The prefix of a deadline reminder's title. Reminders are titled
 *  "תזכורת: <title>" ("تذكير: <title>"); records saved before that carry the
 *  old "מועד דיוני:" / "موعد إجرائي:" prefix, which is still recognized. */
export const REMINDER_PREFIX_RE = /^\s*(?:מועד דיוני|תזכורת|موعد إجرائي|تذكير):\s*/;

/** A stored reminder title as it is shown: the old "מועד דיוני:" prefix reads
 *  "תזכורת:" (Arabic "تذكير:"). Other titles are returned unchanged. */
export function reminderDisplayTitle(title?: string): string {
  return String(title || '')
    .replace(/^\s*מועד דיוני:\s*/, 'תזכורת: ')
    .replace(/^\s*موعد إجرائي:\s*/, 'تذكير: ');
}

/** A task/reminder title without the reminder prefix. */
export function taskCoreTitle(title?: string): string {
  return String(title || '').replace(REMINDER_PREFIX_RE, '').trim();
}

/** (case, core title) — the identity shared by every copy of one task. */
export function taskIdentityKey(caseId?: string, title?: string): string {
  return String(caseId || '') + '|' + taskCoreTitle(title);
}

/** Identity keys of the tasks marked done — their other copies (timeline
 *  entry, reminder) are hidden from the upcoming agenda. */
export function doneTaskKeys(tasks: Task[]): Set<string> {
  return new Set(
    (tasks || [])
      .filter((t) => t.status === 'done')
      .map((t) => taskIdentityKey(t.caseId, t.title)),
  );
}

/** Mark a task done everywhere: every tasksArr record with its identity turns
 *  'done'. When it has no record (it lives only in the timeline or as a
 *  reminder), a done record is added so every screen agrees it is finished. */
export function completeTaskEverywhere(
  ref: { caseId?: string; clientId?: string; title?: string },
  tasks: Task[],
): Task[] {
  const key = taskIdentityKey(ref.caseId, ref.title);
  const now = new Date().toISOString();
  let found = false;
  const next = (tasks || []).map((t) => {
    if (taskIdentityKey(t.caseId, t.title) !== key) return t;
    found = true;
    return { ...t, status: 'done', doneAt: now };
  });
  if (found) return next;
  return [
    ...next,
    {
      id: nextTaskId(),
      createdAt: now,
      title: taskCoreTitle(ref.title),
      caseId: ref.caseId || '',
      clientId: ref.clientId || '',
      dueDate: '',
      status: 'done',
      priority: 'normal',
      notes: '',
      doneAt: now,
    } as Task,
  ];
}

/** Remove a task from BOTH stores at once — every `tasksArr` record and every
 *  `timelineItems` (type 'task') entry that is the SAME logical task: matched
 *  by id, or by (title + caseId) so duplicates and the differently-id'd
 *  timeline twin are all cleared. Also records the task's decision key as
 *  "dismissed" so the AI decision-import won't recreate it. Returns the new
 *  arrays for SET_TASKS / SET_TIMELINE. */
export function removeTaskEverywhere(
  id: string,
  tasks: Task[],
  timeline: TimelineItem[],
): { tasks: Task[]; timeline: TimelineItem[] } {
  // Resolve title + caseId from whichever store holds this id.
  const ref =
    (tasks || []).find((t) => String(t.id) === String(id)) ||
    (timeline || []).find(
      (ti) => String(ti.id) === String(id) && ti.type === 'task',
    );
  const title = (ref?.title || '').trim();
  const caseId = ref?.caseId != null ? String(ref.caseId) : '';

  // Dismiss the AI key so the decision-import won't bring it back.
  if (title && caseId) {
    rememberDecisionImportKey(loadDecisionImportKeys(), decisionTaskKey(caseId, title));
  }

  const sameLogical = (cand: { id?: string; title?: string; caseId?: string }) =>
    String(cand.id) === String(id) ||
    (!!title &&
      !!caseId &&
      (cand.title || '').trim() === title &&
      String(cand.caseId) === caseId);

  return {
    tasks: (tasks || []).filter((t) => !sameLogical(t)),
    timeline: (timeline || []).filter(
      (ti) => !(ti.type === 'task' && sameLogical(ti)),
    ),
  };
}

// ---- Quick-filter bar helpers (source 7288-7322) -------------------------

export type TaskQuickFilter = 'all' | 'today' | 'overdue' | 'urgent' | 'open' | 'done';

// A filter another screen asks the Tasks screen to open with (the home page's
// "open tasks" figure). Read once, when the Tasks screen opens.
let requestedQuickFilter: TaskQuickFilter | null = null;
export function requestTaskQuickFilter(filter: TaskQuickFilter): void {
  requestedQuickFilter = filter;
}
export function takeRequestedTaskQuickFilter(): TaskQuickFilter | null {
  const f = requestedQuickFilter;
  requestedQuickFilter = null;
  return f;
}

function taskDateOnly(value: string | undefined): Date | null {
  if (!value) return null;
  const d = new Date(String(value).slice(0, 10) + 'T00:00:00');
  return isNaN(d.getTime()) ? null : d;
}
function taskToday(): Date {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  return d;
}
export function taskIsOverdue(task: Task): boolean {
  const d = taskDateOnly(task.dueDate);
  if (!d || task.status === 'done') return false;
  return d < taskToday();
}
export function taskIsToday(task: Task): boolean {
  const d = taskDateOnly(task.dueDate);
  const today = taskToday();
  return !!d && d.getTime() === today.getTime();
}
export function taskIsUrgent(task: Task): boolean {
  return task.priority === 'urgent' || task.priority === 'critical';
}

/** Source line 7299. */
export function taskQuickLabel(key: TaskQuickFilter, lang: Lang): string {
  const labels: Record<TaskQuickFilter, [string, string, string]> = {
    all: ['הכול', 'الكل', 'All'],
    today: ['להיום', 'لليوم', 'Due today'],
    overdue: ['באיחור', 'متأخرة', 'Overdue'],
    urgent: ['דחופות', 'مستعجلة', 'Urgent'],
    open: ['פתוחות', 'مفتوحة', 'Open'],
    done: ['בוצעו', 'تمت', 'Done'],
  };
  return lang === 'ar' ? labels[key][1] : lang === 'en' ? labels[key][2] : labels[key][0];
}

/** Source line 7310. */
export function taskMatchesQuickFilter(task: Task, mode: TaskQuickFilter): boolean {
  if (mode === 'today') return taskIsToday(task);
  if (mode === 'overdue') return taskIsOverdue(task);
  if (mode === 'urgent') return taskIsUrgent(task) && task.status !== 'done';
  if (mode === 'open') return task.status !== 'done';
  if (mode === 'done') return task.status === 'done';
  return true;
}

/** Source line 7318. */
export function taskFilterCounts(
  tasks: Task[],
): Record<TaskQuickFilter, number> {
  return {
    all: tasks.length,
    today: tasks.filter(taskIsToday).length,
    overdue: tasks.filter(taskIsOverdue).length,
    urgent: tasks.filter((t) => taskIsUrgent(t) && t.status !== 'done').length,
    open: tasks.filter((t) => t.status !== 'done').length,
    done: tasks.filter((t) => t.status === 'done').length,
  };
}
