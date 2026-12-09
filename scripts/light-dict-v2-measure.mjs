// light-dict-v2-measure.mjs — the one measurement of LIGHT's dictionary v2 (claim LS4 in data/light-dict-v2-claims.json, sealed in a pushed commit BEFORE this ran).
//   node scripts/light-dict-v2-measure.mjs --list                          the real stores of this machine, by the sealed rule (the LS rule), and the hash of their paths
//   node scripts/light-dict-v2-measure.mjs --run --v1 <v1 file> [--index <estate-index.json>]
//   node scripts/light-dict-v2-measure.mjs --check                         (CI) the committed v2 against the public filter and its pins; the verdicts re-derived from the record
// The list names local folders and stays local (git-ignored); the record (data/light-dict-v2-run.json) holds numbers, one row per store, no path.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { homedir } from 'node:os';
import { makeStore } from '../vendor/light/light-store.mjs';
import { findStores, listHash } from './light-store-measure.mjs';
import { findings, privateRe } from './light-dict-v2.mjs';

const root = new URL('..', import.meta.url);
const CLAIMS = new URL('data/light-dict-v2-claims.json', root), LIST = new URL('data/light-dict-v2-stores.local.json', root), RUN = new URL('data/light-dict-v2-run.json', root), V2 = new URL('vendor/light/dict/v2.dict', root);
const sha = (b) => createHash('sha256').update(b).digest('hex');
const median = (xs) => { const s = [...xs].sort((a, b) => a - b), n = s.length; return n === 0 ? 0 : n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };

/** the verdicts, from the record's numbers alone */
export function verdicts(claims, run) {
  const rows = run.stores, m1 = median(rows.map((r) => r.bytes / r.v1)), m2 = median(rows.map((r) => r.bytes / r.v2));
  const d = run.dict;
  return [
    { id: 'LS4a', pass: d.sha256 === claims.dict.v2sha256 && d.publicFindings === 0 && d.privateNamesFound === 0 && d.privateNamesChecked > 0 && d.linesNotFromV1 === 0 && d.v1sha256 === claims.dict.v1sha256, result: `${d.publicFindings} public-filter findings, ${d.privateNamesFound} of ${d.privateNamesChecked} private repository names, ${d.linesNotFromV1} lines not from v1; ${d.linesDropped} lines of v1 left out` },
    { id: 'LS4b', pass: rows.length > 0 && m2 >= claims.claims.find((c) => c.id === 'LS4b').bar && m2 >= m1 * claims.claims.find((c) => c.id === 'LS4b').keeps, result: `median ${m2.toFixed(2)}x under v2 against ${m1.toFixed(2)}x under v1 over ${rows.length} real stores (bars ${claims.claims.find((c) => c.id === 'LS4b').bar}x and ${Math.round(claims.claims.find((c) => c.id === 'LS4b').keeps * 100)}% of v1)` },
    { id: 'LS4c', pass: rows.length > 0 && rows.every((r) => r.roundTrip === true && r.legacyRead === true), result: `${rows.filter((r) => r.roundTrip).length} of ${rows.length} stores back byte for byte under v2; ${rows.filter((r) => r.legacyRead).length} of ${rows.length} written under v1 read through a v2 store that names v1` },
  ];
}

