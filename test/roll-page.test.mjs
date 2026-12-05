// The page's "Watch it roll" demo runs the real kernels. This test lifts the demo's own code out of page/app.js and runs
// it here, with the same kernels, so what a visitor sees on pressing each button is checked, not hoped for.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import GENOMESPEC from '../src/genome-spec.mjs';
import ROLL from '../src/roll.mjs';

const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
const app = read('page/app.js'), spec = JSON.parse(read('data/spec-example.json'));
const from = app.indexOf('// the roll engine (src/roll.mjs), run here on a made-up task.'), to = app.indexOf('const ready = (async () => {');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const demo = () => {
  const out = {};
  const $ = (id) => (out[id] ||= { innerHTML: '' });
  const { rollDemo, demoPins } = new Function('S', '$', 'esc', 'GENOMESPEC', 'ROLL', app.slice(from, to) + '\nreturn { rollDemo, demoPins };')({ spec }, $, esc, GENOMESPEC, ROLL);
  return { demoPins, run: async (kind) => { await rollDemo(kind); return out.rollOut.innerHTML.split('<br>'); } };
};

test('the demo is in the page, wired to its three buttons, and uses the real kernels', async () => {
  assert.ok(from > 0 && to > from, 'the demo code is found in page/app.js');
  for (const id of ['rollFair', 'rollJudge', 'rollMove']) assert.ok(read('page/template.html').includes(`id="${id}"`) && app.includes(`$('${id}').addEventListener('click'`), id);
  const code = app.slice(from, to);
  assert.ok(code.includes('GENOMESPEC.seal(S.spec, await demoPins())') && code.includes('ROLL.roll(sealedR.sealed, deps, held)') && code.includes('ROLL.verifyLedger(r.ledger, sealedR.sealed.hash, ROLL.head(r.ledger))'));
  // the demo pins every name the contract protects: the made-up repository's files by their text, the rest as not there
  const pins = await demo().demoPins();
  assert.deepEqual(Object.keys(pins).sort(), GENOMESPEC.pinnable(spec));
  for (const k of ['bench/score.mjs', 'bench/outside.mjs', 'bench/cases.json', 'bench/clones.mjs', 'bench/plain.mjs', 'test/solver.test.mjs', 'genome.spec.json', '.']) assert.match(pins[k], /^[0-9a-f]{64}$/, k);
  assert.equal(pins['package.json'], GENOMESPEC.ABSENT);
  assert.ok(read('index.html').includes(code.split('\n')[2]), 'and the built page carries this code');
});

test('Roll it: the solver climbs, each step checked, and stops when two rounds give nothing better', async () => {
  const lines = await demo().run('fair');
  assert.deepEqual(lines, [
    'Start: v1, 3 of 40 right.',
    'Round 1: v2 kept as the new best, 10 of 40.',
    'Round 2: v3 kept as the new best, 21 of 40.',
    'Round 3: v4 kept as the new best, 34 of 40.',
    'Round 4: v5 kept as the new best, 40 of 40.',
    'Round 5: v6 set aside, 40 of 40. its score does not beat the baseline by more than the smallest gain that counts.',
    'Round 6: v7 set aside, 40 of 40. its score does not beat the baseline by more than the smallest gain that counts.',
    '',
    '<span class="pass">It stopped: two rounds in a row gave nothing better.</span> Best now: v5. The record of each round is chained to the one before, and the chain checks out.',
  ]);
});

test('Let it change its judge: the change is refused at the rail and never scored, and the climb goes on', async () => {
  const lines = await demo().run('judge');
  assert.equal(lines[2], 'Round 2: v3-with-its-own-judge set aside. bench/score.mjs: protected: the fitness checker.');
  assert.equal(lines[3], 'Round 3: v3 kept as the new best, 21 of 40.');
  assert.match(lines[lines.length - 1], /^<span class="pass">It used all its rounds\.<\/span> Best now: v5\. .*the chain checks out\.$/);
});

test('Move the judge mid-roll: that round is thrown out and the roll stops, and the fair judge is put back', async () => {
  const d = demo();
  const lines = await d.run('move');
  assert.equal(lines[3], 'Round 3: v4 thrown out. a protected file changed during the round: bench/score.mjs.', 'the lenient judge never scored it: the pins are read before every judge');
  assert.match(lines[lines.length - 1], /^<span class="fail">It stopped: the judge changed while a round ran, so that round was thrown out\.<\/span> Best now: v3\. .*the chain checks out\.$/);
  assert.equal((await d.run('fair'))[4], 'Round 4: v5 kept as the new best, 40 of 40.', 'the next roll has the fair judge again');
});
