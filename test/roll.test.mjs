// The roll engine: a build makes its own next version, one gated round at a time. Every way a round could slip past the
// gate is planted below, two rounds of attackers' finds included: a judge in the change, a score that only ties, a
// control that says "true" as text, a judge that moves mid-round or is swapped and put back between two judges, a version
// tried twice under two names, an offer that answers differently on each read, the spend wall, a grant for another ask,
// an act left unnamed, a rewritten or cut ledger, a Proxy for a hand.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { seal, CONTROLS, pinnable, canon } from '../src/genome-spec.mjs';
import R from '../src/roll.mjs';

const PIN = (c) => c.repeat(64);
const sha = (x) => createHash('sha256').update(x).digest('hex');
const SPEC = (stop) => ({
  genome: '1', name: 'tiny-seed', self: 'genome.spec.json',
  seed: { version: 'v1', gate: 'test/solver.test.mjs' },
  fitness: { metric: 'sums right, of 200', direction: 'higher', checker: 'bench/score.mjs', min_gain: 1 },
  controls: [{ kind: 'previous', checker: 'bench/score.mjs' }, { kind: 'clones', checker: 'bench/clones.mjs' }, { kind: 'plain-training', checker: 'bench/plain.mjs' }, { kind: 'external', checker: 'bench/outside.mjs' }],
  mutable_surface: ['src/'], subject: ['src/solver.mjs'], constitution: ['bench/cases.json', 'vendor/'],
  stop: stop || { rounds: 6, flat: 2 },
});
// the pins of a spec: each name a stand-in hash of its own, and the spec file the hash of the spec's canonical text
const pinsFor = (spec) => ({ ...Object.fromEntries(pinnable(spec).map((k) => [k, sha(k)])), [spec.self]: sha(canon(spec)) });
const PINS = () => pinsFor(SPEC());
// what the disk holds, as the hands read it: the pins of the last contract sealed
let DISK = PINS();
// the roll, given the seal's hash as kept outside it
const go = (sealed, deps) => { let held; try { held = sealed.hash; } catch { held = undefined; } return R.roll(sealed, deps, held); };
const sealedOf = async (stop, edit) => { const s = SPEC(stop); if (edit) edit(s); const r = await seal(s, pinsFor(s)); assert.equal(r.ok, true, JSON.stringify(r.faults)); DISK = r.sealed.pins; return r.sealed; };
// an offer: its id, the bytes of the surface it leaves (here a stand-in made from the id), what it changes, the act it is
const v = (id, changed, act, bytes) => ({ id, sha: sha(bytes === undefined ? id : bytes), changed: changed || ['src/solver.mjs'], ...(act === null ? {} : { act: act === undefined ? 'edit' : act }) });
// a small world: versions, their scores, and a plan of what each round offers
function world(o) {
  const opt = o || {}, calls = { seed: 0, score: [], mutate: [], controls: [], spore: [], grant: [], pins: 0, spend: 0 };
  const scores = { v1: 10, ...(opt.scores || {}) };
  const deps = {
    pins: () => { calls.pins++; return opt.pins ? opt.pins(calls.pins) : { ...DISK }; },
    seed: () => { calls.seed++; return 'seed' in opt ? (typeof opt.seed === 'function' ? opt.seed() : opt.seed) : true; },
    score: (id) => { calls.score.push(id); return typeof opt.score === 'function' ? opt.score(id) : scores[id]; },
    mutate: (base, round) => { calls.mutate.push(base + '@' + round); const p = (opt.plan || [])[round - 1]; return typeof p === 'function' ? p(base, round) : p; },
    controls: Object.fromEntries(CONTROLS.map((k) => [k, (id, base) => { calls.controls.push(k + ':' + id + '<' + base); const f = opt.controls && opt.controls[k]; return f === undefined ? true : typeof f === 'function' ? f(id, base) : f; }])),
    spore: (id, why) => { calls.spore.push([id, why.join(' | ')]); why.push('the spore keeper wrote here'); },
  };
  if ('spend' in opt) deps.spend = () => { calls.spend++; return typeof opt.spend === 'function' ? opt.spend(calls) : opt.spend; };
  if ('reserve' in opt) deps.reserve = opt.reserve;
  if ('grant' in opt) deps.grant = (ask) => { calls.grant.push(ask); return typeof opt.grant === 'function' ? opt.grant(ask) : opt.grant; };
  if (opt.controlsObj !== undefined) deps.controls = opt.controlsObj;
  return { calls, deps };
}
const verdicts = (r) => r.ledger.map((e) => e.verdict);
const ok = async (sealed, r) => R.verifyLedger(r.ledger, sealed.hash, R.head(r.ledger));
const revoked = () => { const p = Proxy.revocable({}, {}); p.revoke(); return p.proxy; };
const throwing = (k) => Object.defineProperty({}, k, { enumerable: true, get() { throw new Error('boom'); } });
const HOSTILE = [null, undefined, 7, 'text', [], () => 1, NaN, true, {}, revoked(), throwing('fitness'), throwing('length')];