const mode = process.argv[2], arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
if (mode === '--list') {
  const rule = JSON.parse(readFileSync(new URL('data/light-store-claims.json', root), 'utf8')).storeRule;
  const list = findStores(homedir().split('\\').join('/'), rule);
  writeFileSync(LIST, JSON.stringify(list, null, 1) + '\n');
  console.log(JSON.stringify({ stores: list.length, listSha256: listHash(list) }));
} else if (mode === '--run') {
  const claims = JSON.parse(readFileSync(CLAIMS, 'utf8')), home = homedir().split('\\').join('/');
  const rule = JSON.parse(readFileSync(new URL('data/light-store-claims.json', root), 'utf8')).storeRule, list = findStores(home, rule);
  if (listHash(list) !== claims.storeSet.listSha256 || list.length !== claims.storeSet.count) { console.error('the stores on this machine are not the set the claims sealed: ' + list.length + ' now'); process.exit(2); }
  const v1 = new Uint8Array(readFileSync(arg('--v1'))), v2 = new Uint8Array(readFileSync(V2));
  if (sha(v1) !== claims.dict.v1sha256 || sha(v2) !== claims.dict.v2sha256) { console.error('a dictionary is not the one the claims sealed'); process.exit(2); }
  const s1 = makeStore(v1), s2 = makeStore(v2, undefined, [v1]);
  let names = [];
  if (arg('--index')) { const idx = JSON.parse(readFileSync(arg('--index'), 'utf8')); names = (Array.isArray(idx) ? idx : idx.repos || Object.values(idx).find(Array.isArray)).filter((r) => r.private === true).map((r) => r.name); }
  const text = Buffer.from(v2).toString('utf8'), pre = privateRe(names);
  const v1Lines = new Set(Buffer.from(v1).toString('utf8').split('\n'));
  const dict = { sha256: sha(v2), v1sha256: sha(v1), publicFindings: findings(text).length, privateNamesChecked: names.length, privateNamesFound: pre ? text.split('\n').filter((l) => pre.test(l)).length : 0, linesNotFromV1: text.split('\n').filter((l) => !v1Lines.has(l)).length, linesDropped: [...v1Lines].filter((l) => !new Set(text.split('\n')).has(l)).length };
  const rows = [];
  for (const rel of list) {
    const raw = new Uint8Array(readFileSync(home + '/' + rel));
    const a = s1.packBytes(raw), b = s2.packBytes(raw);
    const u = b.ok ? s2.unpackBytes(b.bytes) : { ok: false }, old = a.ok ? s2.unpackBytes(a.bytes) : { ok: false };
    const same = (x) => x.ok && Buffer.compare(Buffer.from(x.bytes), Buffer.from(raw)) === 0;
    rows.push({ i: rows.length + 1, kind: rel.endsWith('.jsonl') ? 'jsonl' : 'json', bytes: raw.length, v1: a.ok ? a.bytes.length : 0, v2: b.ok ? b.bytes.length : 0, roundTrip: same(u), legacyRead: same(old) });
  }
  const run = { kind: 'light-dict-v2.run', v: 1, at: new Date().toISOString(), claimsSha256: sha(readFileSync(CLAIMS)), listSha256: claims.storeSet.listSha256, dict, stores: rows };
  run.verdicts = verdicts(claims, run);
  writeFileSync(RUN, JSON.stringify(run, null, 1) + '\n');
  for (const v of run.verdicts) console.log((v.pass ? 'PASS ' : 'FAIL ') + v.id + ' · ' + v.result);
} else if (mode === '--check') {
  const claims = JSON.parse(readFileSync(CLAIMS, 'utf8')), run = JSON.parse(readFileSync(RUN, 'utf8'));
  const v2 = readFileSync(V2), text = v2.toString('utf8');
  const again = verdicts(claims, run);
  const ok = sha(v2) === claims.dict.v2sha256 && findings(text).length === 0 && run.claimsSha256 === sha(readFileSync(CLAIMS)) && run.listSha256 === claims.storeSet.listSha256 && JSON.stringify(again) === JSON.stringify(run.verdicts) && run.stores.length === claims.storeSet.count && again.every((v) => v.pass);
  for (const v of again) console.log((v.pass ? 'PASS ' : 'FAIL ') + v.id + ' · ' + v.result);
  console.log(ok ? 'the record is whole: v2 is the sealed file, the public filter finds nothing in it, the verdicts re-derive' : 'the record does not match what was sealed');
  process.exit(ok ? 0 : 1);
}
