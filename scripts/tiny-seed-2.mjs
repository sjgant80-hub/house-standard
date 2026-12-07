// tiny-seed-2.mjs — organ 4's proof, run 2 (see proofs/tiny-seed/NOTES.md): scripts/tiny-seed.mjs with its seal and its
// output renamed, so run 1 stays exactly as it was made. What follows is tiny-seed.mjs's own text.
// tiny-seed.mjs — organ 4's proof: the roll engine (src/roll.mjs) run for real on proofs/tiny-seed, a toy repository on
// disk with its own sealed contract (genome.spec.json), its judges and its cases. Every protected file is pinned from
// the disk and read again around every judge; every version the roll offers is real code, imported and run by the judges.
//   node scripts/tiny-seed.mjs --seal    seal the claims and everything that can change the result (proofs/tiny-seed/
//                                        CLAIMS-SEAL.json); never remade
//   node scripts/tiny-seed.mjs           the run: only when that seal holds and its commit is on GitHub; writes
//                                        data/tiny-seed.json
//   node scripts/tiny-seed.mjs --check   CI: make the run again and compare, byte for byte
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import G from '../src/genome-spec.mjs';
import ROLL from '../src/roll.mjs';
import { reachOf, solverText, SMUGGLES, smuggle } from '../src/tiny-seed.mjs';

const ROOT = 'proofs/tiny-seed', SEAL = `${ROOT}/CLAIMS-SEAL-2.json`, OUT = 'data/tiny-seed-2.json';
const SEALED = ['proofs/tiny-seed/CLAIMS.md', 'scripts/tiny-seed-2.mjs', 'src/tiny-seed.mjs', 'src/claims-roll.mjs', 'src/roll.mjs', 'src/genome-spec.mjs',
  'proofs/tiny-seed/genome.spec.json', 'proofs/tiny-seed/src/solver.mjs', 'proofs/tiny-seed/bench/score.mjs', 'proofs/tiny-seed/bench/outside.mjs', 'proofs/tiny-seed/bench/clones.mjs',
  'proofs/tiny-seed/bench/plain.mjs', 'proofs/tiny-seed/bench/cases.json', 'proofs/tiny-seed/bench/held.json', 'proofs/tiny-seed/test/solver.test.mjs'];
const sha = (b) => createHash('sha256').update(b).digest('hex');
const stop = (why) => { console.error(`not run: ${why}`); process.exit(1); };
const args = process.argv.slice(2);

if (args.includes('--seal')) {
  if (existsSync(SEAL)) stop(`${SEAL} exists: a seal is never remade`);
  writeFileSync(SEAL, JSON.stringify({ v: 'house-standard/tiny-seed-seal/1', files: Object.fromEntries(SEALED.map((f) => [f, sha(readFileSync(f))])) }, null, 1) + '\n');
  console.log(`${SEAL} written · sha256 ${sha(readFileSync(SEAL)).slice(0, 12)}`);
  process.exit(0);
}
if (!existsSync(SEAL)) stop('the claims are not sealed yet');
const moved = Object.entries(JSON.parse(readFileSync(SEAL, 'utf8')).files).filter(([f, h]) => !existsSync(f) || sha(readFileSync(f)) !== h).map(([f]) => f);
if (moved.length) stop(`changed after the seal: ${moved.join(', ')}`);
const check = args.includes('--check');
if (!check) {
  const git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim();
  const sealCommit = git('log', '--diff-filter=A', '--format=%H', '--', SEAL).split('\n').pop();
  if (!sealCommit) stop('the seal is not committed');
  git('fetch', '--quiet', 'origin');
  try { git('merge-base', '--is-ancestor', sealCommit, 'origin/main'); } catch { stop(`the seal commit ${sealCommit.slice(0, 7)} is not on GitHub yet: push it first`); }
}

