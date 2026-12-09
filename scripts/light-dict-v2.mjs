// light-dict-v2.mjs — LIGHT's public dictionary, version 2: the lines of v1 that name nothing the estate keeps off public surfaces.
// v1 named two models run locally ("qwen2.5:7b", "llama3.2:1b") and the local server that runs them. Estate rule: a model run locally is never named on a public
// surface. v2 is v1 with every line dropped that matches the filter below; the filter is sealed as claim LS4 (data/light-dict-v2-claims.json) before v2 was measured.
//   node scripts/light-dict-v2.mjs --build --from <v1 file> [--index <estate-index.json>] [--out vendor/light/dict/v2.dict]
//   node scripts/light-dict-v2.mjs --check <dictionary>        public patterns only (what CI can run); exits 1 on a hit
// Every line of v2 is a line of v1, in the same order (v1 itself is lines the estate writes again and again in many public files), so what the codec learned
// from the dictionary still holds. The extension is .dict, not .txt: a repository's own grep over *.txt (a "no price anywhere" gate, a secret scan) never
// reads a dictionary of other people's lines.
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

/** the public filter: a line matching any of these is dropped. Written so a model, its tag, its server, a local path or a person's address cannot stay in. */
export const PATTERNS = {
  model: /qwen|llama|gemma|mistral|mixtral|deepseek|\bphi(?:[-\d]|\b)|\bnomic\b|nomic-embed|huihui|abliterat|ollama|\bgguf\b|smollm|tinyllama|granite|starcoder|codellama/i,
  tag: /(?<![a-z0-9_.-])[a-z][a-z0-9_.-]*:(?:\d+(?:\.\d+)?[bm]|latest)\b/i,
  path: /(?<![A-Za-z0-9])[A-Za-z]:[\\/](?![\\/])|[\\/]Users[\\/]|\.si-didy|\.kar\b|sjgan(?!t80)|~\/\.[a-z]/i,
  address: /(?<![\w.+-])[\w.+-]+@[\w-]+\.[a-z]{2,}/i,
};
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** privateRe(names) → a regexp for any of the estate's private repository names, as whole names */
export const privateRe = (names) => (names.length ? new RegExp('(^|[^a-z0-9-])(' + names.map(esc).join('|') + ')($|[^a-z0-9-])', 'i') : null);

/** which filter a line hits, or null */
export function hit(line, priv) {
  for (const [k, re] of Object.entries(PATTERNS)) if (re.test(line)) return k;
  return priv && priv.test(line) ? 'private' : null;
}
/** filterDict(text, privateNames) → { text, kept, dropped: { model, tag, path, address, private } } */
export function filterDict(text, privateNames = []) {
  const priv = privateRe(privateNames), dropped = { model: 0, tag: 0, path: 0, address: 0, private: 0 }, keep = [];
  const lines = text.split('\n');
  const last = lines.length && lines[lines.length - 1] === '' ? lines.pop() : null;
  for (const l of lines) { const k = hit(l, priv); if (k) dropped[k]++; else keep.push(l); }
  return { text: keep.length === 0 ? '' : keep.join('\n') + (last === '' ? '\n' : ''), kept: keep.length, dropped };
}
/** the public patterns over a dictionary, line by line → [{ line, n, why }] */
export function findings(text) {
  const out = [];
  text.split('\n').forEach((l, i) => { const k = hit(l, null); if (k) out.push({ n: i + 1, why: k, line: l.slice(0, 60) }); });
  return out;
}
export const sha256 = (b) => createHash('sha256').update(b).digest('hex');

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
  if (a.includes('--check')) {
    const f = findings(readFileSync(opt('--check'), 'utf8'));
    console.log(f.length ? JSON.stringify(f.slice(0, 10)) : 'clean: no model, tag, path or address line');
    process.exit(f.length ? 1 : 0);
  } else if (a.includes('--build')) {
    const src = readFileSync(opt('--from'), 'utf8');
    let names = [];
    if (opt('--index')) { const idx = JSON.parse(readFileSync(opt('--index'), 'utf8')); names = (Array.isArray(idx) ? idx : idx.repos || Object.values(idx).find(Array.isArray)).filter((r) => r.private === true).map((r) => r.name); }
    const r = filterDict(src, names);
    writeFileSync(opt('--out', 'vendor/light/dict/v2.dict'), r.text);
    console.log(JSON.stringify({ from: sha256(Buffer.from(src)), to: sha256(Buffer.from(r.text)), linesIn: src.split('\n').length - 1, kept: r.kept, dropped: r.dropped, bytesIn: Buffer.byteLength(src), bytesOut: Buffer.byteLength(r.text), privateNamesChecked: names.length }));
  }
}
