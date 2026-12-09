// light-carry.mjs — carry LIGHT and the store shim into a repository (or any folder): the same eight files new.mjs gives a new build, byte for
// byte, so the vendored folder holds the shim's own pins (vendor/light/SOURCE.json) wherever it lands. Idempotent: a file already identical is left
// alone; a file that differs is replaced (the vendored folder is read-only by rule, so a difference is drift, and drift is undone).
//   node scripts/light-carry.mjs <folder> [--into vendor/light] [--dry] [--pin]
// In a git working tree it also makes sure .gitattributes holds `vendor/light/** -text`, so line-ending conversion never changes pinned bytes.
import { readFileSync, writeFileSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const FILES = ['codec.mjs', 'packet.mjs', 'sha256.mjs', 'vault.mjs', 'light-store.mjs', 'SOURCE.json', 'NOTICE', 'dict/v2.dict'];
// files an earlier carry left that a carry now removes: the withdrawn dictionary v1 named locally run models, and a repository must not keep it
export const OBSOLETE = ['dict/v1.txt'];
const HERE = fileURLToPath(new URL('../vendor/light/', import.meta.url));

/** carry(dir, { into, dry, pin }) → { copied:[…], unchanged:[…], removed:[…], attributes: bool }. pin: also write <into>/pin.test.mjs, a test that holds the folder to its pins
 *  and the shim to its contract wherever the repository's own test command finds it (node --test does, recursively). */
export function carry(dir, opts = {}) {
  const into = (opts.into || 'vendor/light').replace(/\/+$/, ''), copied = [], unchanged = [], removed = [];
  for (const f of OBSOLETE) { const old = join(dir, into, f); if (existsSync(old)) { if (opts.dry !== true) rmSync(old); removed.push(f); } }
  for (const f of FILES) {
    const src = readFileSync(HERE + f), to = join(dir, into, f);
    if (existsSync(to) && Buffer.compare(readFileSync(to), src) === 0) { unchanged.push(f); continue; }
    if (opts.dry !== true) { mkdirSync(dirname(to), { recursive: true }); writeFileSync(to, src); }
    copied.push(f);
  }
  if (opts.pin === true) {
    const t = readFileSync(HERE + '../../scripts/light-pin.template.mjs'), to = join(dir, into, 'pin.test.mjs');
    if (existsSync(to) && Buffer.compare(readFileSync(to), t) === 0) unchanged.push('pin.test.mjs');
    else { if (opts.dry !== true) writeFileSync(to, t); copied.push('pin.test.mjs'); }
  }
  let attributes = false;
  if (existsSync(join(dir, '.git'))) {
    const ga = join(dir, '.gitattributes'), line = into + '/** -text', cur = existsSync(ga) ? readFileSync(ga, 'utf8') : '';
    if (!cur.split(/\r?\n/).includes(line)) { attributes = true; if (opts.dry !== true) writeFileSync(ga, cur + (cur === '' || cur.endsWith('\n') ? '' : '\n') + line + '\n'); }
  }
  return { copied, unchanged, removed, attributes };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const a = process.argv.slice(2), at = a.indexOf('--into');
  const dir = a.find((x, i) => !x.startsWith('--') && a[i - 1] !== '--into');
  if (!dir) { console.error('usage: node scripts/light-carry.mjs <folder> [--into vendor/light] [--dry] [--pin]'); process.exit(2); }
  console.log(JSON.stringify(carry(dir, { into: at >= 0 ? a[at + 1] : undefined, dry: a.includes('--dry'), pin: a.includes('--pin') })));
}
