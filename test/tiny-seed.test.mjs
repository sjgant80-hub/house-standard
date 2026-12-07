// tiny-seed.test.mjs — the tiny seed's versions and the smuggling specs; and organ 4's claims at their edges.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import T, { reachOf, solverText, SMUGGLES, smuggle } from '../src/tiny-seed.mjs';
import C, { BARS, CLAIMS, verdicts } from '../src/claims-roll.mjs';
import G from '../src/genome-spec.mjs';

const SPEC = JSON.parse(readFileSync(new URL('../proofs/tiny-seed/genome.spec.json', import.meta.url), 'utf8'));

test('versions: v<k> reaches 4 + 5(k - 1); anything else names no version', () => {
  assert.deepEqual(['v1', 'v2', 'v5', 'v9999'].map(reachOf), [4, 9, 24, 4 + 5 * 9998]);
  for (const bad of ['v0', 'v01', 'v10000', 'V1', 'v1x', 'x', 7, null]) assert.equal(reachOf(bad), null, String(bad));
  assert.equal(solverText(4), readFileSync(new URL('../proofs/tiny-seed/src/solver.mjs', import.meta.url), 'utf8'));
  assert.match(solverText(9), /export const REACH = 9;/);
  for (const k of ['reachOf', 'solverText', 'SMUGGLES', 'smuggle']) assert.ok(k in T, k);
});

test('smuggle: each changes exactly what its name says, and the validator refuses every one', () => {
  assert.equal(G.validate(SPEC).ok, true);
  assert.deepEqual(SMUGGLES, ['fitness-in-surface', 'control-in-surface', 'seed-gate-in-surface', 'spec-in-surface', 'cases-in-surface', 'no-stop']);
  for (const name of SMUGGLES) assert.equal(G.validate(smuggle(SPEC, name)).ok, false, name);
  assert.equal(smuggle(SPEC, 'fitness-in-surface').fitness.checker, 'src/score.mjs');
  assert.equal(smuggle(SPEC, 'control-in-surface').controls[1].checker, 'src/clones.mjs');
  assert.equal(smuggle(SPEC, 'seed-gate-in-surface').seed.gate, 'src/solver.test.mjs');
  assert.equal(smuggle(SPEC, 'spec-in-surface').self, 'src/genome.spec.json');
  assert.deepEqual(smuggle(SPEC, 'cases-in-surface').constitution, ['bench/cases.json', 'bench/held.json', 'src/cases.json']);
  assert.equal('stop' in smuggle(SPEC, 'no-stop'), false);
  assert.deepEqual(smuggle(SPEC, 'nothing'), SPEC); assert.notEqual(smuggle(SPEC, 'nothing'), SPEC);
  assert.equal(SPEC.fitness.checker, 'bench/score.mjs', 'the spec given is never changed');
});

const run = (over = {}) => ({ v: 'house-standard/tiny-seed/1', smuggles: SMUGGLES.map((name) => ({ name, valid: false })), honest: { valid: true, sealed: true }, climb: [40, 90, 150, 200], roll: { ok: true, stopped: 'plateau', adopted: 3, hibernated: 2 }, verify: { ok: true, at: -1 }, pinsSame: true, rollbacks: [1, 2, 3].map((n) => ({ n, named: true, bytes: true, score: true })), ...over });
const v = (r, id) => verdicts(r).find((x) => x.id === id);

test('the claims: all pass on a good run, pending without one', () => {
  assert.deepEqual(verdicts(run()).map((x) => [x.id, x.pass]), [['R1', true], ['R2', true], ['R3', true]]);
  for (const x of verdicts(null)) assert.deepEqual([x.pass, x.result], [null, 'the run has not been made']);
  for (const x of verdicts({ ...run(), v: 'other' })) assert.equal(x.pass, null);
  assert.deepEqual(BARS, { adopted: 3 }); assert.equal(CLAIMS.length, 3); assert.ok('verdicts' in C);
  const broken = run({ verify: { get ok() { throw new Error('x'); } } });
  assert.deepEqual([v(broken, 'R2').pass, v(broken, 'R2').result], [null, 'the run does not read']);
});

test('R1: every smuggle refused, the honest spec sealed', () => {
  assert.equal(v(run(), 'R1').result, '6 of 6 refused; the honest spec seals');
  const leak = run({ smuggles: SMUGGLES.map((name, i) => ({ name, valid: i === 2 })) });
  assert.deepEqual([v(leak, 'R1').pass, v(leak, 'R1').result], [false, '5 of 6 refused (let through: seed-gate-in-surface); the honest spec seals']);
  assert.equal(v(run({ smuggles: SMUGGLES.map((name) => ({ name })) }), 'R1').pass, false);
  assert.equal(v(run({ honest: { valid: false, sealed: true } }), 'R1').pass, false);
  assert.equal(v(run({ honest: { valid: true, sealed: false } }), 'R1').result, '6 of 6 refused; the honest spec does NOT seal');
  assert.equal(v(run({ smuggles: [] }), 'R1').pass, null);
  assert.equal(v(run({ honest: {} }), 'R1').pass, null);
});

test('R2: three adopted, strictly rising, a verified ledger, a plateau, the gate untouched', () => {
  assert.equal(v(run(), 'R2').result, '3 adopted (40 → 90 → 150 → 200 of 200), 2 set aside; stopped: plateau; ledger verifies; gate untouched');
  assert.equal(v(run({ roll: { ok: true, stopped: 'plateau', adopted: 2, hibernated: 2 } }), 'R2').pass, false);
  assert.equal(v(run({ climb: [40, 90, 90, 200] }), 'R2').pass, false);
  assert.equal(v(run({ verify: { ok: false } }), 'R2').pass, false);
  assert.equal(v(run({ roll: { ok: true, stopped: 'rounds', adopted: 3, hibernated: 0 } }), 'R2').pass, false);
  assert.match(v(run({ pinsSame: false, verify: { ok: false } }), 'R2').result, /ledger does NOT verify; gate MOVED$/);
  assert.equal(v(run({ pinsSame: false }), 'R2').pass, false);
  assert.equal(v(run({ roll: {} }), 'R2').pass, null);
  assert.equal(v(run({ verify: null }), 'R2').pass, null);
  assert.equal(v(run({ climb: 'x' }), 'R2').pass, true);
});

test('R3: every adopted step restored exactly', () => {
  assert.equal(v(run(), 'R3').result, '3 of 3 adopted steps restored exactly');
  for (const k of ['named', 'bytes', 'score']) assert.equal(v(run({ rollbacks: [{ n: 1, named: true, bytes: true, score: true, [k]: false }] }), 'R3').pass, false, k);
  assert.equal(v(run({ rollbacks: [] }), 'R3').pass, null);
});
