// light-report.mjs — the ripple's numbers, with no names: C1 against C0, what was carried and why the rest was not, what CI said, and what LIGHT measured on
// the JSON the repositories keep.
//   node scripts/light-report.mjs --state <folder with census.jsonl and ledger.jsonl> --c0 <census-c0.json> [--out <folder>]
// Writes census-c1.json and ripple-run.json to --out (default: the state folder); the names stay in the state folder's rows.
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const readJsonl = (f) => (existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
const median = (xs) => { const s = [...xs].sort((a, b) => a - b), n = s.length; return n === 0 ? 0 : n % 2 ? s[(n - 1) / 2] : (s[n / 2 - 1] + s[n / 2]) / 2; };
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0; };
const r2 = (x) => Math.round(x * 100) / 100;

/** one short, name-free category for a reason */
export function kindOf(reason) {
  const r = String(reason);
  const table = [
    [/committed data file/, 'writes a committed data file, which pages or CI may read'],
    [/not git-ignored/, 'writes a file in the repository that is not git-ignored'],
    [/not statically a \.json|cannot be resolved to one place/, 'the path of a write is not statically one .json or .jsonl file'],
    [/credential|report, a configuration|kept as text/, 'the file name says credential, report, configuration or result: kept as text'],
    [/output folder/, 'writes into an output folder that pages, people or customers read'],
    [/append/, 'an append-only log: the shim rewrites the whole store on every append, so it is left for a decision'],
    [/another estate repository names/, 'another estate repository (or a local script) names the same file'],
    [/outside the wired code names|another reader of this store/, 'a reader outside the wired code takes the file as text'],
    [/shape this does not rewrite|with options|async write/, 'a read or write in a shape the codemod does not rewrite'],
    [/no ES-module file/, 'no ES module writes JSON in a shape the codemod rewrites'],
    [/published package/, 'its published package would not hold the shim'],
    [/bare clone|did not finish in five minutes/, 'its own commands cannot gate it in a bare clone'],
    [/wiring undone/, 'wiring was undone: it broke the repository\'s own gate'],
    [/pins or checks what is under vendor|walks the whole tree|lists vendor|reads or pins everything under vendor/, 'a test or CI step of the repository pins or walks vendor/ or the whole tree (held, or reverted after its CI went red)'],
    [/went from green to red/, 'its CI went from green to red with the carry: reverted'],
    [/its own gate failed|its own tests failed/, 'its own tests failed with the carry'],
    [/already uses the names/, 'the file already uses the names loadJson or saveJson'],
    [/configuration-style/, 'the file name says configuration: kept as text'],
  ];
  for (const [re, k] of table) if (re.test(r)) return k;
  return null;
}