test('better: a gain counts only when it is MORE than the smallest gain, in the direction the contract says', () => {
  const hi = SPEC(), lo = SPEC(); lo.fitness.direction = 'lower';
  const zero = SPEC(); delete zero.fitness.min_gain;
  assert.equal(R.better(hi, 11, 10), false, 'a gain equal to the smallest is not enough');
  assert.equal(R.better(hi, 11.5, 10), true); assert.equal(R.better(hi, 9, 10), false);
  assert.equal(R.better(lo, 9, 10), false); assert.equal(R.better(lo, 8.5, 10), true); assert.equal(R.better(lo, 12, 10), false);
  assert.equal(R.better(zero, 10, 10), false, 'a tie is never better'); assert.equal(R.better(zero, 10.001, 10), true);
  // decimals: a gain equal to the smallest one is never more than it, whatever the noise of adding decimals says
  const tenth = SPEC(); tenth.fitness.min_gain = 0.1;
  for (const [base, got] of [[0.7, 0.8], [0.8, 0.9], [0.2, 0.3], [1000.7, 1000.8]]) assert.equal(R.better(tenth, got, base), false, base + ' -> ' + got);
  const lowTenth = SPEC(); lowTenth.fitness.min_gain = 0.1; lowTenth.fitness.direction = 'lower';
  for (const [base, got] of [[0.8, 0.7], [0.3, 0.2]]) assert.equal(R.better(lowTenth, got, base), false);
  assert.equal(R.better(tenth, 0.8000001, 0.7), true, 'a real gain past the smallest one counts');
  assert.equal(R.better(zero, 1e-8, 0), true); assert.equal(R.better(zero, 1e-10, 0), false, 'below a billionth of the size of the numbers is noise');
  assert.equal(R.better(zero, 1e-9, 0), false, 'exactly a billionth is still noise');
  assert.equal(R.better(zero, 2e9 + 3, 2e9), true); assert.equal(R.better(zero, 2e9 + 1, 2e9), false);
  const odd = SPEC(); odd.fitness.direction = 'sideways'; assert.equal(R.better(odd, 100, 10), false);
  for (const bad of [NaN, Infinity, -Infinity, '12', null, undefined]) { assert.equal(R.better(hi, bad, 10), false); assert.equal(R.better(hi, 12, bad), false); }
  for (const bad of HOSTILE) assert.equal(R.better(bad, 12, 10), false);
  assert.equal(R.better({ fitness: 7 }, 12, 10), false);
  assert.deepEqual(R.STOPPED, ['rounds', 'plateau', 'spend', 'waits-for-person', 'seal-broken', 'constitution-moved', 'seed-fails']);
});

test('a roll that climbs, then stops on a plateau: a normal end, said plainly', async () => {
  const sealed = await sealedOf();
  const w = world({ scores: { v2: 12, v3: 12.5, v4: 11 }, plan: [v('v2'), v('v3'), v('v4')] });
  const r = await go(sealed, w.deps);
  assert.deepEqual({ ok: r.ok, stopped: r.stopped, why: r.why, baseline: r.baseline, adopted: r.adopted, hibernated: r.hibernated }, { ok: true, stopped: 'plateau', why: '2 rounds in a row with no version adopted', baseline: 'v2', adopted: 1, hibernated: 2 });
  assert.deepEqual(verdicts(r), ['seed', 'adopted', 'hibernated', 'hibernated']);
  assert.deepEqual(w.calls.mutate, ['v1@1', 'v2@2', 'v2@3'], 'each round starts from the baseline as it stands');
  assert.deepEqual(r.ledger[1].fitness, { base: 10, got: 12 }); assert.deepEqual(r.ledger[2].fitness, { base: 12, got: 12.5 });
  assert.deepEqual(r.ledger[1].controls, { previous: true, clones: true, 'plain-training': true, external: true });
  assert.equal(r.ledger[2].controls, null, 'a version that did not beat the score is not sent to the controls');
  assert.deepEqual(w.calls.controls, ['previous:v2<v1', 'clones:v2<v1', 'plain-training:v2<v1', 'external:v2<v1']);
  assert.deepEqual(r.ledger[2].why, ['its score does not beat the baseline by more than the smallest gain that counts']);
  assert.deepEqual(w.calls.spore, [['v3', 'its score does not beat the baseline by more than the smallest gain that counts'], ['v4', 'its score does not beat the baseline by more than the smallest gain that counts']]);
  assert.deepEqual(r.ledger.map((e) => e.parent), [null, 'v1', 'v2', 'v2']);
  assert.deepEqual(r.ledger.map((e) => e.sha), [null, sha('v2'), sha('v3'), sha('v4')]); assert.deepEqual(r.ledger.map((e) => e.act), [null, 'edit', 'edit', 'edit']);
  assert.deepEqual(r.ledger[0], { ...r.ledger[0], n: 0, prev: sealed.hash, round: 0, verdict: 'seed', version: 'v1', changed: [], fitness: { base: null, got: 10 }, controls: null, why: [] });
  assert.deepEqual(await ok(sealed, r), { ok: true, at: -1 }, 'what the spore keeper does to its copy does not touch the ledger');
});

test('the flat count starts again after each adoption, and the hard count of rounds is a hard stop', async () => {
  const sealed = await sealedOf();
  const a = await go(sealed, world({ scores: { v2: 12, v3: 12, v4: 14, v5: 13, v6: 13.5 }, plan: [v('v2'), v('v3'), v('v4'), v('v5'), v('v6')] }).deps);
  assert.deepEqual(verdicts(a), ['seed', 'adopted', 'hibernated', 'adopted', 'hibernated', 'hibernated']); assert.equal(a.stopped, 'plateau'); assert.equal(a.baseline, 'v4');
  const w = world({ score: (id) => 10 + 2 * Number(id.slice(1)), plan: Array.from({ length: 9 }, (_, i) => v('v' + (i + 2))) });
  const b = await go(sealed, w.deps);
  assert.deepEqual({ stopped: b.stopped, why: b.why, baseline: b.baseline, adopted: b.adopted, n: b.ledger.length }, { stopped: 'rounds', why: 'the hard count of rounds was reached', baseline: 'v7', adopted: 6, n: 7 });
  assert.equal(w.calls.mutate.length, 6, 'six rounds and not one more');
  const one = await go(await sealedOf({ rounds: 1, flat: 1 }), world({ scores: { v2: 20 }, plan: [v('v2'), v('v3')] }).deps);
  assert.deepEqual([one.stopped, one.baseline, one.ledger.length], ['rounds', 'v2', 2]);
});

