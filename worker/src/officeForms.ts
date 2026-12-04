// The office's own forms ("טפסים שימושיים" → the office's documents).
//
// Every office keeps its own form files here — a fee agreement, a power of
// attorney, its letterhead — next to the forms the system offers to everyone.
// The files live in the office's own space of the documents bucket
// (`<office>/office-forms/…`), so one office never sees another's.
//
//   GET  /api/office-forms                 the office's forms, newest first
//   POST /api/office-forms?title=&name=    add one (the file is the request body)
//   GET  /api/office-forms/file?id=        the file itself
//   POST /api/office-forms/delete?id=      remove one

import { corsHeaders, json } from './cors';
import type { Env } from './db';
import type { Ctx } from './tenant';

const MAX_BYTES = 15 * 1024 * 1024;
const MAX_FORMS = 100;
const TYPES: Record<string, string> = {
  pdf: 'application/pdf',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  doc: 'application/msword',
};
/** What an id may look like — it is the last part of the storage key, so
 *  nothing else is ever accepted from the browser. */
const ID_RE = /^[0-9]{10,16}-[a-z0-9]{6,12}\.(pdf|docx|doc)$/;

const prefix = (ctx: Ctx) => `${ctx.tenantId}/office-forms/`;
const decode = (s: string | undefined) => {
  try {
    return decodeURIComponent(s || '');
  } catch {
    return s || '';
  }
};

export async function listOfficeForms(request: Request, env: Env, ctx: Ctx): Promise<Response> {
  // `include` asks for each object's metadata (the title); the installed type
  // definitions predate the option.
  const listed = await env.DOCS.list({
    prefix: prefix(ctx),
    limit: 1000,
    include: ['customMetadata'],
  } as R2ListOptions);
  const forms = listed.objects
    .map((o) => {
      const id = o.key.slice(prefix(ctx).length);
      return {
        id,
        title: decode(o.customMetadata?.title) || id,
        ext: id.slice(id.lastIndexOf('.') + 1),
        size: o.size,
        uploaded: o.uploaded.toISOString(),
      };
    })
    .filter((f) => ID_RE.test(f.id))
    .sort((a, b) => (a.uploaded < b.uploaded ? 1 : -1));
  return json({ forms }, request, env);
}

export async function addOfficeForm(request: Request, env: Env, ctx: Ctx): Promise<Response> {
  const url = new URL(request.url);
  const name = (url.searchParams.get('name') || '').trim();
  const ext = name.slice(name.lastIndexOf('.') + 1).toLowerCase();
  if (!TYPES[ext]) return json({ error: 'unsupported_type' }, request, env, 400);
  const title = ((url.searchParams.get('title') || '').trim() || name.slice(0, name.lastIndexOf('.'))).slice(0, 150);
  if (!title) return json({ error: 'missing_title' }, request, env, 400);

  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > MAX_BYTES) return json({ error: 'file_too_large' }, request, env, 413);
  const bytes = await request.arrayBuffer();
  if (!bytes.byteLength) return json({ error: 'no_file' }, request, env, 400);
  if (bytes.byteLength > MAX_BYTES) return json({ error: 'file_too_large' }, request, env, 413);

  const existing = await env.DOCS.list({ prefix: prefix(ctx), limit: MAX_FORMS + 1 });
  if (existing.objects.length >= MAX_FORMS) return json({ error: 'too_many_forms' }, request, env, 409);

  const rand = crypto.randomUUID().replace(/-/g, '').slice(0, 8);
  const id = `${Date.now()}-${rand}.${ext}`;
  await env.DOCS.put(prefix(ctx) + id, bytes, {
    httpMetadata: { contentType: TYPES[ext] },
    // Encoded: object metadata travels as headers, which carry ASCII only.
    customMetadata: { title: encodeURIComponent(title) },
  });
  return json({ ok: true, form: { id, title, ext, size: bytes.byteLength, uploaded: new Date().toISOString() } }, request, env);
}

export async function officeFormFile(request: Request, env: Env, ctx: Ctx): Promise<Response> {
  const id = new URL(request.url).searchParams.get('id') || '';
  if (!ID_RE.test(id)) return json({ error: 'bad_id' }, request, env, 400);
  const obj = await env.DOCS.get(prefix(ctx) + id);
  if (!obj) return json({ error: 'not_found' }, request, env, 404);
  const headers = new Headers(corsHeaders(request, env));
  headers.set('Content-Type', obj.httpMetadata?.contentType || 'application/octet-stream');
  headers.set('Cache-Control', 'private, no-store');
  return new Response(obj.body, { status: 200, headers });
}

export async function deleteOfficeForm(request: Request, env: Env, ctx: Ctx): Promise<Response> {
  const id = new URL(request.url).searchParams.get('id') || '';
  if (!ID_RE.test(id)) return json({ error: 'bad_id' }, request, env, 400);
  await env.DOCS.delete(prefix(ctx) + id);
  return json({ ok: true }, request, env);
}
