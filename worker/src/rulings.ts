// "פסיקת בית הדין השרעי" — the office's digest of Sharia Court of Appeals
// rulings, as a table in the CONTROL DB (shared by every office: it is
// reference law, not any office's data). Loaded from shariaRulingsData.ts on
// first use and reloaded when its version changes.
//
// Before a reply draft is written, relevantRulings() picks the topics the case
// is about (custody, alimony, housing, mahr / arbitration, jurisdiction,
// service, waqf) from the case title, court, document name and the case notes,
// and hands those sections to Claude to build the legal arguments on.

import type { Env } from './db';
import { SHARIA_RULINGS, SHARIA_RULINGS_VERSION } from './shariaRulingsData';

/** What marks a case as being about a topic — Hebrew + Arabic terms as they
 *  appear in case titles, court documents and the office's notes. */
const TOPIC_TERMS: Record<string, string[]> = {
  custody: ['משמורת', 'הסדרי ראייה', 'הסדרי שהות', 'זמני שהות', 'حضانة', 'الحضانة', 'مشاهدة', 'استضافة', 'المحضون', 'القاصر', 'مبيت'],
  alimony: ['מזונות', 'نفقة', 'النفقة', 'نشوز', 'ناشز', 'تمكين', 'الاحتباس'],
  housing: ['מדור', 'שכר דירה', 'דמי שכירות', 'ארנונה', 'سكن', 'مسكن', 'المسكن', 'أجرة', 'إيجار', 'أرنونا'],
  mahr: ['מוהר', 'מהר', 'מאוחר', 'مهر', 'المهر', 'مؤجل', 'معجل', 'شقاق', 'نزاع وشقاق', 'تفريق', 'خلع'],
  arbitration: ['שקאק', 'נזאע', 'בוררים', 'בורר', 'גירושין', 'פירוד', 'حكمين', 'الحكمين', 'تحكيم', 'التحكيم', 'شقاق', 'تفريق', 'طلاق'],
  jurisdiction: ['סמכות', 'כריכה', 'ענייני משפחה', 'בית המשפט לענייני משפחה', 'صلاحية', 'الصلاحية', 'اختصاص', 'شؤون الأسرة', 'شطب', 'تغيير الديانة'],
  service: ['המצאה', 'הומצא', 'ערעור', 'מועד', 'تبليغ', 'التبليغ', 'ناسوخ', 'فاكس', 'استئناف', 'الاستئناف'],
  waqf: ['ווקף', 'וקף', 'הקדש', 'وقف', 'الوقف', 'متولي', 'المتولي', 'أوقاف'],
};

const MAX_TOPICS = 3;
const MAX_CHARS = 16000;

async function ensureRulings(env: Env): Promise<void> {
  await env.CONTROL_DB.prepare(
    `CREATE TABLE IF NOT EXISTS sharia_rulings (
       id INTEGER PRIMARY KEY AUTOINCREMENT,
       topic_key TEXT NOT NULL,
       topic TEXT NOT NULL,
       section TEXT NOT NULL,
       rulings TEXT,
       content TEXT NOT NULL,
       version INTEGER NOT NULL
     )`,
  ).run();
  const v = await env.CONTROL_DB.prepare('SELECT MAX(version) AS v FROM sharia_rulings').first<{ v: number | null }>();
  if (Number(v?.v || 0) === SHARIA_RULINGS_VERSION) return;
  const stmts = [env.CONTROL_DB.prepare('DELETE FROM sharia_rulings')];
  for (const r of SHARIA_RULINGS) {
    stmts.push(
      env.CONTROL_DB.prepare(
        'INSERT INTO sharia_rulings (topic_key, topic, section, rulings, content, version) VALUES (?1, ?2, ?3, ?4, ?5, ?6)',
      ).bind(r.topic_key, r.topic, r.section, r.rulings, r.content, SHARIA_RULINGS_VERSION),
    );
  }
  await env.CONTROL_DB.batch(stmts);
}