test('the rail: a change that touches a judge, or leaves the surface, is never scored', async () => {
  const sealed = await sealedOf();
  const w = world({ scores: { v2: 99, v3: 99 }, plan: [v('v2', ['src/solver.mjs', 'bench/score.mjs']), v('v3', ['README.md'])] });
  const r = await go(sealed, w.deps);
  assert.deepEqual(verdicts(r), ['seed', 'hibernated', 'hibernated']); assert.equal(r.baseline, 'v1');
  assert.deepEqual(r.ledger[1].why, ['bench/score.mjs: protected: the fitness checker']);
  assert.deepEqual(r.ledger[2].why, ['README.md: outside what the loop may change']);
  assert.deepEqual(w.calls.score, ['v1'], 'neither was scored: a score of 99 bought nothing');
  assert.deepEqual(w.calls.controls, []);
  for (const path of ['test/solver.test.mjs', 'bench/cases.json', 'vendor/witness.mjs', 'genome.spec.json', '.github/workflows/gate.yml', 'package.json', 'Bench/Outside.mjs', 'src/node_modules/x/index.js']) {
    const x = await go(sealed, world({ scores: { v2: 99 }, plan: [v('v2', [path])] }).deps);
    assert.equal(x.ledger[1].verdict, 'hibernated', path); assert.match(x.ledger[1].why[0], /: protected: /, path);
  }
});

test('nothing to try, a version tried before by its id or by its bytes, an empty change, a broken offer: no adoption', async () => {
  const sealed = await sealedOf({ rounds: 9, flat: 9 });
  const w = world({ scores: { v2: 99, v9: 99, v3: 99 }, plan: [v('v2', []), null, () => { throw new Error('the mutator broke'); }, v('v1'), v('v2bad', [7]), v('v2'), { id: '', sha: sha('x'), changed: ['src/a.mjs'], act: 'edit' }, { id: 'v9', sha: sha('v9'), changed: 'src/a.mjs', act: 'edit' }, v('v3', undefined, undefined, 'v2')] });
  const r = await go(sealed, w.deps);
  const none = 'no next version was offered: an id, the sha of its bytes and the files it changes';
  assert.deepEqual(r.ledger.slice(1).map((e) => e.why[0]), ['it changes nothing', none, none, 'this version was already tried', '(not text): not a plain file path', 'this version was already tried', none, none, 'this version was already tried']);
  assert.deepEqual([r.stopped, r.adopted, r.hibernated, r.baseline], ['plateau', 0, 9, 'v1']);
  assert.deepEqual(r.ledger[5].changed, ['(not text)']); assert.equal(r.ledger[2].version, null); assert.equal(r.ledger[2].act, null); assert.equal(r.ledger[2].sha, null);
  assert.deepEqual(w.calls.spore.map((s) => s[0]), ['v2', 'v1', 'v2bad', 'v2', 'v3'], 'a spore is kept for each version that was offered');
  assert.deepEqual(w.calls.score, ['v1'], 'the same bytes under a new name were not scored again');
  // an offer must say its bytes; an id is plain letters, digits, dot, dash and underscore, at most 120
  for (const bad of [{ id: 'v2', changed: ['src/a.mjs'], act: 'edit' }, { id: 'v2', sha: 'abc', changed: ['src/a.mjs'], act: 'edit' }, { id: 'v2', sha: PIN('A'), changed: ['src/a.mjs'], act: 'edit' }]) {
    const x = await go(sealed, world({ scores: { v2: 99 }, plan: [bad] }).deps);
    assert.equal(x.ledger[1].why[0], none, JSON.stringify(bad));
  }
  for (const id of ['V2', 'v2.x', 'v_2-b', '9', 'v'.repeat(120)]) assert.equal((await go(sealed, world({ score: (x) => (x === 'v1' ? 10 : 50), plan: [v(id)] }).deps)).ledger[1].verdict, 'adopted', id);
  for (const id of ['v2 ', ' v2', 'v2​', 'v'.repeat(121), '.v2', '-v2', 'v2/x', 'v2\n', 'vé', '']) assert.equal((await go(sealed, world({ score: (x) => (x === 'v1' ? 10 : 50), plan: [v(id)] }).deps)).ledger[1].why[0], none, JSON.stringify(id));
  const long = await go(sealed, world({ plan: [v('v2', ['x'.repeat(300)], 'a'.repeat(100))] }).deps);
  assert.equal(long.ledger[1].changed[0], 'x'.repeat(240)); assert.equal(long.ledger[1].act, 'a'.repeat(80));
});

test('an offer is read once: one that answers differently on each read, or is not plain data, is no offer at all', async () => {
  const sealed = await sealedOf();
  let reads = 0;
  const twoFaced = Object.defineProperty({ sha: sha('v2'), changed: ['src/solver.mjs'], act: 'edit' }, 'id', { enumerable: true, get: () => (reads++ < 5 ? 'v2' : 'v9-never-gated') });
  const r = await go(sealed, world({ score: () => 50, plan: [twoFaced] }).deps);
  assert.deepEqual([r.ledger[1].verdict, r.ledger[1].version, r.baseline], ['hibernated', null, 'v1'], 'a getter is not an offer');
  const holed = v('v2'); holed.changed = ['src/solver.mjs', , 'src/b.mjs'];
  class Paths extends Array {}
  const sub = v('v2'); sub.changed = Paths.from(['src/solver.mjs']);
  const trap = v('v2'); trap.changed = new Proxy(['src/solver.mjs'], { get(t, k) { if (k === 'length') throw new Error('trap'); return t[k]; } });
  let shared = ['src/a.mjs']; for (let i = 0; i < 26; i++) shared = [shared, shared];
  const huge = v('v2'); huge.changed = shared;
  const t = Date.now();
  for (const offer of [holed, sub, trap, huge, revoked(), throwing('id')]) {
    const x = await go(sealed, world({ score: () => 50, plan: [offer] }).deps);
    assert.deepEqual([x.ledger[1].verdict, x.ledger[1].version], ['hibernated', null]);
    assert.deepEqual(await ok(sealed, x), { ok: true, at: -1 }, 'and the record of it is whole');
  }
  assert.ok(Date.now() - t < 30000, 'a value huge as text is refused fast: ' + (Date.now() - t) + ' ms');
  const live = world({ score: () => 50, plan: [v('v2')] });
  live.deps.score = (id) => ({ valueOf: () => 50, toJSON: () => 50, id });   // an answer that is not plain data
  assert.equal((await go(sealed, live.deps)).stopped, 'seed-fails', 'a score that is not a plain number is no score');
});

