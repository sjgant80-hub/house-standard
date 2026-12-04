// The roll engine: a build makes its own next version, one gated round at a time. Every way a round could slip past the
// gate is planted below: a judge in the change, a score that only ties, a control that says "true" as text, a judge
// file that moves mid-round, a version tried twice, the spend wall, an act that waits for a person, a rewritten ledger.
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
const PINS = () => Object.fromEntries(pinnable(SPEC()).map((k) => [k, sha(k)]));
// the roll, given the seal's hash as kept outside it
const go = (sealed, deps) => R.roll(sealed, deps, sealed !== null && typeof sealed === 'object' ? sealed.hash : undefined);
const sealedOf = async (stop, edit) => { const s = SPEC(stop); if (edit) edit(s); const r = await seal(s, PINS()); assert.equal(r.ok, true, JSON.stringify(r.faults)); return r.sealed; };
const v = (id, changed, act) => ({ id, changed: changed || ['src/solver.mjs'], ...(act === undefined ? {} : { act }) });
// a small world: versions, their scores, and a plan of what each round offers
function world(o) {
  const opt = o || {}, calls = { seed: 0, score: [], mutate: [], controls: [], spore: [], grant: [], pins: 0, spend: 0 };
  const scores = { v1: 10, ...(opt.scores || {}) };
  const deps = {
    pins: () => { calls.pins++; return opt.pins ? opt.pins(calls.pins) : PINS(); },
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
const HOSTILE = [null, undefined, 7, 'text', [], () => 1, NaN, true, {}];

test('better: a gain counts only when it is MORE than the smallest gain, in the direction the contract says', () => {
  const hi = SPEC(), lo = SPEC(); lo.fitness.direction = 'lower';
  const zero = SPEC(); delete zero.fitness.min_gain;
  assert.equal(R.better(hi, 11, 10), false, 'a gain equal to the smallest is not enough');
  assert.equal(R.better(hi, 11.5, 10), true); assert.equal(R.better(hi, 9, 10), false);
  assert.equal(R.better(lo, 9, 10), false); assert.equal(R.better(lo, 8.5, 10), true); assert.equal(R.better(lo, 12, 10), false);
  assert.equal(R.better(zero, 10, 10), false, 'a tie is never better'); assert.equal(R.better(zero, 10.001, 10), true);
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
  assert.deepEqual(r.ledger[0], { ...r.ledger[0], n: 0, prev: sealed.hash, round: 0, verdict: 'seed', version: 'v1', changed: [], fitness: { base: null, got: 10 }, controls: null, why: [] });
  assert.equal((await R.verifyLedger(r.ledger, sealed.hash)).ok, true, 'what the spore keeper does to its copy does not touch the ledger');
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
  for (const path of ['test/solver.test.mjs', 'bench/cases.json', 'vendor/witness.mjs', 'genome.spec.json', '.github/workflows/gate.yml', 'package.json', 'Bench/Outside.mjs']) {
    const x = await go(sealed, world({ scores: { v2: 99 }, plan: [v('v2', [path])] }).deps);
    assert.equal(x.ledger[1].verdict, 'hibernated', path); assert.match(x.ledger[1].why[0], /: protected: /, path);
  }
});

test('nothing to try, a version tried before, an empty change, a broken offer: each is a round with no adoption', async () => {
  const sealed = await sealedOf({ rounds: 8, flat: 8 });
  const w = world({ scores: { v2: 99, v9: 99 }, plan: [v('v2', []), null, () => { throw new Error('the mutator broke'); }, v('v1'), v('v2bad', [7]), v('v2'), { id: '', changed: ['src/a.mjs'] }, { id: 'v9', changed: 'src/a.mjs' }] });
  const r = await go(sealed, w.deps);
  assert.deepEqual(r.ledger.slice(1).map((e) => e.why[0]), ['it changes nothing', 'no next version was offered', 'no next version was offered', 'this version was already tried', '(not text): not a plain file path', 'this version was already tried', 'no next version was offered', 'no next version was offered']);
  assert.deepEqual([r.stopped, r.adopted, r.hibernated, r.baseline], ['plateau', 0, 8, 'v1']);
  assert.deepEqual(r.ledger[5].changed, ['(not text)']); assert.equal(r.ledger[2].version, null); assert.equal(r.ledger[2].act, null);
  assert.deepEqual(w.calls.spore.map((s) => s[0]), ['v2', 'v1', 'v2bad', 'v2'], 'a spore is kept for each version that was offered');
  assert.deepEqual(w.calls.score, ['v1']);
  // a version's name: 400 characters at most
  const n400 = 'v'.repeat(400), n401 = 'v'.repeat(401);
  const names = await go(await sealedOf({ rounds: 2, flat: 2 }), world({ scores: { [n400]: 50 }, plan: [v(n401), v(n400)] }).deps);
  assert.deepEqual(names.ledger.slice(1).map((e) => e.verdict + ' ' + (e.version === null ? 'none' : e.version.length)), ['hibernated none', 'adopted 400']);
  const long = await go(sealed, world({ plan: [v('v2', ['x'.repeat(300)], 'a'.repeat(100))] }).deps);
  assert.equal(long.ledger[1].changed[0], 'x'.repeat(240)); assert.equal(long.ledger[1].act, 'a'.repeat(80));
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
  for (const box of [null, 7, [], {}]) {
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
  for (const broken of [{ ...sealed, spec: { ...sealed.spec, stop: { rounds: 999, flat: 2 } } }, { ...sealed, hash: PIN('0') }, { ...sealed, pins: { ...PINS(), 'bench/score.mjs': PIN('9') } }, ...HOSTILE]) {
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
  const forged = { spec: loose, pins: PINS(), hash: sha(canon({ spec: loose, pins: PINS() })) };
  const r = await R.roll(forged, world({ scores: { v2: 12 }, plan: [v('v2')] }).deps, held);
  assert.deepEqual([r.ok, r.stopped, r.why], [false, 'seal-broken', 'the contract is not the one that was sealed: its hash is not the one kept outside the roll']);
  assert.equal((await R.roll(forged, world({ scores: { v2: 12 }, plan: [v('v2')] }).deps, forged.hash)).ok, true, 'the forger’s own hash is not kept anywhere: that is why the roll asks for the kept one');
  let n = 0; const sly = { ...sealed }; Object.defineProperty(sly, 'spec', { enumerable: true, get: () => (n++ === 0 ? sealed.spec : loose) });
  assert.equal((await R.roll(sly, world().deps, held)).stopped, 'seal-broken', 'a seal that answers differently on each read is not read at all');
  assert.deepEqual(R.STOPPED.length, 7); assert.equal(Object.isFrozen(R.STOPPED), true); assert.equal(Object.isFrozen(R), true);
});

test('the pins: a protected file that moved, before the roll or during a round, stops it, and nothing is adopted', async () => {
  const sealed = await sealedOf();
  const moved = () => ({ ...PINS(), 'bench/score.mjs': PIN('9') });
  const w = world({ pins: moved });
  assert.deepEqual(await go(sealed, w.deps), { ok: false, stopped: 'constitution-moved', why: 'a protected file does not match its pin: bench/score.mjs', baseline: null, adopted: 0, hibernated: 0, ledger: [] });
  assert.equal(w.calls.seed, 0, 'the seed is not run against a moved judge');
  const none = await go(sealed, world({ pins: () => { throw new Error('disk gone'); } }).deps);
  assert.equal(none.why, 'a protected file does not match its pin: the protected files could not be read');
  const empty = await go(sealed, world({ pins: () => ({}) }).deps);
  assert.equal(empty.why, 'a protected file does not match its pin: ' + Object.keys(PINS()).sort().join(', '));
  // the judge moves while round 1 runs: a version that passed everything is void, not adopted
  const mid = world({ scores: { v2: 12 }, plan: [v('v2')], pins: (n) => (n === 1 ? PINS() : moved()) });
  const r = await go(sealed, mid.deps);
  assert.deepEqual({ ok: r.ok, stopped: r.stopped, why: r.why, baseline: r.baseline, adopted: r.adopted, hibernated: r.hibernated }, { ok: false, stopped: 'constitution-moved', why: 'a protected file changed during the round: bench/score.mjs', baseline: 'v1', adopted: 0, hibernated: 1 });
  assert.deepEqual(verdicts(r), ['seed', 'void']); assert.deepEqual(r.ledger[1].controls, { previous: true, clones: true, 'plain-training': true, external: true });
  assert.equal((await R.verifyLedger(r.ledger, sealed.hash)).ok, true, 'the void round is on the record');
  // it is checked even when the version failed its score
  const fail = await go(sealed, world({ scores: { v2: 1 }, plan: [v('v2')], pins: (n) => (n === 1 ? PINS() : moved()) }).deps);
  assert.deepEqual([fail.stopped, fail.ledger[1].verdict], ['constitution-moved', 'void']);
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

test('the spend wall: a round may not start if what is spent, and what it may cost, would pass the limit', async () => {
  const wall = (limit) => sealedOf({ rounds: 6, flat: 2, spend: { limit, unit: 'GPU hours' } });
  const climb = { score: (id) => 10 + 2 * Number(id.slice(1)), plan: Array.from({ length: 6 }, (_, i) => v('v' + (i + 2))) };
  const free = await go(await wall(0), world({ ...climb, spend: 0 }).deps);
  assert.deepEqual([free.stopped, free.adopted], ['rounds', 6], 'a limit of nothing still lets free rounds run');
  const at = await go(await wall(2), world({ ...climb, spend: 1, reserve: () => 1 }).deps);
  assert.equal(at.stopped, 'rounds', 'reaching the limit exactly is not passing it');
  const w = world({ ...climb, spend: 1.5, reserve: () => 1 });
  const over = await go(await wall(2), w.deps);
  assert.deepEqual({ ok: over.ok, stopped: over.stopped, why: over.why, baseline: over.baseline, n: over.ledger.length }, { ok: true, stopped: 'spend', why: 'the spend wall would be passed', baseline: 'v1', n: 1 });
  assert.equal(w.calls.mutate.length, 0, 'no round starts past the wall');
  let spent = 0;
  const rising = await go(await wall(2), world({ ...climb, spend: () => spent++ }).deps);
  assert.deepEqual([rising.stopped, rising.adopted], ['spend', 3], 'spent 0, 1, 2 may run; 3 may not');
  for (const [spend, reserve] of [[undefined, () => 0], ['1', () => 0], [NaN, () => 0], [0, () => -1], [0, () => 'x'], [0, () => { throw new Error('x'); }], [0, () => Infinity]]) {
    const r = await go(await wall(5), world({ ...climb, spend, reserve }).deps);
    assert.deepEqual([r.stopped, r.why], ['spend', 'what is spent, or what the round may cost, could not be read: the wall is taken as reached'], String(spend) + ' ' + String(reserve));
  }
  const nofn = world({ ...climb }); delete nofn.deps.spend;
  assert.equal((await go(await wall(5), nofn.deps)).stopped, 'spend', 'a contract with a wall and no way to read the spend does not roll');
  const nowall = world({ ...climb, spend: () => { throw new Error('never asked'); } });
  assert.deepEqual([(await go(await sealedOf(), nowall.deps)).stopped, nowall.calls.spend], ['rounds', 0]);
});

test('a person: an act that waits is adopted only with their own words, and the roll stops to wait', async () => {
  const sealed = await sealedOf({ rounds: 6, flat: 2, person: ['merge'] });
  const w = world({ scores: { v2: 12 }, plan: [v('v2', undefined, 'new-weights')] });
  const held = await go(sealed, w.deps);
  assert.deepEqual({ ok: held.ok, stopped: held.stopped, why: held.why, baseline: held.baseline }, { ok: true, stopped: 'waits-for-person', why: 'it waits for a person: new-weights', baseline: 'v1' });
  assert.equal(held.ledger[1].verdict, 'held'); assert.deepEqual(w.calls.spore, [['v2', 'it waits for a person: new-weights']]);
  const yes = world({ scores: { v2: 12 }, plan: [v('v2', undefined, 'new-weights')], grant: { yes: true, words: 'Simon: yes, adopt v2' } });
  const r = await go(sealed, yes.deps);
  assert.equal(r.ledger[1].verdict, 'adopted'); assert.deepEqual(r.ledger[1].grant, { words: 'Simon: yes, adopt v2' }); assert.equal(r.baseline, 'v2');
  assert.deepEqual(yes.calls.grant, [{ round: 1, version: 'v2', act: 'new-weights' }]);
  for (const g of [{ yes: 'true', words: 'x' }, { yes: true, words: '' }, { yes: true }, true, 'yes', () => { throw new Error('x'); }]) {
    const x = await go(sealed, world({ scores: { v2: 12 }, plan: [v('v2', undefined, 'publish')], grant: typeof g === 'function' ? g : () => g }).deps);
    assert.equal(x.ledger[1].verdict, 'held', JSON.stringify(g));
  }
  assert.equal((await go(sealed, world({ scores: { v2: 12 }, plan: [v('v2', undefined, 'merge')] }).deps)).ledger[1].verdict, 'held', 'an act the contract adds waits too');
  for (const [act, shown] of [[7, '(not text)'], ['', ''], [null, '(not text)']]) {
    const x = await go(sealed, world({ scores: { v2: 12 }, plan: [v('v2', undefined, act)] }).deps);
    assert.deepEqual([x.ledger[1].verdict, x.ledger[1].act], ['held', shown], 'an act that is not named waits: ' + String(act));
  }
  const edit = world({ scores: { v2: 12 }, plan: [v('v2')], grant: () => { throw new Error('never asked'); } });
  assert.equal((await go(sealed, edit.deps)).ledger[1].verdict, 'adopted'); assert.equal(edit.calls.grant.length, 0, 'a plain edit is not sent to a person');
  const failing = world({ scores: { v2: 5 }, plan: [v('v2', undefined, 'publish')], grant: { yes: true, words: 'yes' } });
  await go(sealed, failing.deps); assert.equal(failing.calls.grant.length, 0, 'a person is asked only about a version that passed everything else');
});

test('the ledger: each entry its own hash, chained to the one before and to the seal; a rewrite shows', async () => {
  const sealed = await sealedOf();
  const run = () => go(sealed, world({ scores: { v2: 12, v3: 12.5, v4: 11 }, plan: [v('v2'), v('v3'), v('v4')] }).deps);
  const { ledger } = await run();
  assert.deepEqual(await R.verifyLedger(ledger, sealed.hash), { ok: true, at: -1 });
  assert.deepEqual(ledger.map((e) => e.n), [0, 1, 2, 3]);
  for (let i = 1; i < ledger.length; i++) assert.equal(ledger[i].prev, ledger[i - 1].hash);
  assert.equal(R.head(ledger), ledger[3].hash); assert.match(R.head(ledger), /^[0-9a-f]{64}$/);
  assert.deepEqual((await run()).ledger, ledger, 'the same roll gives the same ledger, hash for hash');
  const copy = () => JSON.parse(JSON.stringify(ledger));
  const t1 = copy(); t1[2].fitness.got = 99; assert.deepEqual(await R.verifyLedger(t1, sealed.hash), { ok: false, at: 2 });
  const t2 = copy(); t2[1].verdict = 'hibernated'; assert.deepEqual(await R.verifyLedger(t2, sealed.hash), { ok: false, at: 1 });
  const t3 = copy(); t3.splice(2, 1); assert.deepEqual(await R.verifyLedger(t3, sealed.hash), { ok: false, at: 2 });
  const t4 = copy(); [t4[1], t4[2]] = [t4[2], t4[1]]; assert.deepEqual(await R.verifyLedger(t4, sealed.hash), { ok: false, at: 1 });
  const t5 = copy(); t5[3].n = 9; assert.deepEqual(await R.verifyLedger(t5, sealed.hash), { ok: false, at: 3 });
  const t6 = copy(); t6[0].extra = 'x'; assert.deepEqual(await R.verifyLedger(t6, sealed.hash), { ok: false, at: 0 });
  const t7 = copy(); t7[3].hash = 7; assert.deepEqual(await R.verifyLedger(t7, sealed.hash), { ok: false, at: 3 });
  const t8 = copy(); t8[2] = null; assert.deepEqual(await R.verifyLedger(t8, sealed.hash), { ok: false, at: 2 });
  const t9 = copy(); t9[1].why = [undefined]; assert.equal((await R.verifyLedger(t9, sealed.hash)).ok, false);
  const t10 = copy(); t10[1].fitness.got = NaN; assert.deepEqual(await R.verifyLedger(t10, sealed.hash), { ok: false, at: 1 }, 'a value JSON cannot carry is not a whole entry');
  assert.deepEqual(await R.verifyLedger(ledger, PIN('0')), { ok: false, at: 0 }, 'rolled under another seal');
  for (const bad of [...HOSTILE, '']) { assert.deepEqual(await R.verifyLedger(bad, sealed.hash), { ok: false, at: 0 }); assert.deepEqual(await R.verifyLedger(ledger, bad), { ok: false, at: 0 }); }
  assert.deepEqual(await R.verifyLedger([], sealed.hash), { ok: false, at: 0 });
  for (const bad of [...HOSTILE, [null], [{ hash: 7 }]]) assert.equal(R.head(bad), null);
});

test('rollback: the baseline as it stood after any entry', async () => {
  const sealed = await sealedOf();
  const { ledger } = await go(sealed, world({ scores: { v2: 12, v3: 12, v4: 14, v5: 13, v6: 13.5 }, plan: [v('v2'), v('v3'), v('v4'), v('v5'), v('v6')] }).deps);
  assert.deepEqual([0, 1, 2, 3, 4, 5].map((n) => R.rollback(ledger, n)), ['v1', 'v2', 'v2', 'v4', 'v4', 'v4']);
  for (const n of [6, -1, 1.5, '1', null]) assert.equal(R.rollback(ledger, n), null);
  for (const bad of HOSTILE) assert.equal(R.rollback(bad, 0), null);
  assert.equal(R.rollback([null, { verdict: 'hibernated', version: 'v2' }], 1), null, 'no adopted entry and no seed: nothing to go back to');
  assert.equal(R.rollback([{ verdict: 'seed', version: 'v1' }, null, { verdict: 'adopted', version: '' }], 2), 'v1');
});

test('garbage in: nothing throws, and nothing is adopted', async () => {
  const sealed = await sealedOf();
  for (const deps of [...HOSTILE, { pins: 7, seed: 7 }, { pins: PINS, seed: () => true, score: () => 10, mutate: () => 7, controls: 7 }]) {
    const r = await go(sealed, deps);
    assert.equal(r.adopted, 0); assert.equal(Array.isArray(r.ledger), true);
  }
  const r = await go(sealed, { pins: PINS, seed: () => true, score: () => 10, mutate: () => 7, controls: 7 });
  assert.deepEqual([r.stopped, r.hibernated], ['plateau', 2]);
  assert.deepEqual((await go(sealed, null)).why, 'a protected file does not match its pin: the protected files could not be read');
});
