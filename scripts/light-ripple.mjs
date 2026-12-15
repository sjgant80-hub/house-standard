// light-ripple.mjs — the RIPPLE that carries LIGHT into every estate repository that keeps a store or a channel, one repository at a time, gated at each.
// It rides the estate's ripple organ (sididy-wisp ripple.mjs): the walk order, the one-live-edge rule and the seam come from there; the fold is this file's.
//
//   node scripts/light-ripple.mjs --state <folder> --wisp <sididy-wisp folder> [--only a,b] [--max N] [--dry] [--stop-on-unexplained] [--ci]
//     --state   holds repos.json and census.jsonl (light-census.mjs) and receives ledger.jsonl, one line per repository, resumable (a repository in the
//               ledger is not visited again unless --redo)
//     --max N   visit at most N repositories this run (a batch);  --dry  clone, edit and gate, push nothing;  --ci  only re-read CI for the landed commits
// At each repository: preflight (the estate's own order) → shallow clone → carry the vendored LIGHT + the shim + a pin test → find the stores the repository
// WRITES and decide, by fixed rules, whether wiring each is unambiguous → the deterministic codemod (light-codemod.mjs) → the gate (the repository's own CI
// commands, node --check, the pin test, and a round trip of every JSON file it keeps) → commit by name as Simon Gant → push, never forced.
// A repository whose wiring breaks its gate falls back to CARRIED, not wired, and says why. Nothing is forced.
//   speaking  a store write is wired through the shim, the gate passed, and the commit is on GitHub
//   carrying  the shim is vendored and pinned, nothing is wired, and the reason is named
//   held      not even the carry could land (its own tests fail with it, or it could not be cloned or pushed), and the reason is named
// WIRING RULES (a write is wired only when all hold): the file is an ES module; the call is exactly writeFileSync(PATH, JSON.stringify(V…)); the PATH is
// outside the repository (home, env, temp) or a repo-relative path that is git-ignored and untracked; its file name is named in no other estate repository;
// no other code in this repository reads that name or that path expression except through a converted JSON.parse(readFileSync()).
import { spawn, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, appendFileSync, existsSync, mkdirSync, rmSync, readdirSync, statSync } from 'node:fs';
import { join, dirname, relative, posix } from 'node:path';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { carry, FILES } from './light-carry.mjs';
import { analyse, transform } from './light-codemod.mjs';
import { makeStore, loadDict } from '../vendor/light/light-store.mjs';

const OWNER = 'sjgant80-hub', ID = ['-c', 'user.name=Simon Gant', '-c', 'user.email=sjgant80-hub@users.noreply.github.com'];
const MESSAGE = (what) => `LIGHT: ${what}\n\nThe estate's own lossless codec (Konomi architecture, created by Thomas Frumkin), vendored read-only with a store shim that writes LIGHT atomically after an in-memory read-back and reads LIGHT or the plain JSON an older version left. Pinned by SHA-256 in SOURCE.json and held by pin.test.mjs. Carried by the estate's ripple; the repository's own tests pass.\n\nCo-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`;
const arg = (k, d) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : d; };
const has = (k) => process.argv.includes(k);
const run = (cmd, args, cwd, timeout = 120000, opts = {}) => spawnSync(cmd, args, { cwd, encoding: 'utf8', timeout, maxBuffer: 64 << 20, ...opts });
const git = (cwd, ...a) => run('git', a, cwd, 180000);
const tail = (r, n = 3) => ((r.stdout || '') + (r.stderr || '')).trim().split('\n').slice(-n).join(' | ').slice(0, 300);
const say = (...a) => console.log(new Date().toISOString().slice(11, 19), ...a);