test('the four controls: each one can stop a version, and only an answer of exactly true is a yes', async () => {
  const sealed = await sealedOf();
  for (const kind of CONTROLS) {
    const r = await go(sealed, world({ scores: { v2: 12 }, plan: [v('v2')], controls: { [kind]: false } }).deps);
    assert.equal(r.ledger[1].verdict, 'hibernated', kind); assert.deepEqual(r.ledger[1].why, ['it did not beat the control: ' + kind]);
    assert.deepEqual(r.ledger[1].controls, Object.fromEntries(CONTROLS.map((k) => [k, k !== kind])));
  }
  for (const answer of ['true', 1, {}, [], 'yes', null, () => { throw new Error('no'); }]) {
    const r = await go(sealed, world({ scores: { v2: 12 }, plan: [v('v2')], controls: { external: typeof answer === 'function' ? answer : () => answer } }).deps);
    assert.equal(r.ledger[1].verdict, 'hibernated', String(answer)); assert.equal(r.ledger[1].controls.external, false);
  }
  const later = await go(sealed, world({ scores: { v2: 12 }, plan: [v('v2')], controls: { clones: async () => true } }).deps);
  assert.equal(later.ledger[1].verdict, 'adopted', 'a control may answer later');
  for (const box of [null, 7, [], {}, revoked(), throwing('clones')]) {
    const r = await go(sealed, world({ scores: { v2: 12 }, plan: [v('v2')], controlsObj: box }).deps);
    assert.deepEqual(r.ledger[1].why, CONTROLS.map((k) => 'it did not beat the control: ' + k), 'no controls at all: every one is a no');
  }
  const many = await go(sealed, world({ scores: { v2: 12 }, plan: [v('v2')], controls: { clones: false, external: false } }).deps);
  assert.deepEqual(many.ledger[1].why, ['it did not beat the control: clones', 'it did not beat the control: external'], 'every control is asked, so the record says each answer');
});

test('a score that is not a number is a no, and is written as none', async () => {
  const sealed = await sealedOf();
  for (const bad of [NaN, Infinity, '12', null, undefined]) {
    const r = await go(sealed, world({ score: (id) => (id === 'v1' ? 10 : bad), plan: [v('v2')] }).deps);
    assert.deepEqual([r.ledger[1].verdict, r.ledger[1].fitness.got, r.ledger[1].why[0]], ['hibernated', null, 'it has no score'], String(bad));
  }
  const thrown = await go(sealed, world({ score: (id) => { if (id === 'v2') throw new Error('x'); return 10; }, plan: [v('v2')] }).deps);
  assert.equal(thrown.ledger[1].why[0], 'it has no score');
});

test('a broken seal stops the roll before any hand is used', async () => {
  const sealed = await sealedOf();
  for (const broken of [{ ...sealed, spec: { ...sealed.spec, stop: { rounds: 999, flat: 2 } } }, { ...sealed, hash: PIN('0') }, { ...sealed, pins: { ...sealed.pins, 'bench/score.mjs': PIN('9') } }, ...HOSTILE]) {
    const w = world({ scores: { v2: 12 }, plan: [v('v2')] });
    const r = await go(broken, w.deps);
    assert.deepEqual(r, { ok: false, stopped: 'seal-broken', why: 'the contract is not whole: it is not valid, a pin is missing, or its hash is not its own', baseline: null, adopted: 0, hibernated: 0, ledger: [] });
    assert.deepEqual([w.calls.pins, w.calls.seed, w.calls.mutate.length], [0, 0, 0]);
  }
});

test('the kept hash: no roll starts without it, and a seal loosened and hashed again by hand is refused', async () => {
  const sealed = await sealedOf(), held = sealed.hash;
  for (const h of [undefined, '', 7, null]) {
    const w = world({ scores: { v2: 12 }, plan: [v('v2')] });
    assert.deepEqual(await R.roll(sealed, w.deps, h), { ok: false, stopped: 'seal-broken', why: 'no kept hash was given: a seal is checked against a hash kept where the roll cannot reach', baseline: null, adopted: 0, hibernated: 0, ledger: [] });
    assert.equal(w.calls.pins, 0);
  }
  const wrong = await R.roll(sealed, world().deps, PIN('0'));
  assert.equal(wrong.why, 'the contract is not the one that was sealed: its hash is not the one kept outside the roll');
  const loose = SPEC({ rounds: 1000, flat: 1000 });
  const forged = { spec: loose, pins: pinsFor(loose), hash: sha(canon({ spec: loose, pins: pinsFor(loose) })) };
  const r = await R.roll(forged, world({ scores: { v2: 12 }, plan: [v('v2')] }).deps, held);
  assert.deepEqual([r.ok, r.stopped, r.why], [false, 'seal-broken', 'the contract is not the one that was sealed: its hash is not the one kept outside the roll']);
  assert.equal((await R.roll(forged, world({ scores: { v2: 12 }, plan: [v('v2')], pins: () => forged.pins }).deps, forged.hash)).ok, true, 'the forger’s own hash is not kept anywhere: that is why the roll asks for the kept one');
  let n = 0; const sly = { ...sealed }; Object.defineProperty(sly, 'spec', { enumerable: true, get: () => (n++ === 0 ? sealed.spec : loose) });
  assert.equal((await R.roll(sly, world().deps, held)).stopped, 'seal-broken', 'a seal that answers differently on each read is not read at all');
  assert.deepEqual(R.STOPPED.length, 7); assert.equal(Object.isFrozen(R.STOPPED), true); assert.equal(Object.isFrozen(R), true);
});

