// The office's own forms — files the office uploads once and finds again under
// "טפסים שימושיים". Kept by the Worker in the office's own storage space
// (worker/src/officeForms.ts); no other office sees them.

import { officeAuthHeader } from './officeToken';

const WORKER_URL = (process.env.NEXT_PUBLIC_WORKER_URL || '').replace(/\/$/, '');

export interface OfficeForm {
  id: string;
  title: string;
  ext: string;
  size: number;
  uploaded: string;
}

export const OFFICE_FORM_ACCEPT = '.pdf,.doc,.docx';
export const OFFICE_FORM_MAX_BYTES = 15 * 1024 * 1024;

/** null = the list could not be read (as opposed to "no forms yet"). */
export async function listOfficeForms(): Promise<OfficeForm[] | null> {
  try {
    const res = await fetch(WORKER_URL + '/api/office-forms', { headers: officeAuthHeader(), cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as { forms?: OfficeForm[] };
    return Array.isArray(data.forms) ? data.forms : [];
  } catch {
    return null;
  }
}

/** The saved form, or the reason it was refused (the Worker's error code). */
export async function uploadOfficeForm(file: File, title: string): Promise<{ form?: OfficeForm; error?: string }> {
  try {
    const q = new URLSearchParams({ name: file.name, title });
    const res = await fetch(WORKER_URL + '/api/office-forms?' + q.toString(), {
      method: 'POST',
      headers: { ...officeAuthHeader(), 'Content-Type': 'application/octet-stream' },
      body: file,
    });
    const data = (await res.json().catch(() => ({}))) as { form?: OfficeForm; error?: string };
    if (!res.ok || !data.form) return { error: data.error || 'failed' };
    return { form: data.form };
  } catch {
    return { error: 'failed' };
  }
}

/** Fetch the file with the office's session and hand it to the browser as a download. */
export async function downloadOfficeForm(form: OfficeForm): Promise<boolean> {
  try {
    const res = await fetch(WORKER_URL + '/api/office-forms/file?id=' + encodeURIComponent(form.id), {
      headers: officeAuthHeader(),
      cache: 'no-store',
    });
    if (!res.ok) return false;
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement('a');
    a.href = url;
    a.download = form.title.replace(/[\\/:*?"<>|]+/g, ' ').trim() + '.' + form.ext;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 30_000);
    return true;
  } catch {
    return false;
  }
}

export async function deleteOfficeForm(id: string): Promise<boolean> {
  try {
    const res = await fetch(WORKER_URL + '/api/office-forms/delete?id=' + encodeURIComponent(id), {
      method: 'POST',
      headers: officeAuthHeader(),
    });
    return res.ok;
  } catch {
    return false;
  }
}