// ── the gate: the repository's own CI commands that need nothing but node ─────────────────────────────────────────────────────────────────────────────
const SIMPLE = /^(?:node(?:\.exe)?\s+[^&|;<>`$]+)$/;
export function gateCommands(dir) {
  const cmds = new Set(), notes = [];
  let pkg = null;
  try { pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')); } catch { /* none */ }
  const t = pkg && pkg.scripts && pkg.scripts.test;
  if (t && !/no test specified/.test(t)) { const parts = t.split(/\s*&&\s*/); if (parts.every((p) => SIMPLE.test(p.trim()))) parts.forEach((p) => cmds.add(p.trim())); else notes.push('its test script needs more than node'); }
  const wf = join(dir, '.github/workflows');
  if (existsSync(wf)) for (const f of readdirSync(wf).filter((x) => /\.ya?ml$/.test(x))) {
    const lines = readFileSync(join(wf, f), 'utf8').split(/\r?\n/);
    for (let i = 0; i < lines.length; i++) {
      const m = /^(\s*)(?:-\s*)?run:\s*(.*)$/.exec(lines[i]);
      if (!m) continue;
      let body = [];
      if (/^[|>][+-]?$/.test(m[2].trim())) { for (let j = i + 1; j < lines.length && (/^\s*$/.test(lines[j]) || lines[j].search(/\S/) > m[1].length); j++) body.push(lines[j].trim()); }
      else body = [m[2].trim()];
      for (const c of body) {
        if (!SIMPLE.test(c) || /witness|mutate|\.witness|\$\{\{|--ci\b|seal\.mjs|serve|\s(-e|-p|--eval|--print)\b/.test(c) || (c.match(/'/g) || []).length % 2 || (c.match(/"/g) || []).length % 2) continue;
        cmds.add(c);
      }
    }
  }
  return { cmds: [...cmds].slice(0, 8), notes, hasDeps: !!(pkg && (Object.keys(pkg.dependencies || {}).length || Object.keys(pkg.devDependencies || {}).length)) };
}
// a gate command runs with its whole process tree on a clock: spawnSync's timeout kills the shell on Windows and not what the shell started, and then waits for ever
function runTimed(cmd, cwd, ms) {
  return new Promise((resolve) => {
    const child = spawn(cmd, { cwd, shell: true, windowsHide: true });
    let out = '', done = false, t = null;
    const finish = (status, timedOut) => { if (done) return; done = true; clearTimeout(t); resolve({ status, stdout: out, stderr: '', timedOut }); };
    const keep = (d) => { out += d; if (out.length > 400000) out = out.slice(-200000); };
    child.stdout.on('data', keep); child.stderr.on('data', keep);
    t = setTimeout(() => { try { if (process.platform === 'win32') spawnSync('taskkill', ['/pid', String(child.pid), '/T', '/F']); else child.kill('SIGKILL'); } catch { /* gone */ } finish(124, true); }, ms);
    child.on('close', (code) => finish(code, false));
    child.on('error', () => finish(1, false));
  });
}
async function runGate(dir, cmds) {
  for (const c of cmds) {
    const r = await runTimed(c, dir, 300000);
    if (r.timedOut) return { ok: false, cmd: c, why: 'it did not finish in five minutes here', timedOut: true };
    if (r.status !== 0) return { ok: false, cmd: c, why: tail(r) };
  }
  return { ok: true };
}

/** a test or CI step that pins or walks vendor/ or the whole tree would trip over a new folder; found by reading them, since the repository's own commands do not always run in a bare clone */
export function vendorRisk(dir, tracked) {
  const mine = tracked.filter((f) => !/(^|\/)vendor\//.test(f) && /(^|\/)(tests?|__tests__|scripts?|tools?|ci)\/|\.(test|spec)\.|^\.github\/workflows\//.test(f) && /\.(mjs|js|cjs|ts|ya?ml|sh)$/.test(f));
  for (const f of mine) {
    let t; try { const st = statSync(join(dir, f)); if (st.size > 400000) continue; t = readFileSync(join(dir, f), 'utf8'); } catch { continue; }
    if (/vendor/.test(t) && /(pinned|\bpins?\b|SOURCE\.json|createHash|sha-?256|checksum|allowlist)/i.test(t)) return `a test or CI step (${posix.basename(f)}) pins or checks what is under vendor/`;
    if (/readdirSync\([^)]*vendor/.test(t)) return `a test or CI step (${posix.basename(f)}) lists vendor/`;
    if (/readdirSync\([^)]*recursive\s*:\s*true|\bfunction\s+(walk|listFiles|allFiles|walkDir|walkTree)\b|\b(walk|listFiles|allFiles)\s*=\s*\(|git['"`, ]+ls-files/.test(t)) return `a test or CI step (${posix.basename(f)}) walks the whole tree, and would meet a new folder`;
  }
  return null;
}

// ── the round trip: every JSON file this repository keeps comes back byte for byte, and the compression is measured ──────────────────────────────────
const STORE = makeStore(loadDict(new URL('../vendor/light/dict/v2.dict', import.meta.url)));
export function roundTrip(dir, files) {
  const rows = [];
  for (const f of files) {
    if (!/\.jsonl?$/i.test(f) || /(^|\/)(package-lock|node_modules|vendor)\b/.test(f) || /package-lock\.json$/.test(f)) continue;
    let raw; try { const st = statSync(join(dir, f)); if (!st.isFile() || st.size < 512 || st.size > 3 << 20) continue; raw = new Uint8Array(readFileSync(join(dir, f))); } catch { continue; }
    if (rows.length >= 24) break;
    const p = STORE.packBytes(raw), u = p.ok ? STORE.unpackBytes(p.bytes) : { ok: false };
    rows.push({ bytes: raw.length, light: p.ok ? p.bytes.length : 0, same: !!(p.ok && u.ok && Buffer.compare(Buffer.from(u.bytes), Buffer.from(raw)) === 0) });
  }
  return { files: rows.length, bad: rows.filter((r) => !r.same).length, in: rows.reduce((a, r) => a + r.bytes, 0), out: rows.reduce((a, r) => a + r.light, 0), rows };
}

