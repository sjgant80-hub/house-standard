// light-store-measure.mjs — the one measurement of the LIGHT store shim (claims LS1, LS2, LS3 in data/light-store-claims.json,
// sealed in a pushed commit BEFORE this ran).
//   node scripts/light-store-measure.mjs --list            build data/light-store-stores.local.json by the sealed rule, print its hash
//   node scripts/light-store-measure.mjs --run             measure every store in that list, write data/light-store-run.json
//   node scripts/light-store-measure.mjs --check           (CI) re-derive every verdict from the committed run record
// The list of real stores names local folders and organs, so it stays local (git-ignored); the run record carries only numbers,
// one row per store, with no path or name. Claims are decided by `verdicts`, from the record's numbers alone.
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';
import { homedir } from 'node:os';
import { pathToFileURL } from 'node:url';
import { makeStore, loadDict } from '../vendor/light/light-store.mjs';

const root = new URL('..', import.meta.url);
const CLAIMS = new URL('data/light-store-claims.json', root), LIST = new URL('data/light-store-stores.local.json', root), RUN = new URL('data/light-store-run.json', root);
const sha = (b) => createHash('sha256').update(b).digest('hex');
const median = (xs) => { const s = [...xs].sort((a, b) => a - b), n = s.length; return n === 0 ? 0 : n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };

/** the sealed rule, as code: which files on this machine are "the estate's real growing stores" */
export function findStores(home = homedir().split('\\').join('/'), rule = JSON.parse(readFileSync(CLAIMS, 'utf8')).storeRule) {
  const skip = new Set(rule.skipFolders), out = [];
  const since = Date.parse(rule.writtenSince);
  const walk = (d, depth) => {
    let names; try { names = readdirSync(d); } catch { return; }
    for (const n of names) {
      const p = d + '/' + n; let st; try { st = statSync(p); } catch { continue; }
      if (st.isDirectory()) { if (depth < rule.depth && !skip.has(n)) walk(p, depth + 1); continue; }
      if (!/\.jsonl?$/.test(n) || st.size < rule.minBytes || st.size > rule.maxBytes || st.mtimeMs < since) continue;
      out.push(relative(home, p).split('\\').join('/'));
    }
  };
  for (const r of rule.roots) walk(home + '/' + r, 0);
  return out.sort();
}
export const listHash = (list) => sha(Buffer.from(list.join('\n') + '\n'));

/** native parse of a store's plain bytes: a JSON file as one value, a JSONL file as its records; null when it is neither */
const nativeParse = (path, text) => {
  try {
    if (!path.endsWith('.jsonl')) return JSON.parse(text);
    const out = [];
    for (const l of text.split('\n')) if (l.trim() !== '') out.push(JSON.parse(l));
    return out;
  } catch { return null; }
};

/** the verdicts, from the record's numbers alone */
export function verdicts(claims, run) {
  const rows = run.stores, got = (id) => claims.claims.find((c) => c.id === id);
  const ratios = rows.map((r) => r.bytes / r.light);
  const med = median(ratios);
  return [
    { id: 'LS1', pass: run.fixtures.roundTrip === run.fixtures.total && rows.every((r) => r.roundTrip === true) && rows.length > 0, result: `${run.fixtures.roundTrip} of ${run.fixtures.total} fixtures and ${rows.filter((r) => r.roundTrip).length} of ${rows.length} real stores came back byte for byte` },
    { id: 'LS2', pass: rows.length > 0 && med >= got('LS2').bar, result: `median ${med.toFixed(2)}x over ${rows.length} real stores (bar ${got('LS2').bar}x); ${rows.filter((r) => r.bytes / r.light < got('LS2').bar).length} under the bar, ${rows.filter((r) => r.light > r.bytes).length} grew` },
    { id: 'LS3', pass: rows.length > 0 && rows.every((r) => r.readsPlain === true), result: `${rows.filter((r) => r.readsPlain).length} of ${rows.length} old plain files read back the same value` },
  ];
}