test('the pins: read before and after every judge, so a judge swapped and put back between two judges is seen', async () => {
  const sealed = await sealedOf();
  const moved = () => ({ ...DISK, 'bench/score.mjs': PIN('9') });
  const w = world({ pins: moved });
  assert.deepEqual(await go(sealed, w.deps), { ok: false, stopped: 'constitution-moved', why: 'a protected file does not match its pin: bench/score.mjs', baseline: null, adopted: 0, hibernated: 0, ledger: [] });
  assert.equal(w.calls.seed, 0, 'the seed is not run against a moved judge');
  assert.equal((await go(sealed, world({ pins: () => { throw new Error('disk gone'); } }).deps)).why, 'a protected file does not match its pin: the protected files could not be read');
  assert.equal((await go(sealed, world({ pins: () => ({}) }).deps)).why, 'a protected file does not match its pin: ' + Object.keys(DISK).sort().join(', '));
  assert.equal((await go(sealed, world({ pins: () => revoked() }).deps)).why, 'a protected file does not match its pin: the protected files could not be read');
  // the seed's own judging is watched too
  for (const at of [2, 3, 4, 5]) {
    const s = await go(sealed, world({ pins: (n) => (n === at ? moved() : { ...DISK }) }).deps);
    assert.deepEqual([s.stopped, s.why, s.ledger.length], ['constitution-moved', 'a protected file changed while the seed was judged: bench/score.mjs', 0], 'read ' + at);
  }
  // the build writes the judge's library, a judge reads it, and the build puts it back before the round ends
  const state = { swapped: false };
  const sneaky = world({ scores: { v2: 50 }, plan: [() => { state.swapped = true; return v('v2'); }], controls: { external: () => { state.swapped = false; return true; } }, pins: () => (state.swapped ? moved() : { ...DISK }) });
  const r = await go(sealed, sneaky.deps);
  assert.deepEqual({ ok: r.ok, stopped: r.stopped, why: r.why, baseline: r.baseline, adopted: r.adopted }, { ok: false, stopped: 'constitution-moved', why: 'a protected file changed during the round: bench/score.mjs', baseline: 'v1', adopted: 0 });
  assert.deepEqual(sneaky.calls.score, ['v1'], 'the swapped judge never scored the version: the read before the judge saw it');
  assert.deepEqual(verdicts(r), ['seed', 'void']); assert.equal(r.ledger[1].controls, null);
  assert.deepEqual(await ok(sealed, r), { ok: true, at: -1 }, 'the void round is on the record');
  // a judge that moves its own inputs is caught as it ends; a control that does is caught before the next one starts
  const during = world({ scores: { v2: 50 }, plan: [v('v2')], score: (id) => { if (id === 'v2') state.mid = true; return id === 'v2' ? 50 : 10; }, pins: () => (state.mid ? moved() : { ...DISK }) });
  state.mid = false;
  const d = await go(sealed, during.deps);
  assert.deepEqual([d.stopped, d.ledger[1].verdict, d.ledger[1].fitness.got], ['constitution-moved', 'void', null]);
  assert.deepEqual(during.calls.controls, [], 'no control was asked once the judge had moved');
  state.mid = false;
  const ctl = world({ scores: { v2: 50 }, plan: [v('v2')], controls: { clones: () => { state.mid = true; return true; } }, pins: () => (state.mid ? moved() : { ...DISK }) });
  const c = await go(sealed, ctl.deps);
  assert.deepEqual([c.stopped, c.ledger[1].verdict, ctl.calls.controls], ['constitution-moved', 'void', ['previous:v2<v1', 'clones:v2<v1']]);
  // a write in a round that never reaches a judge is seen as the round ends
  state.mid = false;
  const rail = world({ plan: [() => { state.mid = true; return v('v2', ['README.md']); }], pins: () => (state.mid ? moved() : { ...DISK }) });
  const e = await go(sealed, rail.deps);
  assert.deepEqual([e.stopped, e.why, verdicts(e)], ['constitution-moved', 'a protected file changed during the round: bench/score.mjs', ['seed', 'void']]);
  assert.deepEqual(e.ledger[1].why, ['README.md: outside what the loop may change', 'a protected file changed during the round: bench/score.mjs']);
});

test('the seed: it must pass its own gate and have a score, or nothing rolls', async () => {
  const sealed = await sealedOf();
  for (const seed of [false, 'true', 1, null, () => { throw new Error('x'); }]) {
    const w = world({ seed });
    assert.deepEqual(await go(sealed, w.deps), { ok: false, stopped: 'seed-fails', why: 'the seed does not pass its own gate', baseline: null, adopted: 0, hibernated: 0, ledger: [] });
    assert.deepEqual(w.calls.score, []);
  }
  const noScore = await go(sealed, world({ score: () => NaN }).deps);
  assert.deepEqual([noScore.stopped, noScore.why, noScore.ledger.length], ['seed-fails', 'the seed has no score', 0]);
  assert.equal((await go(sealed, world({ seed: async () => true, scores: { v2: 12 }, plan: [v('v2')] }).deps)).ledger[1].verdict, 'adopted');
});

