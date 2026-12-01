// Fills a Word (.docx) form in place.
//
// The office's own Word file is the template: wherever a detail belongs, the
// file carries the field's name in double braces — {{client_name}}. This module
// opens the file, writes the values over those markers and returns a new .docx.
// Everything else in the file (tables, fonts, the court's layout) is untouched.
//
// Word often stores one visible word as several pieces ("runs"), so a marker
// may be split across them; the search therefore works on a paragraph's joined
// text and writes the value into the piece where the marker begins.

import { DOCX_MIME, zipStore } from './docxWriter';

interface ZipEntry {
  name: string;
  data: Uint8Array;
}

async function inflateRaw(data: Uint8Array): Promise<Uint8Array> {
  const stream = new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

async function readZip(buf: ArrayBuffer): Promise<ZipEntry[]> {
  const bytes = new Uint8Array(buf);
  const view = new DataView(buf);
  // End-of-central-directory record: search backwards for its signature.
  let end = -1;
  for (let i = bytes.length - 22; i >= 0 && i >= bytes.length - 66000; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new Error('not a .docx file');
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const dec = new TextDecoder();
  const out: ZipEntry[] = [];
  for (let n = 0; n < count; n++) {
    if (view.getUint32(at, true) !== 0x02014b50) throw new Error('damaged .docx file');
    const method = view.getUint16(at + 10, true);
    const size = view.getUint32(at + 20, true);
    const nameLen = view.getUint16(at + 28, true);
    const extraLen = view.getUint16(at + 30, true);
    const commentLen = view.getUint16(at + 32, true);
    const local = view.getUint32(at + 42, true);
    const name = dec.decode(bytes.subarray(at + 46, at + 46 + nameLen));
    const dataAt = local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
    const raw = bytes.subarray(dataAt, dataAt + size);
    if (method === 0) out.push({ name, data: raw.slice() });
    else if (method === 8) out.push({ name, data: await inflateRaw(raw) });
    else throw new Error('unsupported compression in .docx file');
    at += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

const unesc = (s: string) =>
  s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const MARK = /\{\{\s*([a-z_0-9]+)\s*\}\}/gi;
const T_NODE = /<w:t(?: [^>]*)?>([^<]*)<\/w:t>|<w:t(?: [^>]*)?\/>/g;

function fillParagraph(par: string, value: (key: string) => string): string {
  const nodes: Array<{ at: number; len: number; text: string }> = [];
  for (const m of par.matchAll(T_NODE)) nodes.push({ at: m.index ?? 0, len: m[0].length, text: unesc(m[1] ?? '') });
  const joined = nodes.map((n) => n.text).join('');
  if (!joined.includes('{{')) return par;
  const marks = [...joined.matchAll(MARK)];
  if (!marks.length) return par;
  // Where each piece starts inside the joined text.
  const starts: number[] = [];
  nodes.reduce((sum, n, i) => ((starts[i] = sum), sum + n.text.length), 0);
  const pieceOf = (pos: number) => {
    let i = nodes.length - 1;
    while (i > 0 && starts[i] > pos) i--;
    return i;
  };
  // Last marker first, so earlier positions stay valid.
  for (const m of marks.reverse()) {
    const from = m.index ?? 0;
    const to = from + m[0].length;
    const a = pieceOf(from);
    const b = pieceOf(to - 1);
    const head = nodes[a].text.slice(0, from - starts[a]);
    const tail = nodes[b].text.slice(to - starts[b]);
    if (a === b) nodes[a].text = head + value(m[1]) + tail;
    else {
      nodes[a].text = head + value(m[1]);
      for (let i = a + 1; i < b; i++) nodes[i].text = '';
      nodes[b].text = tail;
    }
  }
  let out = '';
  let last = 0;
  for (const n of nodes) {
    const body = esc(n.text).replace(/\r?\n/g, '</w:t><w:br/><w:t xml:space="preserve">');
    out += par.slice(last, n.at) + `<w:t xml:space="preserve">${body}</w:t>`;
    last = n.at + n.len;
  }
  return out + par.slice(last);
}

function fillXml(xml: string, value: (key: string) => string): string {
  return xml.replace(/<w:p(?: [^>]*)?>[\s\S]*?<\/w:p>/g, (par) => fillParagraph(par, value));
}

const FILLABLE = /^word\/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$/;

/** The field names a Word template carries (its {{markers}}). */
export async function docxFieldKeys(file: ArrayBuffer): Promise<string[]> {
  const dec = new TextDecoder();
  const keys = new Set<string>();
  for (const e of await readZip(file)) {
    if (!FILLABLE.test(e.name)) continue;
    fillXml(dec.decode(e.data), (k) => (keys.add(k.toLowerCase()), ''));
  }
  return [...keys];
}

/** The Word template with every {{marker}} replaced by its value. A marker
 *  without a value becomes a blank line to fill by hand. */
export async function fillDocx(file: ArrayBuffer, values: Record<string, string>): Promise<Blob> {
  const dec = new TextDecoder();
  const enc = new TextEncoder();
  const entries = await readZip(file);
  const value = (key: string) => values[key.toLowerCase()] || '__________';
  const filled = entries.map((e) =>
    FILLABLE.test(e.name) ? { name: e.name, data: enc.encode(fillXml(dec.decode(e.data), value)) } : e,
  );
  return new Blob([zipStore(filled) as BlobPart], { type: DOCX_MIME });
}