// a command line only when this file is the program: importing findStores and listHash must not run a measurement
const mode = process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href ? process.argv[2] : undefined;
if (mode === '--list') {
  const list = findStores();
  writeFileSync(LIST, JSON.stringify(list, null, 1) + '\n');
  console.log(JSON.stringify({ stores: list.length, listSha256: listHash(list) }));
} else if (mode === '--run') {
  const claims = JSON.parse(readFileSync(CLAIMS, 'utf8'));
  const home = homedir().split('\\').join('/'), list = findStores(home, claims.storeRule);
  if (listHash(list) !== claims.storeSet.listSha256 || list.length !== claims.storeSet.count) { console.error('the stores on this machine are not the set the claims sealed: ' + list.length + ' now, ' + listHash(list).slice(0, 12) + ' ≠ ' + claims.storeSet.listSha256.slice(0, 12)); process.exit(2); }
  // the committed run record was made under dictionary v1 (withdrawn: it named local models); re-running this is a v2 measurement, which LS4 makes on purpose
  const store = makeStore(loadDict(new URL('../vendor/light/dict/v2.dict', import.meta.url)));
  const fx = JSON.parse(readFileSync(new URL('test/fixtures-light.json', root), 'utf8'));
  let fxOk = 0;
  for (const f of fx) { const p = store.pack(f), u = p.ok ? store.unpack(p.bytes) : { ok: false }; if (u.ok && JSON.stringify(u.value) === JSON.stringify(f)) fxOk++; }
  const rows = [];
  for (const rel of list) {
    const abs = home + '/' + rel, raw = new Uint8Array(readFileSync(abs));
    const t0 = Date.now(), p = store.packBytes(raw), packMs = Date.now() - t0;
    const t1 = Date.now(), u = p.ok ? store.unpackBytes(p.bytes) : { ok: false }, unpackMs = Date.now() - t1;
    const roundTrip = p.ok && u.ok && u.format === 'light' && Buffer.compare(Buffer.from(u.bytes), Buffer.from(raw)) === 0;
    // the old plain file, read by the shim as it stands on disk (no LIGHT in it), against the language's own parse
    const text = Buffer.from(raw).toString('utf8'), want = nativeParse(rel, text);
    const r = rel.endsWith('.jsonl') ? store.readLines(abs) : store.readStore(abs, null);
    const readsPlain = want !== null && r.ok === true && r.format === 'plain' && JSON.stringify(r.value) === JSON.stringify(want);
    rows.push({ i: rows.length + 1, kind: rel.endsWith('.jsonl') ? 'jsonl' : 'json', bytes: raw.length, light: p.ok ? p.bytes.length : 0, packMs, unpackMs, roundTrip, readsPlain });
  }
  const run = { kind: 'light-store.run', v: 1, at: new Date().toISOString(), claimsSha256: sha(readFileSync(CLAIMS)), listSha256: claims.storeSet.listSha256, fixtures: { total: fx.length, roundTrip: fxOk }, stores: rows };
  run.verdicts = verdicts(claims, run);
  writeFileSync(RUN, JSON.stringify(run, null, 1) + '\n');
  for (const v of run.verdicts) console.log((v.pass ? 'PASS ' : 'FAIL ') + v.id + ' · ' + v.result);
} else if (mode === '--check') {
  const claims = JSON.parse(readFileSync(CLAIMS, 'utf8')), run = JSON.parse(readFileSync(RUN, 'utf8'));
  const again = verdicts(claims, run);
  const ok = run.claimsSha256 === sha(readFileSync(CLAIMS)) && run.listSha256 === claims.storeSet.listSha256 && JSON.stringify(again) === JSON.stringify(run.verdicts) && run.stores.length === claims.storeSet.count;
  for (const v of again) console.log((v.pass ? 'PASS ' : 'FAIL ') + v.id + ' · ' + v.result);
  console.log(ok ? 'the record is whole: sealed claims, sealed set, verdicts re-derived' : 'the record does not match what was sealed');
  process.exit(ok ? 0 : 1);
}