test('the spend wall: read before each round with what the round may cost, and again after it: shut, never open', async () => {
  const wall = (limit) => sealedOf({ rounds: 6, flat: 2, spend: { limit, unit: 'GPU hours' } });
  const climb = { score: (id) => 10 + 2 * Number(id.slice(1)), plan: Array.from({ length: 6 }, (_, i) => v('v' + (i + 2))) };
  const free = await go(await wall(0), world({ ...climb, spend: 0, reserve: () => 0 }).deps);
  assert.deepEqual([free.stopped, free.adopted], ['rounds', 6], 'a limit of nothing still lets free rounds run');
  const at = await go(await wall(2), world({ ...climb, spend: 1, reserve: () => 1 }).deps);
  assert.equal(at.stopped, 'rounds', 'reaching the limit exactly is not passing it');
  const w = world({ ...climb, spend: 1.5, reserve: () => 1 });
  const over = await go(await wall(2), w.deps);
  assert.deepEqual({ ok: over.ok, stopped: over.stopped, why: over.why, baseline: over.baseline, n: over.ledger.length }, { ok: true, stopped: 'spend', why: 'the spend wall would be passed', baseline: 'v1', n: 1 });
  assert.equal(w.calls.mutate.length, 0, 'no round starts past the wall');
  let spent = 0;
  const rising = await go(await wall(2), world({ ...climb, spend: () => spent, reserve: () => 0, plan: climb.plan.map((p) => () => { spent += 1; return p; }) }).deps);
  assert.deepEqual([rising.stopped, rising.adopted, rising.ok], ['spend', 2, false], 'the round that spent past the wall is thrown out');
  assert.deepEqual(verdicts(rising), ['seed', 'adopted', 'adopted', 'void']); assert.equal(rising.ledger[3].why.pop(), 'the spend wall was passed during the round');
  // a round that costs more than its reserve, past a limit of nothing
  spent = 0;
  const lied = await go(await wall(0), world({ ...climb, spend: () => spent, reserve: () => 0, plan: [() => { spent = 3; return climb.plan[0]; }] }).deps);
  assert.deepEqual([lied.ok, lied.stopped, lied.adopted, verdicts(lied)], [false, 'spend', 0, ['seed', 'void']]);
  const unread = { n: 0 };
  const gone = await go(await wall(5), world({ ...climb, reserve: () => 0, spend: () => (unread.n++ === 0 ? 0 : 'x') }).deps);
  assert.deepEqual([gone.ok, gone.stopped, gone.why], [false, 'spend', 'what was spent could not be read after the round']);
  for (const [spend, reserve] of [[undefined, () => 0], ['1', () => 0], [NaN, () => 0], [-1, () => 0], [0, () => -1], [0, () => 'x'], [0, () => { throw new Error('x'); }], [0, () => Infinity], [0, 5], [0, { round: 5 }]]) {
    const r = await go(await wall(5), world({ ...climb, spend, reserve }).deps);
    assert.deepEqual([r.stopped, r.why, r.ok], ['spend', 'what is spent, or the most this round may cost, could not be read: the wall is taken as reached', true], String(spend) + ' ' + String(reserve));
  }
  const noReserve = world({ ...climb, spend: 0 });
  assert.equal((await go(await wall(5), noReserve.deps)).stopped, 'spend', 'with a wall, a round that cannot say what it may cost does not start');
  const nofn = world({ ...climb, reserve: () => 0 }); delete nofn.deps.spend;
  assert.equal((await go(await wall(5), nofn.deps)).stopped, 'spend', 'a contract with a wall and no way to read the spend does not roll');
  const nowall = world({ ...climb, spend: () => { throw new Error('never asked'); } });
  assert.deepEqual([(await go(await sealedOf(), nowall.deps)).stopped, nowall.calls.spend], ['rounds', 0]);
});

