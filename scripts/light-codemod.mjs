// light-codemod.mjs — the deterministic wiring: no model. It finds the two store patterns an organ uses to keep JSON on disk, and swaps them for the
// LIGHT store shim's drop-ins (vendor/light/light-store.mjs: loadJson, saveJson), which read LIGHT or plain JSON and write LIGHT, atomically.
//
//   JSON.parse(readFileSync(PATH, 'utf8'))                          →  loadJson(PATH)
//   writeFileSync(PATH, JSON.stringify(VALUE[, null, N])[ + '\n'])  →  saveJson(PATH, VALUE)
//
// It only touches a call when the whole call matches one of those shapes exactly; anything else (a different encoding or flag, an append, an async write,
// a pattern spread over a helper) is LEFT and named. Whether a site SHOULD be wired is not this file's call: the caller passes `decide(site)` (the ripple
// asks: is the path a runtime store, is every reader of it converted). A lexer keeps strings, comments, regexes and template literals out of the matching.
//   analyse(source)                      → { sites: [{ kind, start, end, pathExpr, valueExpr?, line, resolved }], left: [{ why, line }] }
//   transform(source, { decide, shimRel }) → { source, wired: [...], left: [...] }
//   resolveTarget(expr, source)          → { frags, outside, relative, unresolved }

const WS = /\s/;
// i is before n. Written so the bound has one operator to flip, and flipping it breaks everything (a plain < or <= differs only past the end, where reading gives nothing)
const lt = (i, n) => Math.min(i, n) !== n;
const REGEX_OPENERS = '(,=:[!&|?{};+-*%^~<>';

/** a mask of the characters that are CODE (1), not inside a string, comment or regex (0); the inside of a template's ${…} is code */
export function codeMask(src) {
  const n = src.length, m = new Uint8Array(n);
  let i = 0, prev = null;
  function template() {
    while (lt(i, n)) {
      const c = src[i];
      if (c === '\\') { i += 2; continue; }
      if (c === '`') { i++; return; }
      if (c === '$' && src[i + 1] === '{') { i += 2; code(true); i++; continue; }
      i++;
    }
  }
  function code(inTemplate) {
    let depth = 0;
    while (lt(i, n)) {
      const c = src[i], d = src[i + 1];
      if (c === '/' && d === '/') { while (lt(i, n) && src[i] !== '\n') i++; continue; }
      if (c === '/' && d === '*') { const e = src.indexOf('*/', i + 2); i = e === -1 ? n : e + 2; continue; }
      if (c === "'" || c === '"') { i++; while (lt(i, n) && src[i] !== c && src[i] !== '\n') i += src[i] === '\\' ? 2 : 1; i++; prev = c; continue; }
      if (c === '`') { i++; template(); prev = '`'; continue; }
      if (c === '/' && (prev === null || REGEX_OPENERS.includes(prev))) {
        i++; let cls = false;
        while (lt(i, n) && src[i] !== '\n') { const ch = src[i]; if (ch === '\\') { i += 2; continue; } if (ch === '[') cls = true; else if (ch === ']') cls = false; else if (ch === '/' && !cls) { i++; break; } i++; }
        prev = '/'; continue;
      }
      if (c === '{') depth++;
      if (c === '}') { if (inTemplate && depth === 0) return; depth--; }
      m[i] = 1;
      if (!WS.test(c)) prev = c;
      i++;
    }
  }
  code(false);
  return m;
}

/** the index of the ')' that closes the '(' at open, counting only code; -1 when it does not close */
export function matchClose(src, mask, open) {
  let depth = 0;
  for (let i = open; lt(i, src.length); i++) {
    if (!mask[i]) continue;
    const c = src[i];
    if (c === '(') depth++;
    else if (c === ')') { depth--; if (depth === 0) return i; }
  }
  return -1;
}