export function report({ c0, rows, ledger }) {
  const ledgerAll = ledger, latest = new Map(), ci = new Map();
  for (const l of ledger) { if (l.ciCheck) { if (l.ci) ci.set(l.name, l.ci); } else latest.set(l.name, l); }
  const organ = (r) => ['node-store', 'browser-store', 'channel'].includes(r.class);
  const organs = rows.filter(organ);
  const speaking = new Set(), carrying = new Set(), held = [], deferred = [], skipped = { browserStore: 0, channelOnly: 0, archived: 0, fork: 0, unread: 0 };
  const before = new Set(rows.filter((r) => organ(r) && r.signs && r.signs.light && !['house-standard', 'kar-router'].includes(r.name)).map((r) => r.name));
  for (const n of before) speaking.add(n);
  speaking.add('kar-router');                                  // phase 2: its counters, rotation state and old receipts are kept in LIGHT
  carrying.add('house-standard');                              // phase 1: the scaffold carries the shim and gives it to every new repository
  const reasons = {}, bump = (k) => { if (k) reasons[k] = (reasons[k] || 0) + 1; };
  for (const r of organs) {
    if (r.class === 'browser-store') { skipped.browserStore++; continue; }
    if (r.class === 'channel') { skipped.channelOnly++; continue; }
    if (!r.scanned) { skipped.unread++; continue; }
    if (r.archived) { skipped.archived++; continue; }
    if (r.fork) { skipped.fork++; continue; }
    const l = latest.get(r.name);
    if (!l) continue;
    if (l.status === 'speaking') speaking.add(r.name);
    else if (l.status === 'carrying') { if (!speaking.has(r.name)) carrying.add(r.name); for (const k of new Set((l.reasons || []).map(kindOf).filter(Boolean))) bump(k); }
    else if (l.status === 'speaking-already') speaking.add(r.name);
    else if (l.status === 'deferred') deferred.push(r.name);
    else held.push(r.name);
  }
  // each organ in exactly one bucket: speaking first, then carrying, then held, then deferred
  for (let i = held.length - 1; i >= 0; i--) if (speaking.has(held[i]) || carrying.has(held[i])) held.splice(i, 1);
  for (let i = deferred.length - 1; i >= 0; i--) if (speaking.has(deferred[i]) || carrying.has(deferred[i]) || held.includes(deferred[i])) deferred.splice(i, 1);
  const heldReasons = {};
  // one reason a repository: the first of its reasons that names why it was held (what it also could not wire is the carrying table's business)
  const WHY = [/pins or checks what is under vendor|walks the whole tree|lists vendor|reads or pins everything under vendor/, /went from green to red/, /wiring undone|its own gate failed|its own tests failed/, /bare clone|did not finish in five minutes/, /clone failed|push failed|commit failed|preflight/];
  for (const n of held) { const rs = (latest.get(n).reasons || []).map(String); const hit = WHY.map((w) => rs.find((r) => w.test(r))).find(Boolean) || rs[0] || 'no reason recorded'; const k = kindOf(hit) || hit.slice(0, 100); heldReasons[k] = (heldReasons[k] || 0) + 1; }
  // CI of the landed commits
  const cis = { success: 0, failure: 0, none: 0, pending: 0, unknown: 0 };
  for (const [n, l] of latest) if (l.commit) cis[(ci.get(n) || { state: 'unknown' }).state] = (cis[(ci.get(n) || { state: 'unknown' }).state] || 0) + 1;
  // what LIGHT measured on the JSON the repositories keep
  const rts = [...latest.values()].filter((l) => l.commit && l.rt && l.rt.files > 0 && l.rt.out > 0);
  const ratios = rts.map((l) => l.rt.in / l.rt.out), tin = rts.reduce((a, l) => a + l.rt.in, 0), tout = rts.reduce((a, l) => a + l.rt.out, 0);
  const landed = [...latest.values()].filter((l) => l.commit);
  const wired = [...latest.values()].filter((l) => l.status === 'speaking');
  const c1 = {
    kind: 'konomi-tongue.light.census', v: 2, name: 'C1', at: new Date().toISOString(), against: 'census-c0.json',
    organs: organs.length, c0: { organs: c0.organs, nodeStore: c0.nodeStore, browserStore: c0.browserStore, channelOnly: c0.channelOnly, carryingLight: c0.carryingLightAtCount },
    speaking: speaking.size, speakingParts: { before: before.size, rippleWired: [...latest.values()].filter((l) => l.status === 'speaking').length, router: 1, alreadyHadShim: [...latest.values()].filter((l) => l.status === 'speaking-already').length },
    carrying: carrying.size, held: held.length, deferred: deferred.length,
    skipped: { ...skipped, total: Object.values(skipped).reduce((a, b) => a + b, 0) },
    eligible: c0.ripple.eligible, notVisited: rows.filter((r) => r.scanned && r.class === 'node-store' && !r.archived && !r.fork && !latest.has(r.name)).length,
    carryingReasons: Object.fromEntries(Object.entries(reasons).sort((a, b) => b[1] - a[1])), heldReasons,
    ci: cis,
  };
  c1.sum = c1.speaking + c1.carrying + c1.held + c1.deferred + c1.skipped.total + [...latest.values()].filter((l) => l.status === 'held' && !organs.some((o) => o.name === l.name)).length;
  const run = {
    kind: 'konomi-tongue.light.ripple', v: 1, name: 'ripple', at: c1.at,
    landed: landed.length, reverted: [...ledgerAll.filter((l) => l.revertedFrom)].length, wiredRepos: wired.length, wiredFiles: wired.reduce((a, l) => a + ((l.wired && l.wired.files) || []).length, 0),
    gate: { ownCommands: landed.filter((l) => l.gate && l.gate.cmds > 0).length, noTestsOfTheirOwn: landed.filter((l) => l.gate && l.gate.cmds === 0).length },
    ci: cis,
    compression: { repos: rts.length, files: rts.reduce((a, l) => a + l.rt.files, 0), bytesIn: tin, bytesOut: tout, ratio: tout ? r2(tin / tout) : 0, medianRepo: r2(median(ratios)), p10: r2(pct(ratios, 0.1)), p90: r2(pct(ratios, 0.9)), roundTripFailures: rts.reduce((a, l) => a + (l.rt.bad || 0), 0) },
  };
  return { c1, run, names: { speaking: [...speaking].sort(), carrying: [...carrying].sort(), held: held.sort(), deferred: deferred.sort() } };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
  const state = opt('--state'), out = opt('--out', state);
  const r = report({ c0: JSON.parse(readFileSync(opt('--c0'), 'utf8')), rows: readJsonl(join(state, 'census.jsonl')), ledger: readJsonl(join(state, 'ledger.jsonl')) });
  writeFileSync(join(out, 'census-c1.json'), JSON.stringify(r.c1, null, 1) + '\n');
  writeFileSync(join(out, 'ripple-run.json'), JSON.stringify(r.run, null, 1) + '\n');
  writeFileSync(join(state, 'c1.names.local.json'), JSON.stringify(r.names, null, 1) + '\n');
  console.log(JSON.stringify({ c1: { ...r.c1, carryingReasons: undefined, heldReasons: undefined }, run: r.run }, null, 1));
}