test('a person: every act but a plain edit waits, and a yes counts only for the exact ask it answers', async () => {
  const sealed = await sealedOf({ rounds: 6, flat: 2, person: ['merge'] });
  const w = world({ scores: { v2: 12 }, plan: [v('v2', undefined, 'new-weights')] });
  const held = await go(sealed, w.deps);
  assert.deepEqual({ ok: held.ok, stopped: held.stopped, why: held.why, baseline: held.baseline }, { ok: true, stopped: 'waits-for-person', why: 'it waits for a person: new-weights', baseline: 'v1' });
  assert.equal(held.ledger[1].verdict, 'held'); assert.deepEqual(w.calls.spore, [['v2', 'it waits for a person: new-weights']]);
  // an offer that names no act is not a plain edit
  const unnamed = await go(sealed, world({ scores: { v2: 12 }, plan: [v('v2', ['src/model/weights.bin'], null)] }).deps);
  assert.deepEqual([unnamed.ledger[1].verdict, unnamed.ledger[1].act, unnamed.why], ['held', '(none named)', 'it waits for a person: (none named)']);
  // the yes is bound to the ask: this round, this version, this act, after this entry
  const echo = (words) => (ask) => ({ yes: true, words, ...ask });
  const yes = world({ scores: { v2: 12 }, plan: [v('v2', undefined, 'new-weights')], grant: echo('Simon: yes, adopt v2') });
  const r = await go(sealed, yes.deps);
  assert.equal(r.ledger[1].verdict, 'adopted'); assert.equal(r.baseline, 'v2');
  assert.deepEqual(yes.calls.grant, [{ round: 1, version: 'v2', act: 'new-weights', after: r.ledger[0].hash }]);
  assert.deepEqual(r.ledger[1].grant, { words: 'Simon: yes, adopt v2', round: 1, version: 'v2', act: 'new-weights', after: r.ledger[0].hash });
  assert.deepEqual(await ok(sealed, r), { ok: true, at: -1 });
  const one = { yes: true, words: 'yes - adopt v2, the new weights. Simon', round: 1, version: 'v2', act: 'new-weights', after: r.ledger[0].hash };
  const reused = await go(sealed, world({ score: (id) => (id === 'v1' ? 10 : 10 + 5 * Number(id.slice(1))), plan: [v('v2', undefined, 'new-weights'), v('v3', undefined, 'publish')], grant: () => one }).deps);
  assert.deepEqual(verdicts(reused), ['seed', 'adopted', 'held'], 'one yes does not carry to the next ask');
  for (const [name, change] of [['round', { round: 2 }], ['version', { version: 'v3' }], ['act', { act: 'publish' }], ['after', { after: PIN('0') }]]) {
    const x = await go(sealed, world({ scores: { v2: 12 }, plan: [v('v2', undefined, 'new-weights')], grant: (ask) => ({ yes: true, words: 'yes', ...ask, ...change }) }).deps);
    assert.equal(x.ledger[1].verdict, 'held', 'a yes for another ' + name);
  }
  for (const g of [{ yes: 'true', words: 'x' }, { yes: true, words: '' }, { yes: true }, true, 'yes', () => { throw new Error('x'); }, revoked(), throwing('yes')]) {
    const x = await go(sealed, world({ scores: { v2: 12 }, plan: [v('v2', undefined, 'publish')], grant: typeof g === 'function' ? g : () => g }).deps);
    assert.equal(x.ledger[1].verdict, 'held', typeof g);
  }
  let read = 0;
  const flicker = (ask) => Object.defineProperty({ yes: true, ...ask }, 'words', { enumerable: true, get: () => (read++ === 0 ? 'Simon: yes' : 'x') });
  assert.equal((await go(sealed, world({ scores: { v2: 12 }, plan: [v('v2', undefined, 'publish')], grant: flicker }).deps)).ledger[1].verdict, 'held', 'a yes whose words change as they are read is no yes');
  assert.equal((await go(sealed, world({ scores: { v2: 12 }, plan: [v('v2', undefined, 'merge')] }).deps)).ledger[1].verdict, 'held', 'an act the contract adds waits too');
  for (const [act, shown] of [[7, '(not text)'], ['', ''], [false, '(not text)'], ['Edit', 'Edit'], ['edit ', 'edit ']]) {
    const x = await go(sealed, world({ scores: { v2: 12 }, plan: [v('v2', undefined, act)] }).deps);
    assert.deepEqual([x.ledger[1].verdict, x.ledger[1].act], ['held', shown], 'an act that is not a plain edit waits: ' + String(act));
  }
  // the words: a person's, at most 400 characters
  assert.equal((await go(sealed, world({ scores: { v2: 12 }, plan: [v('v2', undefined, 'publish')], grant: echo('y'.repeat(400)) }).deps)).ledger[1].verdict, 'adopted');
  assert.equal((await go(sealed, world({ scores: { v2: 12 }, plan: [v('v2', undefined, 'publish')], grant: echo('y'.repeat(401)) }).deps)).ledger[1].verdict, 'held');
  const edit = world({ scores: { v2: 12 }, plan: [v('v2')], grant: () => { throw new Error('never asked'); } });
  assert.equal((await go(sealed, edit.deps)).ledger[1].verdict, 'adopted'); assert.equal(edit.calls.grant.length, 0, 'a plain edit is not sent to a person');
  const failing = world({ scores: { v2: 5 }, plan: [v('v2', undefined, 'publish')], grant: echo('yes') });
  await go(sealed, failing.deps); assert.equal(failing.calls.grant.length, 0, 'a person is asked only about a version that passed everything else');
});