/** split src[from, to) at top-level commas → [{ text, start, end }] (trimmed text, absolute offsets of the trimmed text) */
export function splitArgs(src, mask, from, to) {
  const out = [];
  let depth = 0, s = from;
  const push = (a, b) => { let x = a, y = b; while (lt(x, y) && WS.test(src[x])) x++; while (lt(x, y) && WS.test(src[y - 1])) y--; if (lt(x, y)) out.push({ text: src.slice(x, y), start: x, end: y }); };
  for (let i = from; lt(i, to); i++) {
    if (!mask[i]) continue;
    const c = src[i];
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') depth--;
    else if (c === ',' && depth === 0) { push(s, i); s = i + 1; }
  }
  push(s, to);
  return out;
}

const lineOf = (src, at) => { let l = 1; for (let i = 0; lt(i, at); i++) if (src.charCodeAt(i) === 10) l++; return l; };
const CALL = (names) => new RegExp(String.raw`(?<![\w$.])(?:(?:fs|fsp|fsPromises)\s*\.\s*)?(${names})\s*\(`, 'g');

/** every call to one of `names` in code → [{ name, start, end, args }]; start is the callee's first character, end is just past the ')' */
export function calls(src, mask, names) {
  const re = CALL(names), out = [];
  for (let m; (m = re.exec(src)); ) {
    if (!mask[m.index]) continue;
    const open = m.index + m[0].length - 1, close = matchClose(src, mask, open);
    if (close === -1) continue;
    out.push({ name: m[1], start: m.index, end: close + 1, args: splitArgs(src, mask, open + 1, close) });
  }
  return out;
}

