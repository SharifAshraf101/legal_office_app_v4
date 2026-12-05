// Builds public/ltr.css — the left-to-right mirror of the app's styles, used
// only when the interface language is English.
//
// The stylesheets (app/globals.css, app/zfold.css and the Tailwind utilities)
// were written for a right-to-left page: they say `margin-right`, `left: 0`,
// `text-align: right`. Hebrew and Arabic keep using them untouched. For
// English this script writes, for every rule, a twin that says the opposite
// side, and hooks/useThemeAndFont.ts loads the result while English is on.
//
// How a twin wins without changing the order the rules were written in:
//   @layer ltr-important  twins of declarations that were `!important`
//   @layer ltr-normal     twins of ordinary declarations
//   @layer ltr-reset      "this side is no longer set" for one-sided originals
// Every declaration in the three layers is `!important`, which puts all of
// them above the original sheet, and the layers above one another in that
// order. Inside a layer the rules keep their selectors and their order, so
// the same rule that won on the right wins on the left.
//
// For that to hold, a twin is written for EVERY declaration of a property
// group that has sides (all margins, all paddings, …), not only the ones that
// change — otherwise an unchanged `margin: 0` would lose to a twin it used to
// beat.
//
// Ordinary twins skip elements whose own `style` attribute sets the same
// group, because an inline style beats an ordinary rule in the original.
//
// Run by `npm run dev` and `npm run build` (see package.json).

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import postcss from 'postcss';
import selectorParser from 'postcss-selector-parser';
import tailwindcss from 'tailwindcss';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SOURCES = ['app/globals.css', 'app/zfold.css'];
const OUT = 'public/ltr.css';

// ── values ───────────────────────────────────────────────────────────────

/** Split a value on top-level whitespace (brackets and quotes stay whole). */
function parts(value, sep = /\s/) {
  const out = [];
  let depth = 0;
  let quote = '';
  let cur = '';
  for (const ch of value) {
    if (quote) {
      cur += ch;
      if (ch === quote) quote = '';
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      cur += ch;
    } else if (ch === '(') {
      depth++;
      cur += ch;
    } else if (ch === ')') {
      depth--;
      cur += ch;
    } else if (depth === 0 && sep.test(ch)) {
      if (cur) out.push(cur);
      cur = '';
    } else cur += ch;
  }
  if (cur) out.push(cur);
  return out;
}

/** `top right bottom left` → `top left bottom right`. */
function swapFour(value) {
  const p = parts(value);
  return p.length === 4 ? [p[0], p[3], p[2], p[1]].join(' ') : value;
}