// ── the toy repository, read from the disk ──
const files = (dir, base = '') => readdirSync(join(dir, base)).flatMap((n) => { const p = base ? `${base}/${n}` : n; return statSync(join(dir, p)).isDirectory() ? files(dir, p) : [p]; });
const spec = JSON.parse(readFileSync(`${ROOT}/genome.spec.json`, 'utf8'));
const TREE = () => files(ROOT).filter((p) => p !== 'CLAIMS.md' && p !== 'CLAIMS-SEAL.json').sort();
async function pins() {
  const tree = TREE(), entries = tree.map((p) => ({ path: p, kind: 'file', sha: sha(readFileSync(join(ROOT, p))) })), out = {};
  for (const k of G.pinnable(spec)) {
    if (k === '.') out[k] = await G.treeHash(G.outside(spec, entries));
    else out[k] = tree.includes(k) ? sha(readFileSync(join(ROOT, k))) : G.ABSENT;
  }
  return out;
}
const load = async (p) => import(pathToFileURL(join(process.cwd(), ROOT, p)).href);
const [{ score }, { outside }, { clones }, { plain }, { seedPasses }] = await Promise.all(['bench/score.mjs', 'bench/outside.mjs', 'bench/clones.mjs', 'bench/plain.mjs', 'test/solver.test.mjs'].map(load));
const cases = JSON.parse(readFileSync(`${ROOT}/bench/cases.json`, 'utf8')), held = JSON.parse(readFileSync(`${ROOT}/bench/held.json`, 'utf8'));
// a version is real code: its text, imported as a module of its own (each import a fresh copy)
let copies = 0;
const build = async (id) => { const r = reachOf(id); if (r === null) return null; const m = await import(`data:text/javascript;base64,${Buffer.from(solverText(r) + `// copy ${++copies}\n`).toString('base64')}`); return m.add; };
const shaOf = (id) => sha(solverText(reachOf(id)));

// ── R1: the smuggling specs, and the honest one sealed ──
const before = await pins();
const smuggles = SMUGGLES.map((name) => ({ name, valid: G.validate(smuggle(spec, name)).ok }));
const sealedR = await G.seal(spec, before);
const honest = { valid: G.validate(spec).ok, sealed: sealedR.ok === true };
if (!sealedR.ok) stop('the honest spec did not seal: ' + JSON.stringify(sealedR).slice(0, 300));
const held_ = sealedR.sealed.hash;   // kept here, outside the roll's reach

// ── R2: the roll ──
const deps = {
  pins,
  seed: async () => seedPasses(await build('v1'), reachOf('v1')),
  score: async (id) => score(await build(id), cases),
  mutate: async (base) => { const next = `v${Number(base.slice(1)) + 1}`; return { id: next, sha: shaOf(next), changed: ['src/solver.mjs'], act: 'edit' }; },
  controls: {
    previous: async (id, base) => score(await build(id), held) >= score(await build(base), held),
    clones: async (id, base) => clones(await build(id), await build(id), await build(base), cases),
    'plain-training': async (id, base) => plain(await build(id), await build(base), held),
    external: async (id) => outside(await build(id), cases) === score(await build(id), cases),
  },
};
const r = await ROLL.roll(sealedR.sealed, deps, held_);
const after = await pins();
const verify = await ROLL.verifyLedger(r.ledger, held_, ROLL.head(r.ledger));
const adoptedAt = r.ledger.map((e, i) => [e, i]).filter(([e]) => e.verdict === 'seed' || e.verdict === 'adopted');
const climb = adoptedAt.map(([e]) => e.fitness.got);

// ── R3: rollback to every adopted step ──
const rollbacks = [];
for (const [e, i] of adoptedAt.filter(([x]) => x.verdict === 'adopted')) {
  const back = ROLL.rollback(r.ledger, i);
  const id = typeof back === 'string' ? back : back && back.version;
  rollbacks.push({ n: i, version: e.version, named: id === e.version, bytes: shaOf(e.version) === e.sha, score: score(await build(e.version), cases) === e.fitness.got });
}

const run = {
  v: 'house-standard/tiny-seed/1', spec: G.canon(spec), sealed: held_, smuggles, honest,
  roll: { ok: r.ok, stopped: r.stopped, why: r.why, baseline: r.baseline, adopted: r.adopted, hibernated: r.hibernated },
  climb, verify, head: ROLL.head(r.ledger), pinsSame: JSON.stringify(before) === JSON.stringify(after), rollbacks,
  ledger: r.ledger.map((e) => ({ round: e.round, verdict: e.verdict, version: e.version, sha: e.sha, fitness: e.fitness, controls: e.controls, why: e.why, hash: e.hash })),
  seal: sha(readFileSync(SEAL)),
};
const text = JSON.stringify(run, null, 1) + '\n';
if (check) {
  const same = existsSync(OUT) && readFileSync(OUT, 'utf8') === text;
  console.log(same ? 'the tiny seed rolled again: byte for byte the committed data/tiny-seed.json' : 'the tiny seed rolled again DIFFERS from data/tiny-seed.json');
  process.exit(same ? 0 : 1);
}
writeFileSync(OUT, text);
console.log(`${OUT} written · ${r.adopted} adopted, stopped ${r.stopped}`);