const UTF8 = /^(['"])utf-?8\1$|^\{\s*encoding\s*:\s*(['"])utf-?8\2\s*\}$/i;

/** the readFileSync(PATH[, 'utf8']) that makes up the whole of `text` (optionally followed by .toString(…)), or null */
function wholeRead(text) {
  const m = codeMask(text), c = calls(text, m, 'readFileSync')[0];
  if (!c || c.start !== 0) return null;
  const rest = text.slice(c.end).trim();
  if (rest !== '' && !/^\.toString\(\s*(?:(['"])utf-?8\1\s*)?\)$/.test(rest)) return null;
  if (c.args.length < 1 || c.args.length > 2) return null;
  if (c.args.length === 2 && !UTF8.test(c.args[1].text)) return null;
  if (c.args.length === 1 && rest === '') return null;            // no encoding and no toString: a Buffer, which JSON.parse would stringify; not this pattern
  if (/^0$|stdin/i.test(c.args[0].text)) return null;
  return { pathExpr: c.args[0].text };
}

/** JSON.stringify(VALUE[, null|undefined, INDENT])[ + '\n'] as the whole of `text` → { valueExpr } or null */
function wholeStringify(text) {
  const m = codeMask(text), c = calls(text, m, 'JSON\\s*\\.\\s*stringify')[0];
  if (!c || c.start !== 0) return null;
  const rest = text.slice(c.end).trim();
  if (rest !== '' && !/^\+\s*(['"`])(?:\\r)?\\n\1$/.test(rest)) return null;
  if (c.args.length < 1 || c.args.length > 3) return null;
  if (c.args.length >= 2 && !/^(null|undefined)$/.test(c.args[1].text)) return null;
  return { valueExpr: c.args[0].text };
}

export function analyse(src) {
  const mask = codeMask(src), sites = [], left = [];
  for (const c of calls(src, mask, 'JSON\\s*\\.\\s*parse')) {
    if (c.args.length !== 1) continue;
    const r = c.args[0].text.includes('readFileSync') ? wholeRead(c.args[0].text) : null;
    if (r) sites.push({ kind: 'read', start: c.start, end: c.end, pathExpr: r.pathExpr, line: lineOf(src, c.start) });
    else if (/readFile\s*\(|readFileSync/.test(c.args[0].text)) left.push({ why: 'a JSON.parse of a read in a shape this does not rewrite (an encoding, a helper, an async read)', line: lineOf(src, c.start) });
  }
  for (const c of calls(src, mask, 'writeFileSync|appendFileSync|writeFile|appendFile')) {
    const line = lineOf(src, c.start);
    if (c.name === 'appendFileSync' || c.name === 'appendFile') { if (c.args[1] && /JSON\s*\.\s*stringify/.test(c.args[1].text)) left.push({ why: 'an append: the shim rewrites the whole store on every append, so a log is left for a decision', line }); continue; }
    if (c.name === 'writeFile') { if (c.args[1] && /JSON\s*\.\s*stringify/.test(c.args[1].text)) left.push({ why: 'an async write', line }); continue; }
    if (c.args.length < 2 || c.args.length > 3 || !/JSON\s*\.\s*stringify/.test(c.args[1].text)) continue;
    const s = wholeStringify(c.args[1].text);
    if (!s) { left.push({ why: 'a write of JSON in a shape this does not rewrite', line }); continue; }
    if (c.args[2] && !UTF8.test(c.args[2].text)) { left.push({ why: 'a write with options (a flag or a mode)', line }); continue; }
    sites.push({ kind: 'write', start: c.start, end: c.end, pathExpr: c.args[0].text, valueExpr: s.valueExpr, line });
  }
  for (const s of sites) s.resolved = resolveTarget(s.pathExpr, src, 0, mask);
  sites.sort((a, b) => a.start - b.start);
  return { sites, left };
}

const OUTSIDE = /\bhomedir\s*\(|\bos\.homedir|\btmpdir\s*\(|\bprocess\.env\b|\bHOME\b|\bUSERPROFILE\b|\bAPPDATA\b|^['"`]~/;
const RELATIVE = /\bprocess\.cwd\s*\(|\b__dirname\b|\bimport\.meta\b|\bfileURLToPath\b|\bHERE\b|\bROOT\b|\bDIR\b/;

/** what a path expression names: its string fragments, whether it reaches outside the repository (home, env, temp), whether it is anchored to the repo */
/** the expression that starts at `from`: up to the first top-level comma, semicolon, closing bracket or line end (a line that ends on an operator goes on) */
function takeExpr(src, mask, from) {
  let i = from, depth = 0, last = '';
  while (lt(i, src.length) && /[ \t]/.test(src[i])) i++;
  const start = i;
  for (; lt(i, src.length); i++) {
    if (!mask[i]) { if (!WS.test(src[i])) last = 'a'; continue; }   // a string, a regex or a template is an operand: a line that ends on one has ended
    const c = src[i];
    if (c === '(' || c === '[' || c === '{') depth++;
    else if (c === ')' || c === ']' || c === '}') { if (depth === 0) break; depth--; }
    else if (depth === 0 && (c === ',' || c === ';')) break;
    else if (depth === 0 && c === '\n' && last !== '' && !'+-*/?:&|=(,['.includes(last)) break;
    if (!WS.test(c)) last = c;
  }
  return src.slice(start, i);
}

export function resolveTarget(expr, src, depth = 0, mask = codeMask(src)) {
  const out = { frags: [], outside: false, relative: false, unresolved: false };
  const text = String(expr).trim();
  if (OUTSIDE.test(text)) out.outside = true;
  if (RELATIVE.test(text)) out.relative = true;
  const lit = /^(['"])((?:[^'"\\\n]|\\.)*)\1$/.exec(text);
  if (lit) { out.frags.push(lit[2]); return out; }
  for (const m of text.matchAll(/(['"])((?:[^'"\\\n]|\\.)*)\1/g)) out.frags.push(m[2]);
  for (const m of text.matchAll(/`((?:[^`\\]|\\.)*)`/g)) for (const part of m[1].split(/\$\{[^}]*\}/)) if (part) out.frags.push(part);
  if (depth >= 3) return out;   // three steps are followed, no more; the caller decides what an empty answer means
  // identifiers (A or A.b.c): look their definition up in the same file and resolve that, one more step
  for (const id of new Set(text.replace(/(['"`])(?:[^\\]|\\.)*?\1/g, ' ').match(/\b[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*\b/g) || [])) {
    if (/^(join|resolve|path|posix|os|process|env|homedir|tmpdir|cwd|import|meta|url|fileURLToPath|new|URL|String|encodeURIComponent|Date|now|slice|replace|toISOString)$/.test(id)) continue;
    const last = id.split('.').pop(), esc = last.replace(/\$/g, '\\$');
    const def = new RegExp(String.raw`(?:(?:const|let|var)\s+${esc}\s*=\s*|\b${esc}\s*:\s*)`).exec(src);
    if (!def || !mask[def.index]) continue;
    const inner = resolveTarget(takeExpr(src, mask, def.index + def[0].length), src, depth + 1, mask);
    out.frags.push(...inner.frags); out.outside = out.outside || inner.outside; out.relative = out.relative || inner.relative;
  }
  out.unresolved = out.frags.length === 0 && !out.outside;
  return out;
}

/** the module's own top-level imports end here: the offset where a new import line may go */
function importPoint(src) {
  let at = 0, m;
  const re = /^[ \t]*import\b[\s\S]*?(?:from\s*)?(['"])[^'"\n]+\1[ \t]*;?[ \t]*$/gm;
  const mask = codeMask(src);
  while ((m = re.exec(src)) && mask[m.index]) { const before = src.slice(at, m.index); if (/^[\s]*(?:(?:\/\/[^\n]*|\/\*[\s\S]*?\*\/|#![^\n]*)\s*)*$/.test(before) || at > 0) at = m.index + m[0].length; else break; }
  if (at === 0) { const lead = /^(?:#![^\n]*\n)?(?:\s*(?:\/\/[^\n]*\n|\/\*[\s\S]*?\*\/[ \t]*\n?))*/.exec(src); return { at: lead ? lead[0].length : 0, lineStart: true }; }
  return { at, lineStart: false };
}

/** transform(source, { decide, shimRel }) — rewrite every site decide() says yes to; add the import once. decide(site) → true | false | a reason (string = no) */
export function transform(src, opts = {}) {
  const { sites, left } = analyse(src), wired = [], rest = [...left];
  let out = src;
  const yes = [];
  for (const s of sites) {
    const d = opts.decide ? opts.decide(s) : true;
    if (d === true) yes.push(s); else rest.push({ why: typeof d === 'string' ? d : 'not wired by the caller', line: s.line, kind: s.kind });
  }
  if (!yes.length) return { source: src, wired, left: rest };
  if (/\b(?:loadJson|saveJson)\b/.test(src.replace(/JSON\s*\.\s*parse/g, ''))) return { source: src, wired: [], left: [...rest, { why: 'the file already uses the names loadJson or saveJson', line: 1 }] };
  for (const s of [...yes].sort((a, b) => b.start - a.start)) {
    const repl = s.kind === 'read' ? `loadJson(${s.pathExpr})` : `saveJson(${s.pathExpr}, ${s.valueExpr})`;
    out = out.slice(0, s.start) + repl + out.slice(s.end);
    wired.push({ kind: s.kind, line: s.line, pathExpr: s.pathExpr });
  }
  const names = [yes.some((s) => s.kind === 'read') ? 'loadJson' : null, yes.some((s) => s.kind === 'write') ? 'saveJson' : null].filter(Boolean).join(', ');
  const rel = opts.shimRel || './vendor/light/light-store.mjs';
  const { at, lineStart } = importPoint(out), nl = out.includes('\r\n') ? '\r\n' : '\n';
  const imp = `import { ${names} } from '${rel}';   // LIGHT (Konomi architecture, Thomas Frumkin): writes LIGHT, reads LIGHT or the old plain JSON`;
  out = lineStart ? out.slice(0, at) + imp + nl + out.slice(at) : out.slice(0, at) + nl + imp + out.slice(at);
  return { source: out, wired: wired.reverse(), left: rest };
}