/** The topics a text is about, most-mentioned first. */
export function topicsFor(text: string): string[] {
  const t = String(text || '');
  const scores = Object.entries(TOPIC_TERMS)
    .map(([key, terms]) => [key, terms.reduce((n, term) => n + (t.includes(term) ? 1 : 0), 0)] as const)
    .filter(([, n]) => n > 0)
    .sort((a, b) => b[1] - a[1]);
  return scores.slice(0, MAX_TOPICS).map(([k]) => k);
}

/** Sharia-court markers in a case's court / title / notes. */
export function looksSharia(text: string): boolean {
  return /שרעי|שרעית|شرعي|الشرعية|المحكمة الشرعية|بيت الدين الشرعي/.test(String(text || ''));
}

/** Every decision number the table cites, normalised to "<number>/<year>" so
 *  "320/2023" and "2023/320" are the same decision. */
export function decisionKey(raw: string): string {
  const [a, b] = raw.split('/');
  return a.length === 4 && b.length < 4 ? `${Number(b)}/${a}` : `${Number(a)}/${b}`;
}
export const KNOWN_DECISIONS: Set<string> = new Set(
  SHARIA_RULINGS.flatMap((r) => (r.rulings ? r.rulings.split(/,\s*/) : [])).map(decisionKey),
);
/** The table's decisions a text cites. */
export function citedKnownDecisions(text: string): string[] {
  const found = String(text || '').match(/\b\d{1,4}\/\d{4}\b|\b\d{4}\/\d{1,4}\b/g) || [];
  return [...new Set(found.map(decisionKey).filter((k) => KNOWN_DECISIONS.has(k)))];
}

/** The ruling sections for this case's topics, as one text block ('' = none).
 *  `sharia`: the case is before the Sharia court — rulings are then always
 *  given (the draft must cite them), falling back to the procedural topics
 *  (jurisdiction, service) when no subject topic matched. */
export async function relevantRulings(
  env: Env,
  caseText: string,
  sharia = false,
): Promise<{ text: string; topics: string[] }> {
  let topics = topicsFor(caseText);
  if (!topics.length && sharia) topics = ['jurisdiction', 'service'];
  if (!topics.length) return { text: '', topics };
  try {
    await ensureRulings(env);
    const ph = topics.map((_, i) => `?${i + 1}`).join(', ');
    const rs = await env.CONTROL_DB.prepare(
      `SELECT topic_key, topic, section, rulings, content FROM sharia_rulings WHERE topic_key IN (${ph}) ORDER BY id`,
    )
      .bind(...topics)
      .all<{ topic_key: string; topic: string; section: string; rulings: string | null; content: string }>();
    // Keep the topics in relevance order, then the document's own order.
    const rows = (rs.results ?? []).sort((a, b) => topics.indexOf(a.topic_key) - topics.indexOf(b.topic_key));
    let text = '';
    for (const r of rows) {
      const block = `## ${r.topic} — ${r.section}${r.rulings ? ` (القرارات: ${r.rulings})` : ''}\n${r.content}`;
      if (text.length + block.length > MAX_CHARS) break;
      text += (text ? '\n\n' : '') + block;
    }
    return { text, topics };
  } catch (e) {
    console.warn('[rulings] could not load the rulings table', e);
    return { text: '', topics };
  }
}

// ---------------------------------------------------------------------------
// Case-law research while drafting: the model searches the office's two
// case-law connectors itself (the Messages API's MCP connector) and cites what
// it found inside the draft.
// ---------------------------------------------------------------------------
export const MCP_BETA = 'mcp-client-2025-11-20';

type McpServer = { type: 'url'; name: string; url: string; authorization_token?: string };