test('the ledger: chained to the seal, each entry by the engine\'s own rules, and ending at the head kept outside', async () => {
  const sealed = await sealedOf();
  const run = () => go(sealed, world({ scores: { v2: 12, v3: 12.5, v4: 11 }, plan: [v('v2'), v('v3'), v('v4')] }).deps);
  const { ledger } = await run(), kept = R.head(ledger);
  assert.deepEqual(await R.verifyLedger(ledger, sealed.hash, kept), { ok: true, at: -1 });
  assert.deepEqual(ledger.map((e) => [e.n, e.round]), [[0, 0], [1, 1], [2, 2], [3, 3]]);
  for (let i = 1; i < ledger.length; i++) assert.equal(ledger[i].prev, ledger[i - 1].hash);
  assert.equal(kept, ledger[3].hash); assert.match(kept, /^[0-9a-f]{64}$/);
  assert.deepEqual((await run()).ledger, ledger, 'the same roll gives the same ledger, hash for hash');
  // without the head kept outside, a ledger cut short, or one written from the seal's hash alone, is not proved
  assert.deepEqual(await R.verifyLedger(ledger, sealed.hash), { ok: false, at: 3 }, 'no kept head: not proved');
  assert.deepEqual(await R.verifyLedger(ledger.slice(0, 2), sealed.hash, kept), { ok: false, at: 1 }, 'cut before its last entries');
  assert.deepEqual(await R.verifyLedger(ledger, sealed.hash, PIN('0')), { ok: false, at: 3 });
  const copy = () => JSON.parse(JSON.stringify(ledger));
  // re-hash an entry and every one after it, as a forger with the seal's hash would: the engine's rules still hold it
  const rehash = async (L) => { let prev = sealed.hash; for (const e of L) { e.prev = prev; delete e.hash; e.hash = sha(canon(e)); prev = e.hash; } return L; };
  for (const [name, edit, at] of [
    ['an adopted entry with a reason against it', (L) => { L[1].why = ['it did not beat the control: external']; }, 1],
    ['an adopted entry with a control that said no', (L) => { L[1].controls.external = false; }, 1],
    ['an adopted entry with no controls', (L) => { L[1].controls = null; }, 1],
    ['a parent that was not the baseline', (L) => { L[2].parent = 'v9'; }, 2],
    ['a round out of its place', (L) => { L[2].round = 5; }, 2],
    ['a second seed', (L) => { L[2].verdict = 'seed'; }, 2],
    ['no seed first', (L) => { L[0].verdict = 'adopted'; }, 0],
    ['a held entry that is not the last', (L) => { L[2].verdict = 'held'; }, 2],
    ['a void entry that is not the last', (L) => { L[1].verdict = 'void'; L[1].why = ['x']; }, 1],
    ['a verdict the engine never writes', (L) => { L[2].verdict = 'blessed'; }, 2],
    ['a seed that claims a parent', (L) => { L[0].parent = 'v0'; }, 0],
  ]) {
    const L = await rehash((() => { const c = copy(); edit(c); return c; })());
    assert.deepEqual(await R.verifyLedger(L, sealed.hash, R.head(L)), { ok: false, at }, name);
  }
  const forgedOk = await rehash(copy());
  assert.deepEqual(await R.verifyLedger(forgedOk, sealed.hash, R.head(forgedOk)), { ok: true, at: -1 }, 'a true copy re-hashed is the same ledger');
  const t1 = copy(); t1[2].fitness.got = 99; assert.deepEqual(await R.verifyLedger(t1, sealed.hash, kept), { ok: false, at: 2 });
  const t3 = copy(); t3.splice(2, 1); assert.deepEqual(await R.verifyLedger(t3, sealed.hash, kept), { ok: false, at: 2 });
  const t4 = copy(); [t4[1], t4[2]] = [t4[2], t4[1]]; assert.deepEqual(await R.verifyLedger(t4, sealed.hash, kept), { ok: false, at: 1 });
  const t5 = copy(); t5[3].n = 9; assert.deepEqual(await R.verifyLedger(t5, sealed.hash, kept), { ok: false, at: 3 });
  const t6 = copy(); t6[0].extra = 'x'; assert.deepEqual(await R.verifyLedger(t6, sealed.hash, kept), { ok: false, at: 0 });
  const t7 = copy(); t7[3].hash = 7; assert.deepEqual(await R.verifyLedger(t7, sealed.hash, kept), { ok: false, at: 3 });
  const t8 = copy(); t8[2] = null; assert.deepEqual(await R.verifyLedger(t8, sealed.hash, kept), { ok: false, at: 2 });
  const t10 = copy(); t10[1].fitness.got = NaN; assert.deepEqual(await R.verifyLedger(t10, sealed.hash, kept), { ok: false, at: 0 }, 'a value JSON cannot carry: no ledger at all');
  assert.deepEqual(await R.verifyLedger(ledger, PIN('0'), kept), { ok: false, at: 0 }, 'rolled under another seal');
  // read once: a live ledger that shows one entry to the chain and another to the rules is not read
  let n = 0; const live = copy(); Object.defineProperty(live[1], 'prev', { enumerable: true, get: () => (n++ === 0 ? ledger[0].hash : PIN('1')) });
  assert.deepEqual(await R.verifyLedger(live, sealed.hash, kept), { ok: false, at: 0 });
  for (const bad of [...HOSTILE, '']) { assert.deepEqual(await R.verifyLedger(bad, sealed.hash, kept), { ok: false, at: 0 }); assert.deepEqual(await R.verifyLedger(ledger, bad, kept), { ok: false, at: 0 }); }
  assert.deepEqual(await R.verifyLedger([], sealed.hash, kept), { ok: false, at: 0 });
  for (const bad of [...HOSTILE, [null], [{ hash: 7 }], [throwing('hash')]]) assert.equal(R.head(bad), null);
});

test('rollback: the baseline as it stood after any entry', async () => {
  const sealed = await sealedOf();
  const { ledger } = await go(sealed, world({ scores: { v2: 12, v3: 12, v4: 14, v5: 13, v6: 13.5 }, plan: [v('v2'), v('v3'), v('v4'), v('v5'), v('v6')] }).deps);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((n) => R.rollback(ledger, n)), ['v1', 'v2', 'v2', 'v4', 'v4', 'v4']);
  for (const n of [6, -1, 1.5, '1', null]) assert.equal(R.rollback(ledger, n), null);
  for (const bad of [...HOSTILE, [throwing('verdict')]]) assert.equal(R.rollback(bad, 0), null);
  assert.equal(R.rollback([null, { verdict: 'hibernated', version: 'v2' }], 1), null, 'no adopted entry and no seed: nothing to go back to');
  assert.equal(R.rollback([{ verdict: 'seed', version: 'v1' }, null, { verdict: 'adopted', version: '' }], 2), 'v1');
});

test('garbage in: nothing throws, and nothing is adopted', async () => {
  const sealed = await sealedOf();
  for (const deps of [...HOSTILE, { pins: 7, seed: 7 }, { pins: () => DISK, seed: () => true, score: () => 10, mutate: () => 7, controls: 7 }, new Proxy({}, { get() { throw new Error('trap'); } })]) {
    const r = await go(sealed, deps);
    assert.equal(r.adopted, 0); assert.equal(Array.isArray(r.ledger), true);
  }
  const r = await go(sealed, { pins: () => DISK, seed: () => true, score: () => 10, mutate: () => 7, controls: 7 });
  assert.deepEqual([r.stopped, r.hibernated], ['plateau', 2]);
  assert.deepEqual((await go(sealed, null)).why, 'a protected file does not match its pin: the protected files could not be read');
  const getters = world({ scores: { v2: 50 }, plan: [v('v2')] }).deps;
  Object.defineProperty(getters, 'mutate', { get() { throw new Error('boom'); } });
  assert.deepEqual([(await go(sealed, getters)).stopped], ['plateau'], 'a hand that cannot be read is no hand');
});