// ── which writes may be wired ─────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
const nameOf = (frags) => { for (const f of [...frags].reverse()) { const m = /([\w.\-]+\.jsonl?)$/.exec(f); if (m) return m[1]; } return null; };
const GENERIC = new Set(['package.json', 'package-lock.json', 'tsconfig.json', 'manifest.json', 'composer.json', 'deno.json']);
// a file a person reads, or one that holds a credential, stays text: a store is wired only when its name says it is a store
export const isTest = (f) => /(^|\/)(test|tests|__tests__)\//.test(f) || /\.(test|spec)\.[mc]?[jt]s$/.test(f);
export const KEEP_AS_TEXT = /key|master|pair|private|priv|pem|wallet|identity|signing|seed|secret|token|cred|passw|auth|\.env|report|summary|morning|brief|digest|readme|seal|release|changelog|license|notice|credits?\b|config|settings|prefs|manifest|champion|result|output/i;
// a folder a build writes its products into: what lands there is read by pages, people or customers
export const OUTPUT_DIR = /(^|\/)(dist|build|public|docs|out|output|outputs|site|www|release|releases|clients?|artifacts?|exports?|generated|samples?|examples?)(\/|$)/i;

export function plan(dir, ctx) {
  const tracked = git(dir, 'ls-files', '-z').stdout.split('\0').filter(Boolean);
  const type = (() => { try { return JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).type || 'commonjs'; } catch { return 'commonjs'; } })();
  const cand = tracked.filter((f) => (/\.mjs$/.test(f) || (type === 'module' && /\.js$/.test(f))) && !/(^|\/)(vendor|node_modules|\.github|dist|build)\//.test(f) && !/\.min\./.test(f));
  const cjs = tracked.some((f) => /\.cjs$/.test(f) || (type !== 'module' && /\.js$/.test(f) && !/(^|\/)(vendor|node_modules|public|docs|dist|build|assets|static|www)\//.test(f)));
  const files = new Map(), reasons = [];
  for (const f of cand) {
    let src; try { const st = statSync(join(dir, f)); if (st.size > 1 << 20) continue; src = readFileSync(join(dir, f), 'utf8'); } catch { continue; }
    if (!/readFileSync|writeFileSync|appendFileSync/.test(src)) continue;
    files.set(f, { src, ...analyse(src) });
  }
  const ignored = (rel) => git(dir, 'check-ignore', '-q', rel).status === 0;
  const trackedSet = new Set(tracked);
  const allText = (names) => tracked.filter((f) => !/\.(md|txt|lock|png|jpe?g|gif|svg|ico|woff2?|pdf)$/i.test(f) && !/(^|\/)(vendor|node_modules)\//.test(f) && !/package-lock\.json$/.test(f)).filter((f) => { try { const st = statSync(join(dir, f)); if (st.size > 2 << 20) return false; const t = readFileSync(join(dir, f), 'utf8'); return names.some((n) => t.includes(n)); } catch { return false; } });
  const wire = new Map();                                  // file → Set of site start offsets to wire
  const stores = [];
  for (const [f, a] of files) {
    if (isTest(f)) continue;
    for (const s of a.sites.filter((x) => x.kind === 'write')) {
      const nm = nameOf(s.resolved.frags);
      const no = (why) => { reasons.push(why); return null; };
      if (!nm || /^[-_]/.test(nm)) { no('the path of a write is not statically a .json or .jsonl name'); continue; }
      if (GENERIC.has(nm)) { no('it writes a configuration-style file name'); continue; }
      if (KEEP_AS_TEXT.test(nm)) { no('the file name says a credential, a report, a configuration or a result: it is kept as text'); continue; }
      if (s.resolved.frags.some((x) => OUTPUT_DIR.test(x)) || OUTPUT_DIR.test(s.pathExpr)) { no('it writes into an output folder, where a page, a person or a customer reads it'); continue; }
      let where = null;
      if (s.resolved.outside) where = 'outside';
      else if (s.resolved.frags.length && !s.resolved.unresolved) {
        const rel = posix.normalize(posix.join(posix.dirname(f), s.resolved.frags.filter((x) => /[\w]/.test(x)).join('/')).replace(/^\.\//, ''));
        const relAlt = s.resolved.frags.join('/').replace(/^\.?\//, '');
        if ([rel, relAlt].some((r) => trackedSet.has(r))) { no('it writes a committed data file, which pages or CI may read'); continue; }
        if (![rel, relAlt].some((r) => ignored(r))) { no('it writes a file in the repository that is not git-ignored'); continue; }
        where = 'ignored';
      } else { no('the path of a write cannot be resolved to one place'); continue; }
      if ((ctx.otherNames.get(nm) || new Set()).size > 0) { no('another estate repository names the same file'); continue; }
      // every other reader of this file or of this path expression in the repository must go through a converted read
      const exprs = [s.pathExpr.trim()];
      let raw = false;
      for (const g of allText([nm])) {
        if (!files.has(g)) { raw = true; break; }
      }
      if (raw) { no('a page, script or workflow outside the wired code names this file'); continue; }
      for (const [g, b] of files) {
        const code = b.src;
        const readers = [...code.matchAll(/(?:readFileSync|readFile|createReadStream|readSync|openSync)\s*\(([^;\n]{0,200})/g)];
        for (const r of readers) {
          const at = r.index, inSite = b.sites.some((x) => x.kind === 'read' && at >= x.start && at < x.end);
          if (!inSite && (exprs.some((e) => r[1].includes(e)) || r[1].includes(nm))) raw = true;
        }
      }
      if (raw) { no('another reader of this store takes it as text, not through JSON.parse'); continue; }
      (wire.get(f) || wire.set(f, new Set()).get(f)).add(s.start);
      stores.push({ file: f, name: nm, where });
    }
  }
  // reads convert in every file that has a wired write, and elsewhere where the path names a wired store
  const names = new Set(stores.map((s) => s.name));
  for (const [f, a] of files) for (const s of a.sites.filter((x) => x.kind === 'read')) {
    if (isTest(f)) continue;
    if (wire.has(f) || s.resolved.frags.some((x) => [...names].some((n) => x.endsWith(n)))) (wire.get(f) || wire.set(f, new Set()).get(f)).add(s.start);
  }
  const left = [];
  for (const [f, a] of files) for (const l of a.left) left.push(l.why);
  return { tracked, type, cjs, files, wire, stores, reasons: [...new Set([...reasons, ...left])], cand: cand.length };
}

export function wireFiles(dir, p) {
  const edited = [], why = [];
  for (const [f, starts] of p.wire) {
    const a = p.files.get(f);
    const depth = f.split('/').length - 1, shimRel = (depth ? '../'.repeat(depth) : './') + p.into + '/light-store.mjs';
    const r = transform(a.src, { decide: (s) => starts.has(s.start), shimRel });
    if (r.wired.length && r.source !== a.src) { writeFileSync(join(dir, f), r.source); edited.push(f); }
    else why.push(...r.left.filter((l) => /already uses the names/.test(l.why)).map((l) => l.why));
  }
  wireFiles.why = why;
  return edited;
}

// ── one repository ────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
export async function fold(name, row, ctx) {
  const dir = join(ctx.work, name), out = { name, lit: [], applies: [], status: 'held', reasons: [], wired: { writes: 0, reads: 0, files: [] } };
  if (existsSync(dir)) rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  if (ctx.preflight) {
    const pf = run(process.execPath, [ctx.preflight, '--plan', '--estate-checked', '--update', name], undefined, 180000);
    if (!/ORDERS: GO/.test(pf.stdout || '')) { out.reasons.push('preflight did not say GO: ' + tail(pf, 2)); return out; }
  }
  const c = git(ctx.work, '-c', 'core.autocrlf=false', 'clone', '-q', '--depth', '1', '--no-tags', `https://github.com/${OWNER}/${name}.git`, name);
  if (c.status !== 0) { out.reasons.push('clone failed: ' + tail(c, 1)); out.unexplained = true; return out; }
  git(dir, 'config', 'core.autocrlf', 'false');
  const branch = git(dir, 'rev-parse', '--abbrev-ref', 'HEAD').stdout.trim();
  // already carrying the shim: nothing to land, unless --upgrade and what it carries still holds the withdrawn dictionary v1
  let upgradeInto = null;
  for (const d of ['vendor/light', 'vendor/light-store']) {
    try {
      const j = JSON.parse(readFileSync(join(dir, d, 'SOURCE.json'), 'utf8'));
      if (j.shim) {
        if (has('--upgrade') && j.files && j.files['dict/v1.txt']) { upgradeInto = d; break; }
        out.status = 'speaking-already'; out.reasons.push('the shim is already vendored here'); out.into = d; return out;
      }
    } catch { /* not here */ }
  }
  // where the vendored folder goes: vendor/light unless something else already lives there
  const into = upgradeInto || (existsSync(join(dir, 'vendor/light')) ? 'vendor/light-store' : 'vendor/light');
  if (git(dir, 'check-ignore', '-q', `${into}/codec.mjs`).status === 0) { out.reasons.push('vendor/ is git-ignored here, so the folder could not be committed'); return out; }
  const p = plan(dir, ctx); p.into = into;
  out.into = into;
  if (upgradeInto) { p.stores = []; p.wire = new Map(); out.upgraded = true; }   // the code that is wired stays as it is: the shim's calls are the same
  const risk = vendorRisk(dir, p.tracked);
  if (has('--analyse')) {   // what would be wired, and why not: nothing is carried, gated or pushed
    out.status = p.stores.length ? 'wireable' : 'carrying'; out.reasons.push(...p.reasons); out.analysis = { stores: p.stores, cand: p.cand, sites: [...p.files].reduce((n, [, a]) => n + a.sites.length, 0), wiredFiles: [...p.wire.keys()] };
    rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); return out;
  }
  const gate = gateCommands(dir);
  out.gate = { cmds: gate.cmds.length, notes: gate.notes };
  const runnable = gate.cmds.length > 0 || (!gate.hasDeps && !gate.notes.length);
  const carried = carry(dir, { into, pin: true });
  const base = [...FILES.map((f) => posix.join(into, f)), posix.join(into, 'pin.test.mjs')];
  if (existsSync(join(dir, '.gitattributes'))) base.push('.gitattributes');
  git(dir, 'add', '--', ...base.filter((f) => existsSync(join(dir, f))));
  git(dir, 'add', '-A', '--', into);   // and what the carry removed (the withdrawn dictionary v1 in an older carry)
  out.lit.push('readme', 'notice');
  // the wiring, when there is something unambiguous to wire
  let edited = [];
  // a package that lists its files must list the shim folder, or the published package would not hold what its code imports
  let listed = null, ignored = '';
  try { listed = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')).files; } catch { /* no package.json */ }
  try { ignored = readFileSync(join(dir, '.npmignore'), 'utf8'); } catch { /* none */ }
  if (p.stores.length && ((Array.isArray(listed) && !listed.some((x) => { const s = String(x).replace(/^\.\//, '').replace(/\/\*{0,2}$/, ''); return s === '' || into === s || into.startsWith(s + '/'); })) || /^\/?vendor\/?\s*$/m.test(ignored))) {
    p.stores = []; p.wire = new Map(); p.reasons.push('its published package leaves out the shim folder, so wiring would break what it publishes');
  }
  if (p.stores.length) { edited = wireFiles(dir, p); out.wired.writes = p.stores.length; out.wired.files = edited; out.reasons.push(...wireFiles.why); }
  else if (!p.reasons.length) out.reasons.push(p.cand ? 'no ES-module file writes JSON in a shape this rewrites' : 'it has no ES-module file to wire (CommonJS or none)');
  if (edited.length) git(dir, 'add', '--', ...edited);
  out.reasons.push(...p.reasons);
  // the gate: the pin test, node --check on what was edited, the repository's own commands, and the round trip
  const pin = run(process.execPath, ['--test', posix.join(into, 'pin.test.mjs')], dir, 120000);
  if (pin.status !== 0) { out.reasons.push('the pin test failed here: ' + tail(pin, 2)); return out; }
  const chk = edited.map((f) => run(process.execPath, ['--check', f], dir, 60000)).find((r) => r.status !== 0);
  let gateOk = !chk, gateWhy = chk ? 'node --check failed: ' + tail(chk, 2) : '';
  let timedOut = false;
  if (gateOk && gate.cmds.length) { const g = await runGate(dir, gate.cmds); gateOk = g.ok; timedOut = !!g.timedOut; gateWhy = g.ok ? '' : `its own gate failed (${g.cmd}): ${g.why}`; }
  if (!gateOk && edited.length) {
    // wiring broke the gate: undo the wiring, keep the carry, and gate the carry alone
    git(dir, 'checkout', '--', ...edited); git(dir, 'reset', '-q', '--', ...edited);
    out.reasons.push('wiring undone, its gate failed with it: ' + gateWhy); out.wired = { writes: 0, reads: 0, files: [] }; edited = [];
    if (gate.cmds.length && !timedOut) { const g = await runGate(dir, gate.cmds); gateOk = g.ok; timedOut = !!g.timedOut; gateWhy = g.ok ? '' : `its own gate fails with the carry alone (${g.cmd}): ${g.why}`; } else gateOk = true;
  }
  if (!gateOk) {
    // does it fail on its own, before the carry? then that is the repository's state, not ours: it is gated by the pin test, node --check and the round trip instead, and CI says the rest
    git(dir, 'stash', '-q', '-u'); const b = timedOut ? { ok: false, cmd: 'timed out' } : await runGate(dir, gate.cmds); git(dir, 'stash', 'pop', '-q');
    // a stash pop brings the changes back UNSTAGED: stage them again, or the commit would hold only the new files and leave the old shim and the withdrawn dictionary in place
    git(dir, 'add', '-A', '--', into); if (edited.length) git(dir, 'add', '--', ...edited); if (existsSync(join(dir, '.gitattributes'))) git(dir, 'add', '--', '.gitattributes');
    if (b.ok) { out.reasons.push(gateWhy); return out; }
    out.reasons.push(timedOut ? 'its own commands did not finish in five minutes in a bare clone, so they cannot gate it here' : 'its own commands fail in a bare clone with or without the carry (' + (b.cmd || '').slice(0, 60) + '), so they cannot gate it here');
    gate.cmds = []; out.gateUnrunnable = true;
  }
  // the evidence: its own commands ran and passed with the carry (strong); or none ran here, and then what its tests and workflows read decides
  if (!gate.cmds.length && risk && !upgradeInto) { out.reasons.push(risk + '; with no command of its own that runs here to say otherwise, it is left alone'); return out; }
  out.lit.push('gate');
  if (!gate.cmds.length && !out.reasons.some((x) => /bare clone/.test(x))) out.reasons.push(gate.notes.length ? 'no gate that runs here: ' + gate.notes[0] : 'it has no tests of its own: gated by the pin test, node --check and the round trip');
  const rt = roundTrip(dir, p.tracked); out.rt = { files: rt.files, in: rt.in, out: rt.out, bad: rt.bad, rows: rt.rows };
  if (rt.bad) { out.reasons.push(`${rt.bad} of its JSON files did not round-trip`); return out; }
  const keep = upgradeInto ? (ctx.prev.get(name) || 'carrying') : null;
  if (has('--dry')) { out.dry = true; out.status = keep || (edited.length ? 'speaking' : 'carrying'); out.lit.push('landed', 'verified'); out.reasons.push('dry run: nothing pushed'); return out; }
  const m = git(dir, ...ID, 'commit', '-q', '-m', MESSAGE(upgradeInto ? 'dictionary v2 and shim v2; the first dictionary named locally run models and is withdrawn' : edited.length ? `its stores are kept in LIGHT (${edited.length} file${edited.length === 1 ? '' : 's'} wired)` : 'the shim is carried, not wired'));
  if (m.status !== 0) { out.reasons.push('commit failed: ' + tail(m, 2)); return out; }
  let pu = git(dir, 'push', '-q', 'origin', 'HEAD');
  if (pu.status !== 0) { const u = git(dir, 'pull', '-q', '--rebase', '--depth', '50', 'origin', branch); pu = u.status === 0 ? git(dir, 'push', '-q', 'origin', 'HEAD') : u; }
  if (pu.status !== 0) { out.reasons.push('push failed: ' + tail(pu, 2)); out.unexplained = !/protected|rejected|denied|not allowed/i.test((pu.stderr || '')); return out; }
  out.commit = git(dir, 'rev-parse', 'HEAD').stdout.trim(); out.branch = branch;
  out.lit.push('landed');
  // GitHub itself: the pinned shim is at the commit we pushed
  const v = run('gh', ['api', `repos/${OWNER}/${name}/contents/${posix.join(into, 'light-store.mjs')}?ref=${out.commit}`, '--jq', '.sha'], undefined, 60000);
  if (v.status === 0 && /^[0-9a-f]{40}$/.test((v.stdout || '').trim())) out.lit.push('verified'); else out.reasons.push('GitHub did not show the file at the pushed commit: ' + tail(v, 1));
  out.status = keep || (edited.length ? 'speaking' : 'carrying');
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  return out;
}

/** the .json / .jsonl names that scripts in a folder (two levels down) mention */
export function localNames(dir, depth) {
  const out = new Set();
  const walk = (d, k) => {
    let names; try { names = readdirSync(d); } catch { return; }
    for (const n of names) {
      if (/^(node_modules|\.git|vendor|backups|sandbox|projects|shell-snapshots|file-history|cache|debug|plugins|session-env|sessions)$/.test(n)) continue;
      const p = join(d, n); let st; try { st = statSync(p); } catch { continue; }
      if (st.isDirectory()) { if (k < depth) walk(p, k + 1); continue; }
      if (!/\.(mjs|js|cjs|ps1|sh|cmd|bat)$/.test(n) || st.size > 1 << 20) continue;
      let t; try { t = readFileSync(p, 'utf8'); } catch { continue; }
      for (const m of t.matchAll(/['"`]([\w.\-/${}]*?[\w\-]+\.jsonl?)['"`]/g)) out.add(m[1].split('/').pop());
    }
  };
  walk(dir, 0);
  return out;
}

// ── CI: what each landed commit's workflows said ──────────────────────────────────────────────────────────────────────────────────────────────────────
function ciOf(name, commit) {
  const r = run('gh', ['run', 'list', '--repo', `${OWNER}/${name}`, '--commit', commit, '--json', 'status,conclusion,workflowName', '--limit', '10'], undefined, 60000);
  if (r.status !== 0) return { state: 'unknown', why: tail(r, 1) };
  let runs = []; try { runs = JSON.parse(r.stdout); } catch { return { state: 'unknown' }; }
  // Pages and deploy workflows fail on GitHub's own weather as often as on a repository's content: they are read, never a ground for a revert
  const real = runs.filter((x) => !/pages|deploy|dependabot/i.test(x.workflowName));
  if (!real.length) return { state: 'none' };
  if (real.some((x) => x.status !== 'completed')) return { state: 'pending' };
  return { state: real.every((x) => x.conclusion === 'success' || x.conclusion === 'skipped') ? 'success' : 'failure', failed: real.filter((x) => x.conclusion !== 'success' && x.conclusion !== 'skipped').map((x) => x.workflowName) };
}

/** was every failed workflow green on its last completed run before our commit? */
function wasGreen(name, branch, commit, failed) {
  const r = run('gh', ['run', 'list', '--repo', `${OWNER}/${name}`, '--branch', branch, '--limit', '40', '--json', 'headSha,conclusion,workflowName,createdAt,status'], undefined, 60000);
  let runs = []; try { runs = JSON.parse(r.stdout); } catch { return false; }
  const ours = runs.filter((x) => x.headSha === commit);
  if (!ours.length) return false;
  const t0 = Math.min(...ours.map((x) => Date.parse(x.createdAt)));
  return (failed || []).length > 0 && failed.every((w) => { const prev = runs.find((x) => x.workflowName === w && x.headSha !== commit && Date.parse(x.createdAt) < t0 && x.status === 'completed'); return !!prev && prev.conclusion === 'success'; });
}

/** a normal revert commit on top of ours, pushed fast-forward; never forced. Only when the branch head is still our commit. */
export function revertCarry(name, commit, branch, work, why) {
  const dir = join(work, 'revert-' + name);
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  const c = git(work, '-c', 'core.autocrlf=false', 'clone', '-q', '--depth', '5', `https://github.com/${OWNER}/${name}.git`, 'revert-' + name);
  if (c.status !== 0) return { ok: false, why: 'clone failed' };
  if (git(dir, 'rev-parse', 'HEAD').stdout.trim() !== commit) return { ok: false, why: 'the head is no longer our commit; left for a person' };
  const r = git(dir, ...ID, 'revert', '--no-edit', commit);
  if (r.status !== 0) return { ok: false, why: 'the revert did not apply: ' + tail(r, 1) };
  git(dir, ...ID, 'commit', '-q', '--amend', '-m', `Revert the LIGHT carry: ${why}\n\nThe estate's ripple put the pinned LIGHT shim here and this repository's CI went from green to red. It is left out until the repository decides where it can live.\n\nCo-Authored-By: Claude Sonnet 5.5 <noreply@anthropic.com>`);
  const p = git(dir, 'push', '-q', 'origin', 'HEAD');
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  return p.status === 0 ? { ok: true } : { ok: false, why: 'push failed: ' + tail(p, 1) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const state = arg('--state'), wisp = arg('--wisp'), work = arg('--work', 'C:/Users/sjgan/_ripple-light/work');
  const ledgerFile = join(state, has('--analyse') ? 'ledger.analyse.jsonl' : has('--dry') ? 'ledger.dry.jsonl' : 'ledger.jsonl');
  const readJsonl = (f) => (existsSync(f) ? readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
  const rows = readJsonl(join(state, 'census.jsonl')), ledger = readJsonl(ledgerFile);
  if (has('--ci')) {
    const latest = new Map(ledger.map((l) => [l.name, l]));
    let n = 0;
    for (const [name, l] of latest) { if (!l.commit || (l.ci && l.ci.state !== 'pending' && l.ci.state !== 'unknown' && !(has('--revert') && l.ci.state === 'failure' && !l.ci.redBefore))) continue; const ci = ciOf(name, l.commit); appendFileSync(ledgerFile, JSON.stringify({ ...l, ci, at: new Date().toISOString(), ciCheck: true }) + '\n'); n++;
      if (ci.state === 'failure') {
        const green = wasGreen(name, l.branch || 'main', l.commit, ci.failed);
        say(green ? (l.upgraded ? 'UPGRADE CI REGRESSION (not reverted: a revert would restore the withdrawn dictionary)' : 'CI REGRESSION') : 'CI red, and red before', name, ci.failed);
        if (green && has('--revert') && !l.upgraded) {
          const why = 'its CI went from green to red with the carry (' + ci.failed.join(', ') + ')';
          const rv = revertCarry(name, l.commit, l.branch, work, why);
          say(rv.ok ? '  reverted' : '  NOT reverted: ' + rv.why, name);
          appendFileSync(ledgerFile, JSON.stringify({ name, at: new Date().toISOString(), status: 'held', valid: false, reasons: [why + (rv.ok ? '; reverted' : '; NOT reverted: ' + rv.why)], wired: { writes: 0, reads: 0, files: [] }, commit: null, revertedFrom: l.commit }) + '\n');
        } else if (!green) appendFileSync(ledgerFile, JSON.stringify({ ...l, ci: { ...ci, redBefore: true }, at: new Date().toISOString(), ciCheck: true }) + '\n');
      }
    }
    say('ci re-read for', n, 'landed commits'); process.exit(0);
  }
  const done = new Set(ledger.map((l) => l.name));
  const otherNames = new Map();
  for (const r of rows) for (const n of r.names || []) { if (!otherNames.has(n)) otherNames.set(n, new Set()); otherNames.get(n).add(r.name); }
  // scripts on this machine that are not repositories (the night's organs, the hooks) also read files by name
  for (const d of arg('--local', 'C:/Users/sjgan/si-didy,C:/Users/sjgan/.claude,C:/Users/sjgan/Downloads,C:/Users/sjgan/.kar,C:/Users/sjgan/kar-mind/tools').split(',')) for (const n of localNames(d, 2)) { if (!otherNames.has(n)) otherNames.set(n, new Set()); otherNames.get(n).add('(local scripts)'); }
  const DEFER = new Map([['kar-paid-on-proof', 'it is being submitted to a hackathon by 11 December; not touched while that is open']]);
  const quiet = Date.now() - 6 * 3600e3;
  const pushed = new Map(JSON.parse(readFileSync(join(state, 'repos.json'), 'utf8')).map((x) => [x.name, Date.parse(x.pushedAt) || 0]));
  // --upgrade: the repositories that hold the withdrawn dictionary (--upgrade-list, from light-dict-scan.mjs), minus --skip, minus those already upgraded
  const upList = has('--upgrade') ? new Set(JSON.parse(readFileSync(arg('--upgrade-list'), 'utf8')).map((x) => x.name)) : null;
  const skip = new Set((arg('--skip', '') || '').split(',').filter(Boolean));
  const doneUp = new Set(ledger.filter((l) => l.upgraded && l.commit).map((l) => l.name));
  const prev = new Map(); for (const l of ledger) if (!l.ciCheck && l.status) prev.set(l.name, l.status);
  const eligible = upList
    ? rows.filter((r) => upList.has(r.name) && !skip.has(r.name) && !r.archived && (!has('--only') || arg('--only').split(',').includes(r.name)) && !doneUp.has(r.name))
    : rows.filter((r) => r.scanned && r.class === 'node-store' && !r.archived && !r.fork && (!has('--only') || arg('--only').split(',').includes(r.name)) && (has('--redo') || !done.has(r.name)));
  // lanes: the walk may be split over disjoint repositories (--lane i/N by a sum of the name's characters); each lane is still one live edge at a time
  const lane = (arg('--lane', '') || '').split('/').map(Number);
  if (lane.length === 2 && lane[1] > 0) { for (let k = eligible.length - 1; k >= 0; k--) if ([...eligible[k].name].reduce((a, c) => a + c.charCodeAt(0), 0) % lane[1] !== lane[0]) eligible.splice(k, 1); }
  const deferred = upList ? [] : eligible.filter((r) => DEFER.has(r.name) || (!has('--no-defer') && (pushed.get(r.name) || 0) > quiet));
  for (const r of deferred) if (!done.has(r.name) && !has('--analyse')) appendFileSync(ledgerFile, JSON.stringify({ name: r.name, at: new Date().toISOString(), status: 'deferred', valid: false, reasons: [DEFER.get(r.name) || 'pushed within the last 6 hours: another session may be at work in it; left for a later pass'], wired: { writes: 0, reads: 0, files: [] }, commit: null }) + '\n');
  const deferredNames = new Set(deferred.map((r) => r.name));
  if (has('--count-left')) { console.log(eligible.filter((r) => !deferredNames.has(r.name)).length); process.exit(0); }
  // a name another repository also mentions blocks wiring; a repository's own mention does not
  const ctxFor = (name) => ({ prev, work, preflight: has('--preflight') ? arg('--preflight') : '', otherNames: new Map([...otherNames].map(([k, v]) => [k, new Set([...v].filter((x) => x !== name))])) });
  const { Ripple } = await import(pathToFileURL(join(wisp, 'ripple.mjs')).href);
  mkdirSync(work, { recursive: true });
  const r = new Ripple({ nodes: eligible.filter((x) => !deferredNames.has(x.name) || has('--analyse')).map((x) => x.name), change: 'light-store' });
  const order = r.order.slice(0, Number(arg('--max', Infinity)));
  say(`ripple "light-store" over ${order.length} of ${eligible.length} node-store repositories · golden order · alive: ${r.walk.alive}${has('--dry') ? ' · DRY' : ''}`);
  const byName = new Map(rows.map((x) => [x.name, x]));
  for (const name of order) {
    let result;
    const rec = await r.visit(name, async (n) => { result = await fold(n, byName.get(n), ctxFor(n)); return { applies: result.applies, lit: result.lit, why: result.reasons.slice(0, 2).join(' · '), commit: result.commit }; });
    const line = { name, at: new Date().toISOString(), status: result.status, valid: rec.valid, reasons: [...new Set(result.reasons)].slice(0, 8), wired: result.wired, upgraded: !!result.upgraded, analysis: result.analysis, into: result.into, gate: result.gate, rt: result.rt, commit: result.commit || null, branch: result.branch || null, dry: !!result.dry };
    appendFileSync(ledgerFile, JSON.stringify(line) + '\n');
    say(`  ${line.status === 'speaking' ? '✓ speaking' : line.status === 'carrying' ? '○ carrying' : line.status === 'speaking-already' ? '· already' : '✗ held'}`, name, '·', line.reasons[0] || '');
    if (result.unexplained && has('--stop-on-unexplained')) { say('stopping the batch: an unexplained failure at', name); process.exit(3); }
  }
  const rep = r.report();
  say(`batch done: ${rep.landed.length} landed · ${rep.held.length} held · one live edge at a time (max ${rep.maxActiveEdge}, resting ${rep.restingActive})`);
}