/** The connectors that are set up (a URL each; the token is optional). */
export function caseLawServers(env: Env): McpServer[] {
  const out: McpServer[] = [];
  const add = (name: string, url?: string, token?: string) => {
    const u = String(url || '').trim();
    if (!/^https:\/\//i.test(u)) return;
    const t = String(token || '').trim();
    out.push({ type: 'url', name, url: u, ...(t ? { authorization_token: t } : {}) });
  };
  add('sharia-rulings', env.SHARIA_MCP_URL, env.SHARIA_MCP_TOKEN);
  add('dinrega', env.DINREGA_MCP_URL, env.DINREGA_MCP_TOKEN);
  return out;
}

/** The research rule added to the draft request, by the connectors in use. */
export function caseLawRule(servers: McpServer[]): string {
  if (!servers.length) return '';
  const sharia = servers.some((x) => x.name === 'sharia-rulings');
  const dinrega = servers.some((x) => x.name === 'dinrega');
  return (
    '\n\nبحث السوابق القضائية (إلزامي عند إعداد مسودة): بين يديك أدوات بحث في قواعد بيانات السوابق القضائية. إذا تبيّن من التصنيف أن المسودة مطلوبة، فابحث قبل صياغتها عن السوابق التي تدعم موقف موكّلنا في المسائل القانونية التي يثيرها المستند، ثم ضمِّن المسودة استشهاداً بها في مواضعها من الحجج. إذا لم تلزم مسودة فلا تبحث.\n' +
    (sharia
      ? '- مستند مرتبط بالمحكمة الشرعية ← ابحث في قاعدة قرارات المحاكم الشرعية (sharia_search) بالعربية أو بالعبرية، بكلمات المسألة نفسها، واقرأ القرار كاملاً (sharia_get_ruling) قبل أن تقتبس منه. هذه القاعدة هي المصدر الوحيد لسوابق المحاكم الشرعية.\n'
      : '') +
    (dinrega
      ? '- مستند أمام محكمة شؤون العائلة أو محكمة مدنية أخرى، أو مسألة يحكمها القانون المدني الإسرائيلي ← ابحث في «דין רגע»: بحث واحد عن الأحكام (verdict_search) لكل مسألة قانونية، بالعبرية ومع الوقائع كاملة، ثم اطلب نتائجه برقم البحث إلى أن يكتمل؛ واقرأ الحكم (verdict_lookup) قبل أن تقتبس منه. لنصوص القوانين والأنظمة استعمل law_search.\n'
      : '') +
    '- قواعد الاستشهاد: استشهد فقط بما أعادته الأدوات في هذا الطلب (أو بما ورد في <sharia_rulings>)، ولا تذكر أبداً حكماً أو رقم ملف من الذاكرة. اكتب الاستشهاد بالصيغة القانونية المعتادة بلغة المسودة: رقم الملف/القرار كما أعادته الأداة، أسماء الأطراف، المحكمة، وتاريخ الصدور إن وُجد، ثم المبدأ الذي يقرره الحكم وعلاقته بوقائع ملفنا. انسب إلى كل حكم ما ورد فيه فعلاً فقط. لا تضع في المسودة روابط ولا معرّفات داخلية للأدوات.\n' +
    '- ثلاثة إلى خمسة استشهادات وثيقة الصلة خير من كثيرة ضعيفة. إذا لم تُعد الأدوات شيئاً ذا صلة فلا تستشهد ولا تختلق، واكتب المسودة بالحجج القانونية وحدها.\n' +
    '- لا تكتب أي نص قبل البحث أو بين عمليات البحث؛ ردّك النصي الوحيد هو كائن التصنيف ثم <draft> بحسب صيغة الإخراج.'
  );
}

type Block = { type: string; text?: string; name?: string; server_name?: string; is_error?: boolean };

/** The model's answer: the text written AFTER its last search. */
export function finalText(content: Block[] | undefined): string {
  const blocks = content || [];
  let from = 0;
  blocks.forEach((b, i) => {
    if (b.type === 'mcp_tool_use' || b.type === 'mcp_tool_result') from = i + 1;
  });
  const tail = blocks.slice(from).filter((b) => b.type === 'text').map((b) => b.text || '').join('');
  // Nothing after the last search (cut short): fall back to all of the text.
  return (tail.trim() ? tail : blocks.filter((b) => b.type === 'text').map((b) => b.text || '').join('')).trim();
}

/** How many searches ran, per tool, and how many of them failed. */
export function researchStats(content: Block[] | undefined): { calls: Record<string, number>; errors: number } {
  const calls: Record<string, number> = {};
  let errors = 0;
  for (const b of content || []) {
    if (b.type === 'mcp_tool_use' && b.name) calls[b.name] = (calls[b.name] || 0) + 1;
    if (b.type === 'mcp_tool_result' && b.is_error) errors++;
  }
  return { calls, errors };
}