/** Corner radii: top-left top-right bottom-right bottom-left, mirrored. */
function swapRadius(value) {
  const one = (v) => {
    const p = parts(v);
    if (p.length === 2) return [p[1], p[0]].join(' ');
    if (p.length === 3) return [p[1], p[0], p[1], p[2]].join(' ');
    if (p.length === 4) return [p[1], p[0], p[3], p[2]].join(' ');
    return v;
  };
  const halves = parts(value, /\//);
  return halves.map((h) => one(h.trim())).join(' / ');
}

function swapSideWord(value) {
  return value.replace(/\b(left|right)\b/g, (m) => (m === 'left' ? 'right' : 'left'));
}

function negate(v) {
  v = v.trim();
  if (/^[+-]?0(\.0+)?[a-z%]*$/i.test(v)) return v;
  if (v.startsWith('-')) return v.slice(1);
  if (v.startsWith('+')) return '-' + v.slice(1);
  if (/^[\d.]/.test(v)) return '-' + v;
  return `calc(-1 * ${v})`;
}

/** Mirror the horizontal part of translate functions. Rotations stay. */
function flipTransform(value) {
  return value.replace(/\b(translateX|translate3d|translate)\(([^()]*(?:\([^()]*\)[^()]*)*)\)/g, (m, fn, args) => {
    const a = parts(args, /,/).map((x) => x.trim());
    if (!a.length) return m;
    a[0] = negate(a[0]);
    return `${fn}(${a.join(', ')})`;
  });
}

// ── properties ───────────────────────────────────────────────────────────

const BORDER = /^border(-(top|right|bottom|left|inline|block)(-(start|end))?)?(-(width|style|color))?$/;
const RADIUS = /^border-.*radius$/;

/** The group a property is decided in, or '' when it has no sides. */
function family(prop) {
  if (/^margin(-|$)/.test(prop)) return 'margin';
  if (/^padding(-|$)/.test(prop)) return 'padding';
  if (/^(inset(-.+)?|top|right|bottom|left)$/.test(prop)) return 'inset';
  if (RADIUS.test(prop)) return 'radius';
  if (BORDER.test(prop)) return 'border';
  if (prop === 'text-align' || prop === 'float' || prop === 'clear' || prop === 'direction') return prop;
  return '';
}

/** What an element's own `style` attribute would contain if it set the group. */
const INLINE_KEYS = {
  margin: ['margin'],
  padding: ['padding'],
  inset: ['left', 'right', 'top', 'bottom', 'inset'],
  radius: ['radius'],
  border: ['border'],
  'text-align': ['text-align'],
  float: ['float'],
  clear: ['clear'],
  direction: ['direction'],
  transform: ['transform'],
  'background-position': ['background'],
};

function flipProp(prop) {
  if (prop === 'left') return 'right';
  if (prop === 'right') return 'left';
  return prop.replace(/-(left|right)(?=-|$)/, (m, s) => (s === 'left' ? '-right' : '-left'));
}

/** → { prop, value, reset } for the twin, or null when no twin is needed. */
function twin(prop, value) {
  const fam = family(prop);
  if (fam) {
    const p = flipProp(prop);
    let v = value;
    if (['margin', 'padding', 'inset', 'border-width', 'border-style', 'border-color'].includes(prop)) v = swapFour(value);
    else if (prop === 'border-radius') v = swapRadius(value);
    else if (prop === 'text-align' || prop === 'float' || prop === 'clear') v = swapSideWord(value);
    else if (prop === 'direction') v = value.replace(/\brtl\b/, 'ltr');
    return { fam, prop: p, value: v, reset: p !== prop ? prop : '' };
  }
  // Groups below are twinned only where the value itself changes: giving
  // every `transform` a twin would freeze the ones a keyframe animates.
  if (prop === 'transform') {
    const v = flipTransform(value);
    return v !== value ? { fam: 'transform', prop, value: v, reset: '' } : null;
  }
  if (prop === 'background-position' && /\b(left|right)\b/.test(value)) {
    return { fam: 'background-position', prop, value: swapSideWord(value), reset: '' };
  }
  return null;
}

// ── selectors ────────────────────────────────────────────────────────────

const LEGACY_PSEUDO_ELEMENTS = new Set([':before', ':after', ':first-line', ':first-letter']);

/** Add "…and its own style attribute does not set this group" to the element
 *  each selector ends on. `:where()` keeps the selector's weight unchanged. */
function exceptInline(selector, fam) {
  const guard = `:where(:not(${INLINE_KEYS[fam].map((k) => `[style*="${k}"]`).join(',')}))`;
  return selectorParser((list) => {
    list.each((sel) => {
      let at = null;
      let lastCombinator = -1;
      sel.each((node, i) => {
        if (node.type === 'combinator') lastCombinator = i;
      });
      sel.each((node, i) => {
        if (i <= lastCombinator || at) return;
        if (node.type === 'pseudo' && (node.value.startsWith('::') || LEGACY_PSEUDO_ELEMENTS.has(node.value.toLowerCase()))) at = node;
      });
      const g = selectorParser.pseudo({ value: guard });
      if (at) sel.insertBefore(at, g);
      else sel.append(g);
    });
  }).processSync(selector);
}

// ── walk ─────────────────────────────────────────────────────────────────

const NESTING = new Set(['media', 'supports', 'container', 'layer']);
const layers = {
  important: postcss.atRule({ name: 'layer', params: 'ltr-important' }),
  normal: postcss.atRule({ name: 'layer', params: 'ltr-normal' }),
  reset: postcss.atRule({ name: 'layer', params: 'ltr-reset' }),
};
let twins = 0;

function walk(container, into) {
  container.each((node) => {
    if (node.type === 'atrule') {
      if (!NESTING.has(node.name) || !node.nodes) return;
      const next = {};
      for (const k of Object.keys(into)) next[k] = postcss.atRule({ name: node.name, params: node.params });
      walk(node, next);
      for (const k of Object.keys(into)) if (next[k].nodes && next[k].nodes.length) into[k].append(next[k]);
      return;
    }
    if (node.type !== 'rule') return;
    // A rule already written for a left-to-right page says what it means: mirroring it
    // would turn it back to the right-to-left side.
    if (/\[dir=["']?ltr/.test(node.selector)) return;

    // layer → group → declarations
    const out = { important: new Map(), normal: new Map(), resetImportant: new Map(), resetNormal: new Map() };
    const add = (map, fam, prop, value) => {
      if (!map.has(fam)) map.set(fam, []);
      map.get(fam).push({ prop, value });
    };
    node.each((d) => {
      if (d.type !== 'decl' || d.prop.startsWith('--')) return;
      const t = twin(d.prop.toLowerCase(), d.value);
      if (!t) return;
      twins++;
      add(d.important ? out.important : out.normal, t.fam, t.prop, t.value);
      if (t.reset) add(d.important ? out.resetImportant : out.resetNormal, t.fam, t.reset, 'revert');
    });

    const emit = (target, map, guarded) => {
      for (const [fam, decls] of map) {
        const rule = postcss.rule({ selector: guarded ? exceptInline(node.selector, fam) : node.selector });
        for (const d of decls) rule.append({ prop: d.prop, value: d.value, important: true });
        target.append(rule);
      }
    };
    emit(into.important, out.important, false);
    emit(into.normal, out.normal, true);
    emit(into.reset, out.resetImportant, false);
    emit(into.reset, out.resetNormal, true);
  });
}

// ── run ──────────────────────────────────────────────────────────────────

const started = Date.now();
for (const file of SOURCES) {
  const from = resolve(root, file);
  const css = readFileSync(from, 'utf8');
  // Tailwind first, so the utilities the screens use are mirrored too.
  const built = await postcss([tailwindcss(resolve(root, 'tailwind.config.ts'))]).process(css, { from });
  walk(built.root, layers);
}

const sheet = postcss.root();
sheet.append(
  postcss.comment({
    text: ' GENERATED by scripts/build-ltr-css.mjs from app/globals.css + app/zfold.css. Do not edit: change the sources and run `node scripts/build-ltr-css.mjs`. ',
  }),
);
sheet.append(postcss.atRule({ name: 'layer', params: 'ltr-important, ltr-normal, ltr-reset' }));
sheet.append(layers.important, layers.normal, layers.reset);
const text = sheet.toString().replace(/\n\s*\n/g, '\n') + '\n';
writeFileSync(resolve(root, OUT), text);
console.log(`[ltr-css] ${OUT}: ${twins} declarations mirrored, ${(text.length / 1024).toFixed(0)} KB, ${Date.now() - started} ms`);
