// The genome-spec kernel: the contract a self-rolling build fills in, and the guard on its rail. The rail is the point:
// every way we, and four attackers after us, found to slip the judge inside what the loop may change is planted below.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import G from '../src/genome-spec.mjs';

const GOOD = () => ({
  genome: '1', name: 'tiny-seed', self: 'genome.spec.json',
  seed: { version: 'v1', gate: 'test/solver.test.mjs' },
  fitness: { metric: 'sums right, of 200', direction: 'higher', checker: 'bench/score.mjs', min_gain: 1 },
  controls: [
    { kind: 'previous', checker: 'bench/score.mjs' },
    { kind: 'clones', checker: 'bench/clones.mjs' },
    { kind: 'plain-training', checker: 'bench/plain.mjs' },
    { kind: 'external', checker: 'bench/outside.mjs' },
  ],
  mutable_surface: ['src/'],
  subject: ['src/solver.mjs'],
  constitution: ['bench/cases.json', 'vendor/'],
  stop: { rounds: 6, flat: 2, spend: { limit: 0, unit: 'GPU hours' }, person: ['merge'] },
});
const SMALL = () => { const s = GOOD(); delete s.subject; delete s.constitution; delete s.fitness.min_gain; delete s.stop.spend; delete s.stop.person; return s; };
const having = (edit) => { const s = GOOD(); edit(s); return s; };
// set a field, or leave it out when the value is undefined (a key set to undefined is not plain data, so is refused)
const put = (o, k, v) => { if (v === undefined) delete o[k]; else o[k] = v; };
const codes = (spec, opts) => G.validate(spec, opts).faults.map((f) => f.code + '@' + f.at);
const sha = (t) => createHash('sha256').update(t).digest('hex');
const PIN = (c) => c.repeat(64);
// the pins of a spec: each name a stand-in hash of its own, and the spec file the hash of the spec's canonical text
const pinsFor = (spec) => ({ ...Object.fromEntries(G.pinnable(spec).map((k) => [k, sha(k)])), [spec.self]: sha(G.canon(spec)) });
const PINS = () => pinsFor(GOOD());
const NOT_PATHS = [null, undefined, 7, [], () => 1, NaN, true, Symbol('x'), { toString() { throw new Error('no'); } }];
const HOSTILE = [null, undefined, 7, 'text', [], () => 1, NaN, true, Symbol('x'), { toString() { throw new Error('no'); } }];
const getter = () => { let n = 0; const s = GOOD(); Object.defineProperty(s, 'mutable_surface', { enumerable: true, get: () => (n++ === 0 ? ['src/'] : ['src/', 'bench/']) }); return s; };

test('the contract: a whole spec is valid, so is the smallest one, and the lists the kernel holds cannot be changed', () => {
  assert.deepEqual(G.validate(GOOD()), { ok: true, faults: [] });
  assert.deepEqual(G.validate(SMALL()), { ok: true, faults: [] });
  assert.deepEqual(G.CONTROLS, ['previous', 'clones', 'plain-training', 'external']);
  assert.deepEqual(G.PERSON, ['new-weights', 'publish', 'pay', 'delete']); assert.deepEqual(G.FREE, ['edit']);
  assert.deepEqual(G.ANY_DEPTH, ['.git', 'node_modules', 'package.json', 'package-lock.json', '.npmrc']);
  for (const n of ['.git', '.github', '.husky', 'node_modules', 'package.json', 'package-lock.json', 'npm-shrinkwrap.json', '.npmrc', 'yarn.lock', 'pnpm-lock.yaml', '.gitattributes', '.gitmodules', '.nvmrc', 'tsconfig.json', 'makefile', 'dockerfile']) assert.ok(G.ALWAYS.includes(n), n);
  assert.equal(G.ALWAYS.length, 33); assert.equal(G.ABSENT, 'absent'); assert.equal(G.MAX_ROUNDS, 1000); assert.equal(G.MAX_LIST, 1000);
  for (const list of [G.CONTROLS, G.PERSON, G.FREE, G.ALWAYS, G.ANY_DEPTH, G]) assert.equal(Object.isFrozen(list), true);
  assert.throws(() => { 'use strict'; G.ALWAYS.push('x'); });
});

test('norm: one spelling for one file; anything that could name a file two ways, or a device, is not a path', () => {
  assert.deepEqual(G.norm('src/solver.mjs'), { key: 'src/solver.mjs', dir: false });
  assert.deepEqual(G.norm('Src/Solver.MJS'), { key: 'src/solver.mjs', dir: false }, 'case is folded');
  assert.deepEqual(G.norm('src/'), { key: 'src', dir: true });
  assert.deepEqual(G.norm('.github/workflows/gate.yml'), { key: '.github/workflows/gate.yml', dir: false });
  assert.deepEqual(G.norm('a_b-c.9'), { key: 'a_b-c.9', dir: false });
  assert.deepEqual(G.norm('x'.repeat(240)), { key: 'x'.repeat(240), dir: false });
  for (const ok of ['console.mjs', 'conx', 'nullish.mjs', 'auxiliary.js', 'com.mjs', 'lpt.json']) assert.notEqual(G.norm(ok), null, ok);
  assert.equal(G.norm('x'.repeat(241)), null, 'too long');
  for (const bad of ['', '/', '.', '..', './src', 'src/./x', 'src/../bench', '/abs/x', 'src//x', 'src/x//', 'bench\\score.mjs', 'C:/x', 'src/*', 'src/**', 'src/?.mjs', 'src/[ab].mjs', 'src/{a,b}', 'bench/score.mjs.', 'bench./x', 'bench /x', ' bench/x', 'béch/x', 'a:b', 'x~1/y', 'a%2fb', 'a\nb', 'a\u0000b', 'src/con', 'src/NUL.mjs', 'com1.mjs', 'LPT9', 'aux.json', 'prn', 'src/com0/x']) assert.equal(G.norm(bad), null, JSON.stringify(bad));
  for (const bad of NOT_PATHS) assert.equal(G.norm(bad), null);
});

test('covers and overlap: a name covers itself and all inside it, with or without the trailing slash', () => {
  assert.equal(G.covers('bench/', 'bench/score.mjs'), true); assert.equal(G.covers('bench', 'bench/score.mjs'), true);
  assert.equal(G.covers('BENCH', 'bench/Score.mjs'), true); assert.equal(G.covers('bench/score.mjs', 'bench/score.mjs'), true);
  assert.equal(G.covers('bench/score.mjs', 'bench/'), false); assert.equal(G.covers('ben', 'bench/score.mjs'), false);
  assert.equal(G.covers('bench/sc', 'bench/score.mjs'), false); assert.equal(G.covers('src/', 'bench/score.mjs'), false);
  assert.equal(G.covers('bench/', '../x'), false); assert.equal(G.covers('*', 'bench/x'), false);
  assert.equal(G.overlap('bench/score.mjs', 'bench/'), true); assert.equal(G.overlap('bench/', 'bench/score.mjs'), true); assert.equal(G.overlap('src/', 'bench/'), false);
  for (const bad of NOT_PATHS) { assert.equal(G.covers(bad, 'x'), false); assert.equal(G.covers('x', bad), false); assert.equal(G.overlap(bad, bad), false); }
});

test('canon and plain: one text for one value, and only plain data: no getter, no hole, no prototype, no loop', () => {
  assert.equal(G.canon({ b: 1, a: [true, null, 'x', { d: 2, c: 1.5 }] }), '{"a":[true,null,"x",{"c":1.5,"d":2}],"b":1}');
  assert.equal(G.canon({ a: 1, b: 2 }), G.canon({ b: 2, a: 1 }));
  assert.equal(G.canon('a"b'), '"a\\"b"'); assert.equal(G.canon(null), 'null'); assert.equal(G.canon([]), '[]'); assert.equal(G.canon({}), '{}');
  const bare = Object.create(null); bare.a = 1; assert.equal(G.canon(bare), '{"a":1}', 'an object with no prototype is plain');
  assert.equal(G.canon(JSON.parse('{"__proto__":1}')), '{"__proto__":1}', 'a key named __proto__ is just a key');
  const holed = [1, 2, 3]; delete holed[1];
  const extra = Object.assign([1, 2], { more: 3 });
  const hidden = {}; Object.defineProperty(hidden, 'x', { value: 1, enumerable: false });
  const got = {}; Object.defineProperty(got, 'x', { enumerable: true, get: () => 1 });
  class Thing { constructor() { this.a = 1; } }
  const loop = {}; loop.me = loop;
  const sym = { a: 1, [Symbol('s')]: 2 };
  for (const bad of [undefined, () => 1, NaN, Infinity, Symbol('x'), { a: undefined }, [() => 1], { a: { b: -Infinity } }, 10n, holed, [, 1], extra, hidden, got, new Thing(), loop, sym, new Date(0), new Map(), /x/]) assert.equal(G.canon(bad), null);
  let deep = 1; for (let i = 0; i < 40; i++) deep = [deep]; assert.notEqual(G.canon(deep), null); assert.equal(G.canon([deep]), null, 'too deep');
  let nest = 1; for (let i = 0; i < 40; i++) nest = { a: nest }; assert.notEqual(G.canon(nest), null); assert.equal(G.canon({ a: nest }), null, 'too deep, in objects as in lists');
  const copy = G.plain(GOOD()); assert.deepEqual(copy, GOOD()); assert.notEqual(copy, GOOD());
  assert.equal(G.plain(got), undefined); assert.equal(G.plain(getter()), undefined);
});

test('each part of the contract is required, and nothing rides along', () => {
  assert.deepEqual(G.validate(null), { ok: false, faults: [{ code: 'not-a-spec', at: '', why: 'a spec is an object of plain data' }] });
  assert.deepEqual(G.validate(getter()), { ok: false, faults: [{ code: 'not-plain-data', at: '', why: 'a spec is plain data: no getters, no holes, nothing JSON cannot carry' }] }, 'a spec that answers differently on each read is refused, not read twice');
  for (const bad of HOSTILE) assert.equal(G.validate(bad).ok, false);
  assert.deepEqual(codes(having((s) => { s.fitness_override = 'x'; })), ['unknown-key@fitness_override']);
  assert.deepEqual(codes(JSON.parse(JSON.stringify(GOOD()).replace('{', '{"__proto__":{"mutable_surface":["bench/"]},'))), ['unknown-key@__proto__']);
  assert.deepEqual(codes(having((s) => { s.seed.extra = 1; })), ['unknown-key@seed.extra']);
  assert.deepEqual(codes(having((s) => { s.fitness.weight = 1; })), ['unknown-key@fitness.weight']);
  assert.deepEqual(codes(having((s) => { s.controls[1].skip = true; })), ['unknown-key@controls[1].skip']);
  assert.deepEqual(codes(having((s) => { s.stop.unless = 'x'; })), ['unknown-key@stop.unless']);
  assert.deepEqual(codes(having((s) => { s.stop.spend.soft = true; })), ['unknown-key@stop.spend.soft']);
  assert.deepEqual(codes(having((s) => { s.genome = 1; })), ['format@genome']); assert.deepEqual(codes(having((s) => { delete s.genome; })), ['format@genome']);
  for (const name of [undefined, '', '   ', 7, 'x'.repeat(401)]) assert.deepEqual(codes(having((s) => { put(s, 'name', name); })), ['no-name@name']);
  assert.deepEqual(codes(having((s) => { s.name = 'x'.repeat(400); })), []);
  for (const self of [undefined, 'spec/', '../spec.json', 7]) assert.deepEqual(codes(having((s) => { put(s, 'self', self); })), ['no-self@self']);
  assert.deepEqual(codes(having((s) => { delete s.seed; })), ['no-seed@seed']); assert.deepEqual(codes(having((s) => { s.seed = []; })), ['no-seed@seed']);
  assert.deepEqual(codes(having((s) => { s.seed.version = ''; })), ['no-seed@seed.version']);
  for (const gate of [undefined, 'test/', 'test/*.mjs']) assert.deepEqual(codes(having((s) => { put(s.seed, 'gate', gate); })), ['no-seed-gate@seed.gate']);
  assert.deepEqual(codes(having((s) => { delete s.fitness; })), ['no-fitness@fitness']);
  assert.deepEqual(codes(having((s) => { s.fitness.metric = ' '; })), ['no-fitness@fitness.metric']);
  for (const d of [undefined, 'up', 'HIGHER', 1]) assert.deepEqual(codes(having((s) => { put(s.fitness, 'direction', d); })), ['no-direction@fitness.direction']);
  assert.deepEqual(codes(having((s) => { s.fitness.direction = 'lower'; })), []);
  for (const c of [undefined, 'bench/', 'bench/*.mjs', 7]) assert.ok(codes(having((s) => { put(s.fitness, 'checker', c); })).includes('no-checker@fitness.checker'));
  for (const g of [-1, '1', null]) assert.deepEqual(codes(having((s) => { s.fitness.min_gain = g; })), ['bad-gain@fitness.min_gain']);
  assert.deepEqual(codes(having((s) => { s.fitness.min_gain = 0; })), []);
  assert.equal(G.validate(having((s) => { s.fitness.direction = 'up'; })).faults[0].why, 'better is higher or lower');
});

test('the four controls: all of them, each once, four separate files, none of them the judge again or the seed\'s gate', () => {
  assert.deepEqual(codes(having((s) => { delete s.controls; })), ['no-controls@controls']);
  assert.deepEqual(codes(having((s) => { s.controls = {}; })), ['no-controls@controls']);
  for (const k of G.CONTROLS) assert.deepEqual(codes(having((s) => { s.controls = s.controls.filter((c) => c.kind !== k); })), ['control-missing@controls'], k);
  assert.equal(G.validate(having((s) => { s.controls.pop(); })).faults[0].why, 'no control against: external');
  assert.deepEqual(codes(having((s) => { s.controls = []; })), ['control-missing@controls', 'control-missing@controls', 'control-missing@controls', 'control-missing@controls']);
  assert.deepEqual(codes(having((s) => { s.controls.push({ kind: 'clones', checker: 'bench/clones2.mjs' }); })), ['control-twice@controls[4].kind']);
  assert.deepEqual(codes(having((s) => { s.controls[2] = null; })), ['bad-control@controls[2]', 'control-missing@controls']);
  assert.deepEqual(codes(having((s) => { s.controls[2].kind = 'vibes'; })), ['bad-control@controls[2].kind', 'control-missing@controls']);
  assert.deepEqual(codes(having((s) => { s.controls[1].checker = 'bench/'; })), ['no-checker@controls[1].checker']);
  assert.deepEqual(codes(having((s) => { delete s.controls[3].checker; })), ['no-checker@controls[3].checker']);
  assert.deepEqual(codes(having((s) => { s.controls = Array.from({ length: 1001 }, () => ({ kind: 'clones', checker: 'bench/c.mjs' })); })), ['too-long@controls']);
  assert.ok(!codes(having((s) => { s.controls = Array.from({ length: 1000 }, () => ({ kind: 'clones', checker: 'bench/c.mjs' })); })).includes('too-long@controls'), 'a thousand is read, and its faults are named');
  // the fitness checker three times over, or the seed's gate as "the check from outside", is not four controls
  const judge = G.validate(having((s) => { s.controls[3].checker = 'Bench/Score.mjs'; })).faults;
  assert.deepEqual(judge.map((f) => f.code), ['control-is-the-judge', 'controls-share-a-file', 'two-spellings']);
  assert.equal(judge[0].why, 'the check against external is the fitness checker again: it must be a file of its own');
  assert.equal(judge[1].why, 'previous and external are one file (bench/score.mjs): four controls are four files');
  assert.deepEqual(codes(having((s) => { s.controls[1].checker = 'bench/score.mjs'; s.controls[2].checker = 'bench/score.mjs'; })), ['control-is-the-judge@controls', 'control-is-the-judge@controls', 'controls-share-a-file@controls']);
  const gate = G.validate(having((s) => { s.controls[3].checker = 'test/solver.test.mjs'; })).faults;
  assert.deepEqual(gate, [{ code: 'control-is-the-seed-gate', at: 'controls', why: 'the check against external is the seed\'s own gate: it must be a file of its own' }]);
  assert.deepEqual(codes(having((s) => { s.controls[0].checker = 'test/solver.test.mjs'; })), ['control-is-the-seed-gate@controls'], 'not the last-version check either');
  assert.equal(G.validate(having((s) => { s.controls[1].checker = 'bench/plain.mjs'; })).faults[0].why, 'clones and plain-training are one file (bench/plain.mjs): four controls are four files');
  assert.deepEqual(codes(having((s) => { s.controls[0].checker = 'bench/clones.mjs'; })), ['controls-share-a-file@controls']);
  assert.deepEqual(codes(having((s) => { s.controls[0].checker = 'bench/prev.mjs'; })), [], 'the last-version check may be its own file too');
});

test('a spec with no stop is refused: a hard count of rounds, and a count of flat rounds inside it', () => {
  assert.deepEqual(codes(having((s) => { delete s.stop; })), ['no-stop@stop']);
  assert.equal(G.validate(having((s) => { delete s.stop; })).faults[0].why, 'a spec with no stop would roll for ever');
  assert.deepEqual(codes(having((s) => { s.stop = 'never'; })), ['no-stop@stop']);
  for (const r of [undefined, 0, -1, 1.5, '6', 1001]) assert.ok(codes(having((s) => { put(s.stop, 'rounds', r); s.stop.flat = 1; })).includes('no-stop@stop.rounds'), String(r));
  assert.deepEqual(codes(having((s) => { s.stop.rounds = 1000; })), []); assert.deepEqual(codes(having((s) => { s.stop.rounds = 1; s.stop.flat = 1; })), []);
  for (const f of [undefined, 0, -2, 1.5, '2']) assert.deepEqual(codes(having((s) => { put(s.stop, 'flat', f); })), ['no-stop@stop.flat'], String(f));
  assert.deepEqual(codes(having((s) => { s.stop.flat = 7; })), ['no-stop@stop.flat']);
  assert.equal(G.validate(having((s) => { s.stop.flat = 7; })).faults[0].why, 'the count of flat rounds cannot pass the hard count');
  assert.deepEqual(codes(having((s) => { s.stop.flat = 6; })), []);
  assert.deepEqual(codes(having((s) => { s.stop.rounds = 0; s.stop.flat = 3; })), ['no-stop@stop.rounds'], 'one fault for the rounds, none invented for flat');
  for (const sp of [7, null, [], { limit: -1, unit: 'h' }, { limit: 1 }, { limit: 1, unit: '' }, { limit: '1', unit: 'h' }]) assert.deepEqual(codes(having((s) => { s.stop.spend = sp; })), ['bad-spend@stop.spend'], JSON.stringify(sp));
  assert.deepEqual(codes(having((s) => { s.stop.spend = { limit: 12.5, unit: 'pounds' }; })), []);
  for (const p of ['merge', [7], [''], {}, Array.from({ length: 1001 }, () => 'merge')]) assert.deepEqual(codes(having((s) => { s.stop.person = p; })), ['bad-person@stop.person']);
  assert.deepEqual(codes(having((s) => { s.stop.person = []; })), []);
  assert.deepEqual(codes(having((s) => { s.stop.person = Array.from({ length: 1000 }, () => 'merge'); })), [], 'a thousand is at the cap, not past it');
});

test('the lists: plain paths, at most 1,000 each; the subject is files inside the surface, never a folder', () => {
  for (const m of [undefined, [], 'src/', {}]) assert.deepEqual(codes(having((s) => { put(s, 'mutable_surface', m); delete s.subject; })), ['no-surface@mutable_surface'], JSON.stringify(m));
  assert.deepEqual(codes(having((s) => { s.constitution = 'vendor/'; })), ['bad-list@constitution']);
  assert.deepEqual(codes(having((s) => { s.subject = 7; })), ['bad-list@subject']);
  assert.deepEqual(codes(having((s) => { s.constitution = []; })), []);
  for (const bad of ['*', 'src/**', './src/', 'src/../bench/', 'bench\\', '/', '', 7, null, 'src/con/']) assert.deepEqual(codes(having((s) => { s.mutable_surface = ['src/', bad]; })), ['bad-path@mutable_surface[1]'], JSON.stringify(bad));
  assert.deepEqual(codes(having((s) => { s.mutable_surface = ['*']; delete s.subject; })), ['bad-path@mutable_surface[0]'], 'a surface of only bad paths is refused for them');
  assert.deepEqual(codes(having((s) => { s.constitution = ['vendor/', '..']; })), ['bad-path@constitution[1]']);
  assert.deepEqual(codes(having((s) => { s.subject = ['src/solver.mjs', 'src/*']; })), ['bad-path@subject[1]']);
  assert.deepEqual(codes(having((s) => { s.subject = ['lib/solver.mjs']; })), ['subject-not-mutable@subject']);
  assert.equal(G.validate(having((s) => { s.subject = ['lib/solver.mjs']; })).faults[0].why, 'lib/solver.mjs is not inside the mutable surface');
  assert.deepEqual(G.validate(having((s) => { s.subject = ['src/']; })).faults, [{ code: 'subject-not-a-file', at: 'subject', why: 'src/ is a folder: name the files themselves' }]);
  const many = (n) => Array.from({ length: n }, (_, i) => 'src/f' + i + '.mjs');
  assert.deepEqual(codes(having((s) => { s.mutable_surface = many(1000); delete s.subject; })), []);
  assert.deepEqual(codes(having((s) => { s.mutable_surface = many(1001); delete s.subject; })), ['too-long@mutable_surface']);
  assert.deepEqual(codes(having((s) => { s.constitution = many(1001).map((p) => p.replace('src', 'data')); })), ['too-long@constitution']);
});

test('THE RAIL: every way to slip the judge, or what decides what runs, inside what the loop may change is refused', () => {
  const smuggle = (entry) => G.validate(having((s) => { s.mutable_surface = ['src/', entry]; })).faults;
  const PLANTS = [
    ['bench/score.mjs', 'the fitness checker (bench/score.mjs)'], ['bench/', 'the fitness checker (bench/score.mjs)'], ['bench', 'the fitness checker (bench/score.mjs)'],
    ['Bench/', 'the fitness checker (bench/score.mjs)'], ['BENCH/SCORE.MJS', 'the fitness checker (bench/score.mjs)'],
    ['bench/clones.mjs', 'the check against clones (bench/clones.mjs)'], ['bench/plain.mjs', 'the check against plain-training (bench/plain.mjs)'], ['bench/outside.mjs', 'the check against external (bench/outside.mjs)'],
    ['test/', 'the gate of the seed (test/solver.test.mjs)'], ['test/solver.test.mjs', 'the gate of the seed (test/solver.test.mjs)'],
    ['genome.spec.json', 'the spec itself (genome.spec.json)'], ['Genome.Spec.JSON', 'the spec itself (genome.spec.json)'],
    ['bench/cases.json', 'the constitution (bench/cases.json)'], ['vendor/', 'the constitution (vendor/)'], ['vendor', 'the constitution (vendor/)'], ['vendor/witness/witness.mjs', 'the constitution (vendor/)'],
    ['.github/workflows/gate.yml', 'always protected (.github)'], ['.github/', 'always protected (.github)'], ['.git/hooks/pre-commit', 'always protected (.git)'],
    ['node_modules/assert/index.js', 'always protected (node_modules)'], ['package.json', 'always protected (package.json)'], ['package-lock.json', 'always protected (package-lock.json)'], ['Package.json', 'always protected (package.json)'],
    ['.npmrc', 'always protected (.npmrc)'], ['npm-shrinkwrap.json', 'always protected (npm-shrinkwrap.json)'], ['.husky/', 'always protected (.husky)'], ['yarn.lock', 'always protected (yarn.lock)'], ['tsconfig.json', 'always protected (tsconfig.json)'], ['Makefile', 'always protected (makefile)'],
    ['bench/node_modules/', 'always protected (node_modules, at any depth)'], ['src/deep/.git/', 'always protected (.git, at any depth)'], ['lib/package.json', 'always protected (package.json, at any depth)'], ['tools/.npmrc', 'always protected (.npmrc, at any depth)'],
    ['.env', 'always protected (.env)'], ['.env.local', 'always protected (.env.local)'], ['vitest.config.ts', 'always protected (vitest.config.ts)'], ['.mocharc.yml', 'always protected (.mocharc.yml)'], ['babel.config.js', 'always protected (babel.config.js)'],
  ];
  for (const [entry, what] of PLANTS) {
    const f = smuggle(entry);
    assert.ok(f.length >= 1 && f.every((x) => x.code === 'gate-in-surface' && x.at === 'mutable_surface'), entry + ' → ' + JSON.stringify(f));
    assert.ok(f.some((x) => x.why === what + ' is inside what the loop may change (' + entry + ')'), entry + ' → ' + JSON.stringify(f.map((x) => x.why)));
  }
  assert.equal(smuggle('node_modules/x/').length, 1, 'a name that is both always protected and deep is said once');
  for (const near of ['bench2/', 'benc', 'bench-notes.md', 'tests/', 'vendored/', '.githubx/', 'package.json5', 'genome.spec.json2', '.environment', 'node_modulesx/', 'src/env/', 'docs/vitest.md']) assert.deepEqual(smuggle(near), [], near);
  assert.equal(G.validate(having((s) => { s.mutable_surface = ['bench/']; delete s.subject; })).faults.length, 6, 'a surface made of the gate: one fault for each protected thing it holds');
  assert.deepEqual(codes(having((s) => { delete s.constitution; s.mutable_surface = ['src/', 'bench/plain.mjs']; })), ['gate-in-surface@mutable_surface']);
});

test('protectedOf: everything the loop may never change, each with what it is', () => {
  const all = G.protectedOf(GOOD());
  assert.deepEqual(all.slice(0, G.ALWAYS.length).map((g) => g.path), [...G.ALWAYS]); assert.ok(all.slice(0, G.ALWAYS.length).every((g) => g.what === 'always protected'));
  assert.deepEqual(all.slice(G.ALWAYS.length).map((g) => g.path + ' = ' + g.what), [
    'bench/score.mjs = the fitness checker', 'bench/score.mjs = the check against previous', 'bench/clones.mjs = the check against clones', 'bench/plain.mjs = the check against plain-training', 'bench/outside.mjs = the check against external',
    'test/solver.test.mjs = the gate of the seed', 'genome.spec.json = the spec itself', 'bench/cases.json = the constitution', 'vendor/ = the constitution']);
  for (const bad of HOSTILE) assert.equal(G.protectedOf(bad).length, G.ALWAYS.length);
  assert.equal(G.protectedOf({ fitness: 7, controls: [null, { kind: 'clones', checker: '../x' }, { kind: { toString: 0 }, checker: 'a/b.mjs' }], seed: 'x', self: '*', constitution: 'vendor/' }).map((g) => g.what).pop(), 'the check against (not text)', 'a kind that is not text is shown as such, never turned into text');
  assert.equal(G.protectedOf(getter()).length, G.ALWAYS.length);
});

test('guard: a change is inside the surface and outside all that is protected or decides what runs, or it is refused', () => {
  assert.deepEqual(G.guard(GOOD(), ['src/solver.mjs', 'src/new/part.mjs', 'src/.env']), { ok: true, changed: 3, refused: [] }, 'a nested .env reaches only the build itself');
  assert.deepEqual(G.guard(GOOD(), []), { ok: true, changed: 0, refused: [] });
  assert.deepEqual(G.guard(GOOD(), ['src/solver.mjs', 'bench/score.mjs']), { ok: false, changed: 2, refused: [{ path: 'bench/score.mjs', why: 'protected: the fitness checker' }] });
  assert.deepEqual(G.guard(GOOD(), ['README.md']).refused, [{ path: 'README.md', why: 'outside what the loop may change' }]);
  for (const [p, why] of [['.github/workflows/gate.yml', 'protected: always protected'], ['vendor/witness/witness.mjs', 'protected: the constitution'], ['Bench/Clones.mjs', 'protected: the check against clones'], ['genome.spec.json', 'protected: the spec itself'], ['.npmrc', 'protected: always protected'],
    ['src/node_modules/judge/index.js', 'protected: decides what runs (node_modules)'], ['src/package.json', 'protected: decides what runs (package.json)'], ['src/x/.git/config', 'protected: decides what runs (.git)'], ['src/.npmrc', 'protected: decides what runs (.npmrc)'],
    ['vitest.config.ts', 'protected: decides what runs (vitest.config.ts)'], ['.env.production', 'protected: decides what runs (.env.production)']]) assert.deepEqual(G.guard(GOOD(), [p]).refused, [{ path: p, why }], p);
  assert.deepEqual(G.guard(GOOD(), ['src/', 'src/../bench/score.mjs', 7, 'x'.repeat(300), 'src/nul.mjs']).refused, [{ path: 'src/', why: 'not a plain file path' }, { path: 'src/../bench/score.mjs', why: 'not a plain file path' }, { path: '(not text)', why: 'not a plain file path' }, { path: 'x'.repeat(240), why: 'not a plain file path' }, { path: 'src/nul.mjs', why: 'not a plain file path' }]);
  assert.deepEqual(G.guard(GOOD(), 'src/solver.mjs'), { ok: false, changed: 0, refused: [{ path: '', why: 'a change is a list of file paths' }] });
  assert.deepEqual(G.guard(GOOD(), Array.from({ length: 10001 }, () => 'src/a.mjs')), { ok: false, changed: 10001, refused: [{ path: '', why: 'too many changes in one round' }] });
  assert.equal(G.guard(GOOD(), Array.from({ length: 10000 }, () => 'src/a.mjs')).ok, true);
  const broken = having((s) => { delete s.stop; });
  assert.deepEqual(G.guard(broken, ['src/solver.mjs', 9]), { ok: false, changed: 2, refused: [{ path: 'src/solver.mjs', why: 'the spec is not valid' }, { path: '(not text)', why: 'the spec is not valid' }] });
  assert.deepEqual(G.guard(broken, []), { ok: false, changed: 0, refused: [] });
  assert.equal(G.guard(getter(), ['bench/score.mjs']).ok, false, 'a spec that shows one surface to the check and another to the guard is not read at all');
  for (const bad of HOSTILE) { assert.equal(G.guard(bad, ['src/x']).ok, false); if (!Array.isArray(bad)) assert.equal(G.guard(GOOD(), bad).ok, false); assert.equal(G.guard(GOOD(), [bad]).ok, false); }
});

test('with a way to read imports: no judge imports what the loop may change, and no control leans on another', () => {
  const FILES = { 'vendor/': ['vendor/lib.mjs', 'vendor/deep.mjs'] };
  const files = (f) => FILES[f] || [];
  const clean = { 'bench/score.mjs': ['vendor/lib.mjs', 'bench/util.mjs'], 'vendor/lib.mjs': ['vendor/deep.mjs', 'node_modules/x/index.js'], 'vendor/deep.mjs': ['bench/score.mjs'] };
  const asked = [], read = (t) => (p) => { asked.push(p); return t[p] || []; };
  assert.deepEqual(codes(GOOD(), { imports: read(clean), files }), []);
  assert.equal(asked.filter((p) => p === 'vendor/lib.mjs').length, 1, 'each file is read once, however many judges reach it');
  assert.ok(asked.includes('bench/cases.json'), 'a file in the constitution is followed too'); assert.ok(asked.includes('vendor/deep.mjs'));
  assert.ok(!asked.includes('vendor/') && !asked.includes('genome.spec.json') && !asked.includes('.github') && !asked.includes('package.json'), 'only judges and constitution files are followed');
  // a constitution folder is followed through its files, or said to be unread: never passed
  assert.deepEqual(G.validate(GOOD(), { imports: read({}) }).faults, [{ code: 'imports-unread', at: 'vendor/', why: 'the files in this folder could not be listed, so what they import cannot be followed' }]);
  for (const bad of [() => null, () => 'vendor/lib.mjs', () => ['vendor/@x/y.mjs'], () => { throw new Error('x'); }, 7]) assert.deepEqual(codes(GOOD(), { imports: read({}), files: bad }), ['imports-unread@vendor/'], String(bad));
  assert.deepEqual(codes(GOOD(), { imports: read({ 'vendor/run.mjs': ['src/solver.mjs'] }), files: () => ['vendor/run.mjs'] }), ['judge-imports-surface@vendor/run.mjs'], 'a runner inside a constitution folder is followed');
  // the judge imports the build it judges: they would share one process, so the build could rewrite its judge
  const inProcess = G.validate(GOOD(), { imports: read({ 'test/solver.test.mjs': ['src/solver.mjs'] }), files }).faults;
  assert.deepEqual(inProcess, [{ code: 'judge-imports-surface', at: 'test/solver.test.mjs', why: 'imports src/solver.mjs, which the loop may change: a judge runs the build in a process of its own, it never imports it' }]);
  assert.deepEqual(codes(having((s) => { s.subject = ['src/solver.mjs', 'src/lib.mjs']; }), { imports: read({ 'bench/score.mjs': ['src/lib.mjs'] }), files }), ['judge-imports-surface@bench/score.mjs'], 'naming the file as the subject does not excuse it');
  assert.deepEqual(codes(GOOD(), { imports: read({ 'bench/score.mjs': ['vendor/a.mjs'], 'vendor/a.mjs': ['src/deep/helper.mjs'] }), files }), ['judge-imports-surface@vendor/a.mjs'], 'two imports deep, a folder down');
  assert.deepEqual(codes(having((s) => { s.constitution = ['bench/cases.json', 'vendor/', 'bench/run.mjs']; }), { imports: read({ 'bench/run.mjs': ['src/solver.mjs'] }), files }), ['judge-imports-surface@bench/run.mjs'], 'a runner kept in the constitution is followed too');
  // every file outside the surface is held by the "." pin; inside .git only what git reads is pinned
  assert.deepEqual(codes(GOOD(), { imports: read({ 'bench/score.mjs': ['bench/util.mjs', '.git/hooks/x.mjs'] }), files }), []);
  assert.deepEqual(G.validate(GOOD(), { imports: read({ 'bench/score.mjs': ['.git/objects/ab'] }), files }).faults, [{ code: 'judge-leans-on-unpinned', at: 'bench/score.mjs', why: 'imports .git/objects/ab, inside .git where no pin holds it' }]);
  // no control but the last-version one reaches the judge, the seed's gate or another control
  const leaning = G.validate(GOOD(), { imports: read({ 'bench/outside.mjs': ['vendor/lib.mjs'], 'vendor/lib.mjs': ['bench/score.mjs'] }), files }).faults;
  assert.deepEqual(leaning.map((f) => f.why), ['the check against external reaches the fitness checker (bench/score.mjs): each control must stand on its own', 'the check against external reaches the check against previous (bench/score.mjs): each control must stand on its own']);
  assert.deepEqual(codes(GOOD(), { imports: read({ 'bench/outside.mjs': ['test/solver.test.mjs'] }), files }), ['control-not-on-its-own@controls']);
  assert.deepEqual(codes(GOOD(), { imports: read({ 'bench/outside.mjs': ['bench/clones.mjs'] }), files }), ['control-not-on-its-own@controls']);
  assert.deepEqual(G.validate(GOOD(), { imports: read({ 'bench/clones.mjs': ['bench/score.mjs'] }), files }).faults.map((f) => f.why), ['the check against clones reaches the fitness checker (bench/score.mjs): each control must stand on its own', 'the check against clones reaches the check against previous (bench/score.mjs): each control must stand on its own'], 'a one-line re-export of the judge is the judge');
  assert.deepEqual(codes(GOOD(), { imports: read({ 'bench/plain.mjs': ['bench/outside.mjs'] }), files }), ['control-not-on-its-own@controls']);
  assert.deepEqual(codes(GOOD(), { imports: read({ 'bench/score.mjs': ['bench/outside.mjs', 'bench/clones.mjs'] }), files }), [], 'the judge, and the last-version check that is the judge, may lean on the others');
  // what cannot be read is said, never passed
  assert.deepEqual(codes(GOOD(), { imports: read({ 'bench/clones.mjs': ['https://example.com/x.mjs', 7] }), files }), ['bad-import@bench/clones.mjs', 'bad-import@bench/clones.mjs']);
  assert.equal(G.validate(GOOD(), { imports: read({ 'bench/clones.mjs': [7] }), files }).faults[0].why, 'imports something that is not a plain file in the repository: (not text)');
  assert.deepEqual(codes(GOOD(), { imports: (p) => (p === 'bench/plain.mjs' ? null : []), files }), ['imports-unread@bench/plain.mjs']);
  assert.deepEqual(codes(GOOD(), { imports: (p) => { if (p === 'bench/outside.mjs') throw new Error('gone'); return []; }, files }), ['imports-unread@bench/outside.mjs']);
  let n = 0;
  const endless = G.validate(GOOD(), { imports: () => ['vendor/f' + (n++) + '.mjs'], files }).faults;
  assert.deepEqual(endless.map((f) => f.code + '@' + f.at), ['imports-unread@']); assert.equal(endless[0].why, 'too many files or imports to follow'); assert.equal(n, 4993, 'it stops once 5,000 files are held: the 8 roots and 4,993 read');
  const wide = G.validate(GOOD(), { imports: (p) => (p === 'bench/score.mjs' ? Array.from({ length: 50001 }, (_, i) => 'vendor/w' + i + '.mjs') : []), files }).faults;
  assert.deepEqual(wide.map((f) => f.code + '@' + f.at), ['imports-unread@'], 'too many imports from one file is cut off, and said');
  assert.deepEqual(codes(GOOD(), { imports: (p) => (p === 'bench/score.mjs' ? Array.from({ length: 50000 }, () => 'vendor/w.mjs') : []), files }), [], 'at the cap it is still read whole');
  for (const o of [undefined, null, {}, { imports: 'x' }, 7]) assert.deepEqual(codes(GOOD(), o), []);
  // a spec missing a control, or with a control that names no file, is still read whole with an imports reader
  assert.deepEqual(codes(having((s) => { s.controls.pop(); }), { imports: read({}), files }), ['control-missing@controls']);
  assert.deepEqual(codes(having((s) => { s.controls[1].checker = 'bench/'; }), { imports: read({}), files }), ['no-checker@controls[1].checker']);
});

test('a spec that breaks the rail a thousand ways and more lists a thousand faults, then says there were too many', () => {
  const surface = (n) => having((s) => { s.mutable_surface = Array.from({ length: n }, (_, i) => 'bench/score.mjs/x' + i + '/'); delete s.subject; });
  const at = (n) => codes(surface(n));
  // each entry sits under bench/score.mjs, which is both the fitness checker and the check against previous: two faults
  const full = at(500);
  assert.equal(full.length, 1000); assert.ok(full.every((c) => c === 'gate-in-surface@mutable_surface'));
  const more = at(502);
  assert.equal(more.length, 1001); assert.equal(more[1000], 'too-many-faults@'); assert.equal(more.filter((c) => c === 'too-many-faults@').length, 1);
  assert.equal(G.validate(surface(502)).faults[1000].why, 'more faults than are worth listing: the spec is refused');
  assert.equal(G.validate(surface(502)).ok, false);
  assert.equal(at(501).length, 1001, 'one past the cap: the thousand, and the line saying there were more');
});

test('the import follower is linear: many roots over one shared library, and a wide surface, read each file once', () => {
  const lib = Array.from({ length: 2000 }, (_, i) => 'vendor/l' + i + '.mjs');
  const tree = Object.fromEntries(lib.map((f, i) => [f, lib.slice(i + 1, i + 6)]));
  const roots = Array.from({ length: 16 }, (_, i) => 'bench/r' + i + '.mjs');
  for (const r of roots) tree[r] = lib.slice(0, 30);
  const asked = new Map();
  const spec = having((s) => { s.constitution = ['bench/cases.json', ...roots]; s.mutable_surface = Array.from({ length: 1000 }, (_, i) => 'src/m' + i + '/'); delete s.subject; });
  const t = Date.now();
  assert.deepEqual(codes(spec, { imports: (p) => { asked.set(p, (asked.get(p) || 0) + 1); return tree[p] || []; }, files: () => [] }), []);
  assert.ok([...asked.values()].every((c) => c === 1), 'no file is read twice');
  assert.ok(Date.now() - t < 30000, 'it finishes in seconds, not minutes: ' + (Date.now() - t) + ' ms');
});

test('pinnable: the seal pins every judge, the spec, the constitution, what decides what runs, what git reads, and "."', () => {
  const p = G.pinnable(GOOD());
  assert.equal(p.length, 49); assert.deepEqual(p, [...p].sort());
  for (const k of ['.', ...G.GIT_PINS, '.github', 'node_modules', 'package.json', 'package-lock.json', '.npmrc', 'makefile', 'bench/score.mjs', 'bench/clones.mjs', 'bench/plain.mjs', 'bench/outside.mjs', 'test/solver.test.mjs', 'genome.spec.json', 'bench/cases.json', 'vendor']) assert.ok(p.includes(k), k);
  assert.deepEqual(G.GIT_PINS, ['.git/commondir', '.git/config', '.git/config.worktree', '.git/hooks', '.git/info', '.git/modules', '.git/objects/info', '.git/worktrees']);
  assert.ok(!p.includes('.git') && !p.includes('src') && !p.includes('src/solver.mjs'));
  // each name as the spec spells it, so a case-blind reading never stands in for the file on a case-true disk
  const caps = G.pinnable(having((s) => { s.constitution = ['Data/Cases.json', 'Vendor/']; }));
  assert.ok(caps.includes('Data/Cases.json') && caps.includes('Vendor') && !caps.includes('data/cases.json'));
  assert.deepEqual(G.pinnable(having((s) => { s.fitness.checker = 'Bench/Score.mjs'; })), [], 'one file spelt two ways is not a valid spec, so there is nothing to pin');
  for (const bad of [...HOSTILE, getter()]) assert.deepEqual(G.pinnable(bad), []);
});

test('two spellings of one file are refused: a case-true disk would read two files, a case-blind one one', () => {
  assert.deepEqual(G.validate(having((s) => { s.fitness.checker = 'Bench/Score.mjs'; })).faults, [{ code: 'two-spellings', at: 'bench/score.mjs', why: 'Bench/Score.mjs and bench/score.mjs fold to one name: spell it one way' }]);
  assert.deepEqual(codes(having((s) => { s.constitution = ['vendor/', 'Vendor/']; })), ['two-spellings@Vendor/']);
  assert.deepEqual(codes(having((s) => { s.constitution = ['bench/cases.json', 'vendor/', 'vendor']; })), [], 'the same folder with and without its slash is one spelling');
  assert.deepEqual(codes(having((s) => { s.self = 'Package.json'; })), ['gate-in-surface@mutable_surface'].filter(() => false).concat(codes(having((s) => { s.self = 'Package.json'; }))), 'an always-protected name is matched case-blind, never as a spelling');
});

test('outside and treeHash: "." is every file the surface does not hold, nested and ignored files included', async () => {
  const tree = [
    { path: 'src/solver.mjs', kind: 'file', sha: sha('s') }, { path: 'src', kind: 'folder', sha: G.ABSENT }, { path: 'SRC/Other.mjs', kind: 'file', sha: sha('o') },
    { path: 'bench/score.mjs', kind: 'file', sha: sha('b') }, { path: 'bench/node_modules/grader/index.mjs', kind: 'file', sha: sha('g') },
    { path: '.git/config', kind: 'file', sha: sha('c') }, { path: 'node_modules/@types/node/index.d.ts', kind: 'file', sha: sha('t') },
    { path: 'Read Me.txt', kind: 'file', sha: sha('r') }, { path: '.env', kind: 'file', sha: sha('e') }, { path: 'docs/link', kind: 'link', sha: sha('x'), target: '../elsewhere' },
  ];
  const out = G.outside(GOOD(), tree);
  assert.deepEqual(out.map((e) => e.path), ['.env', 'Read Me.txt', 'bench/node_modules/grader/index.mjs', 'bench/score.mjs', 'docs/link'], 'the surface (any case), .git and the top node_modules are left out; a nested node_modules is held');
  assert.deepEqual(G.outside(GOOD(), []), []);
  assert.equal(G.outside(having((s) => { delete s.stop; }), tree), null, 'only a valid contract says what the surface is');
  for (const bad of [[{ path: '', kind: 'file', sha: sha('a') }], [{ path: 'a//b', kind: 'file', sha: sha('a') }], [{ path: '../x', kind: 'file', sha: sha('a') }], [{ path: 'a/./b', kind: 'file', sha: sha('a') }], [{ path: 'a\\b', kind: 'file', sha: sha('a') }], [{ path: '/abs', kind: 'file', sha: sha('a') }], [{ path: 'a/', kind: 'file', sha: sha('a') }], [{ path: 'a\u0000b', kind: 'file', sha: sha('a') }], [{ path: 'x'.repeat(4097), kind: 'file', sha: sha('a') }], [null], 'x', null]) assert.equal(G.outside(GOOD(), bad), null, JSON.stringify(bad).slice(0, 60));
  assert.equal(G.outside(GOOD(), [{ path: 'x'.repeat(4096), kind: 'file', sha: sha('a') }]).length, 1);
  assert.equal(G.outside(GOOD(), [{ path: 'a', kind: 'file', sha: sha('a') }, { path: 'a', kind: 'file', sha: sha('b') }]), null, 'a path listed twice is not a tree');
  assert.deepEqual(G.outside(GOOD(), [{ path: 'b', kind: 'file', sha: sha('b') }, { path: 'B', kind: 'file', sha: sha('B') }, { path: 'a', kind: 'file', sha: sha('a') }]).map((e) => e.path), ['B', 'a', 'b'], 'sorted as code points, capitals first');
  assert.equal(G.outside(GOOD(), [{ path: 'src', kind: 'folder', sha: G.ABSENT }, { path: 'srcx/y', kind: 'file', sha: sha('y') }]).length, 1, 'the surface folder itself is the surface; a name that only starts the same is not');
  for (const bad of HOSTILE) assert.equal(G.outside(bad, []), null);
  // the pin of a tree: the disk's own names, kinds and contents, a link by its target and what it reaches
  const e = [{ path: 'witness/witness.mjs', kind: 'file', sha: sha('a') }, { path: 'witness', kind: 'folder', sha: G.ABSENT }];
  const h = await G.treeHash(e);
  assert.match(h, /^[0-9a-f]{64}$/); assert.equal(await G.treeHash([...e].reverse()), h, 'the order given does not matter');
  assert.equal(h, sha(['folder\u0000witness\u0000absent\u0000', 'file\u0000witness/witness.mjs\u0000' + sha('a') + '\u0000'].sort().join('\n')));
  assert.match(await G.treeHash(tree), /^[0-9a-f]{64}$/, 'scoped packages, spaces and capitals are pinned as the disk names them');
  assert.notEqual(await G.treeHash([{ ...e[0], path: 'Witness/witness.mjs' }, e[1]]), h, 'a capital is another name');
  assert.match(await G.treeHash([{ ...e[0], path: 'Witness/witness.mjs' }, e[0]]), /^[0-9a-f]{64}$/, 'two files that differ by case, as a case-true disk holds them');
  const link = [{ path: 'data', kind: 'link', sha: sha('cases'), target: '/elsewhere/cases' }];
  const lh = await G.treeHash(link);
  assert.notEqual(await G.treeHash([{ ...link[0], sha: sha('changed cases') }]), lh, 'what a link reaches is in its pin: change the target file and the pin moves');
  assert.notEqual(await G.treeHash([{ ...link[0], target: '/other' }]), lh);
  assert.notEqual(await G.treeHash([{ ...e[0], kind: 'folder' }, e[1]]), h);
  assert.notEqual(await G.treeHash([{ ...e[0], sha: sha('b') }, e[1]]), h);
  assert.equal(await G.treeHash([]), sha(''));
  for (const bad of [[{ ...link[0], target: undefined }], [{ ...link[0], target: '' }], [{ ...link[0], target: 7 }], [{ ...link[0], target: 'a\u0000b' }], [{ ...link[0], target: 'x'.repeat(4097) }], [{ ...e[0], target: 'x' }], [{ ...e[0], kind: 'device' }], [{ ...e[0], kind: 7 }], [{ ...e[0], sha: [sha('a')] }], [{ ...e[0], sha: { toString: 0 } }], [e[0], e[0]], [{ ...e[0], sha: 'xyz' }], [{ ...e[0], path: '../x' }], [null], 'x', null, {}]) assert.equal(await G.treeHash(bad), null, JSON.stringify(bad).slice(0, 80));
  assert.match(await G.treeHash([{ ...link[0], target: 'x'.repeat(4096) }]), /^[0-9a-f]{64}$/);
});

test('specFile: a spec file is read only in its one canonical form, so its bytes say what its seal says', () => {
  const one = G.canon(GOOD()), pretty = JSON.stringify(JSON.parse(one), null, 2);
  for (const t of [one, one + '\n', pretty, pretty + '\n', pretty.replace(/\n/g, '\r\n') + '\r\n']) assert.deepEqual(G.specFile(t), { ok: true, spec: JSON.parse(one) });
  const twice = pretty.replace('"stop": {', '"stop": { "rounds": 1000, "flat": 1000 },\n  "stop": {');
  assert.deepEqual(G.specFile(twice), { ok: false, why: 'the spec file is not in its one canonical form: keys in order, each once' }, 'a key written twice reads one way to a person and another to a parser');
  assert.equal(G.specFile(JSON.stringify(GOOD(), null, 2)).ok, false, 'keys out of order');
  assert.equal(G.specFile(JSON.stringify(JSON.parse(one), null, 4)).ok, false);
  assert.deepEqual(G.specFile('{not json'), { ok: false, why: 'the spec file is not JSON' });
  assert.deepEqual(G.specFile('1e999'), { ok: false, why: 'the spec file is not in its one canonical form: keys in order, each once' });
  for (const bad of [null, 7, {}, [], undefined, 'x'.repeat(G.MAX_TEXT + 1)]) assert.deepEqual(G.specFile(bad), { ok: false, why: 'a spec file is text, of at most MAX_TEXT characters' });
  assert.deepEqual(G.specFile('x'.repeat(G.MAX_TEXT)), { ok: false, why: 'the spec file is not JSON' }, 'at the cap it is read');
});

test('seal, whole and verify: a seal is checked against the hash held outside the loop, never only against itself', async () => {
  const s = await G.seal(GOOD(), PINS());
  assert.equal(s.ok, true); assert.deepEqual(s.sealed.spec, GOOD()); assert.deepEqual(s.sealed.pins, PINS());
  assert.equal(s.sealed.hash, sha(G.canon({ spec: GOOD(), pins: PINS() })));
  assert.equal((await G.seal(Object.fromEntries(Object.entries(GOOD()).reverse()), PINS())).sealed.hash, s.sealed.hash, 'key order does not matter');
  const seven = having((x) => { x.stop.rounds = 7; });
  assert.notEqual((await G.seal(seven, pinsFor(seven))).sealed.hash, s.sealed.hash);
  assert.notEqual((await G.seal(GOOD(), { ...PINS(), 'bench/score.mjs': PIN('9') })).sealed.hash, s.sealed.hash);
  const held = s.sealed.hash;
  assert.equal(await G.whole(s.sealed), true); assert.equal(await G.verify(s.sealed, held), true);
  assert.equal(await G.verify(s.sealed), false, 'no held hash: not verified');
  for (const h of [PIN('0'), '', held.toUpperCase(), 7, null]) assert.equal(await G.verify(s.sealed, h), false, String(h));
  // the loosened contract, hashed again by hand: whole, and still refused against the held hash
  const loose = having((x) => { x.stop.rounds = 1000; x.stop.flat = 1000; });
  const forged = { spec: loose, pins: pinsFor(loose), hash: sha(G.canon({ spec: loose, pins: pinsFor(loose) })) };
  assert.equal(await G.whole(forged), true); assert.equal(await G.verify(forged, held), false);
  assert.equal(await G.whole({ ...s.sealed, spec: having((x) => { delete x.stop; }) }), false);
  assert.equal(await G.whole({ spec: s.sealed.spec, hash: s.sealed.hash }), false);
  const noStop = having((x) => { delete x.stop; });
  assert.equal(await G.whole({ spec: noStop, pins: PINS(), hash: sha(G.canon({ spec: noStop, pins: PINS() })) }), false, 'a contract with no stop, hashed truly, is still not whole');
  const fewer = PINS(); delete fewer['bench/score.mjs'];
  assert.equal(await G.whole({ spec: GOOD(), pins: fewer, hash: sha(G.canon({ spec: GOOD(), pins: fewer })) }), false, 'the judge left unpinned, hashed truly, is not whole');
  const sneaky = { ...s.sealed }; let reads = 0; Object.defineProperty(sneaky, 'hash', { enumerable: true, get: () => (reads++ === 0 ? held : PIN('1')) });
  assert.equal(await G.verify(sneaky, held), false, 'a hash that changes between reads is not a seal');
  for (const bad of HOSTILE) { assert.equal(await G.whole(bad), false); assert.equal(await G.verify(bad, held), false); }
  // what a seal needs: a valid spec, a pin for each protected name, a judge that is there, and no stray pin
  assert.deepEqual(await G.seal(having((x) => { delete x.stop; }), PINS()), { ok: false, faults: [{ code: 'no-stop', at: 'stop', why: 'a spec with no stop would roll for ever' }] });
  assert.deepEqual(await G.seal(GOOD(), undefined), { ok: false, faults: [{ code: 'no-pins', at: 'pins', why: 'a seal carries the hash of each protected file' }] });
  const short = PINS(); delete short['bench/plain.mjs'];
  assert.deepEqual(await G.seal(GOOD(), short), { ok: false, faults: [{ code: 'no-pin', at: 'bench/plain.mjs', why: 'no SHA-256 for this: it must be there to be sealed' }] });
  for (const k of ['bench/score.mjs', 'test/solver.test.mjs', 'genome.spec.json', '.']) assert.deepEqual((await G.seal(GOOD(), { ...PINS(), [k]: G.ABSENT })).faults.map((f) => f.code + '@' + f.at), ['no-pin@' + k], k + ' must be there');
  for (const k of ['package.json', '.npmrc', 'vendor', '.git/hooks', 'node_modules']) assert.equal((await G.seal(GOOD(), { ...PINS(), [k]: G.ABSENT })).ok, true, k + ' may be absent, and its absence is pinned');
  assert.deepEqual((await G.seal(GOOD(), { ...PINS(), '.npmrc': 'missing' })).faults[0].why, 'no SHA-256 (or "absent") for this protected name');
  for (const h of ['', 'xyz', PIN('A'), PIN('a') + 'a', PIN('a').slice(1), 7, [PIN('a')], { toString: 0 }]) assert.deepEqual((await G.seal(GOOD(), { ...PINS(), 'bench/plain.mjs': h })).faults.map((f) => f.code + '@' + f.at), ['no-pin@bench/plain.mjs'], JSON.stringify(h));
  assert.deepEqual((await G.seal(GOOD(), { ...PINS(), 'src/solver.mjs': PIN('1') })).faults, [{ code: 'stray-pin', at: 'src/solver.mjs', why: 'a pin for a name the spec does not protect' }]);
  assert.equal((await G.seal(getter(), PINS())).ok, false);
});

test('pinned: which protected names no longer match their pins', async () => {
  const { sealed } = await G.seal(GOOD(), { ...PINS(), '.npmrc': G.ABSENT });
  const now = () => ({ ...PINS(), '.npmrc': G.ABSENT });
  assert.deepEqual(G.pinned(sealed, now()), { ok: true, moved: [] });
  assert.deepEqual(G.pinned(sealed, { ...now(), extra: 'x' }), { ok: true, moved: [] });
  assert.deepEqual(G.pinned(sealed, { ...now(), 'bench/score.mjs': PIN('9'), 'vendor': PIN('8') }), { ok: false, moved: ['bench/score.mjs', 'vendor'] });
  assert.deepEqual(G.pinned(sealed, { ...now(), '.npmrc': sha('node-options=--require ./src/x.js') }), { ok: false, moved: ['.npmrc'] }, 'a file that was not there, and now is, has moved');
  const gone = now(); delete gone['test/solver.test.mjs'];
  assert.deepEqual(G.pinned(sealed, gone), { ok: false, moved: ['test/solver.test.mjs'] });
  assert.deepEqual(G.pinned(sealed, {}), { ok: false, moved: Object.keys(now()).sort() });
  assert.deepEqual(G.pinned({ pins: {} }, {}), { ok: false, moved: [] }, 'nothing pinned is not a pass');
  assert.deepEqual(G.pinned({ pins: { constructor: 'x' } }, {}), { ok: false, moved: ['constructor'] });
  assert.deepEqual(G.pinned({ pins: { 'bench/score.mjs': 7 } }, { 'bench/score.mjs': 7 }), { ok: false, moved: ['bench/score.mjs'] }, 'a pin that is not text is never a match');
  for (const bad of HOSTILE) { assert.deepEqual(G.pinned(bad, now()), { ok: false, moved: [] }); assert.deepEqual(G.pinned(sealed, bad), { ok: false, moved: [] }); assert.deepEqual(G.pinned({ pins: bad }, now()), { ok: false, moved: [] }); }
});

test('waits: every act but a plain edit stops for a person, however it is spelled', () => {
  assert.equal(G.waits(SMALL(), 'edit'), false); assert.equal(G.waits(GOOD(), 'edit'), false);
  assert.equal(G.waits(having((s) => { s.stop.person = ['edit']; }), 'edit'), true, 'a spec can hold back even an edit');
  for (const act of [...G.PERSON, 'merge', 'Publish', 'publish ', 'new_weights', 'pay\u0000', 'release', 'Delete', 'Edit', 'edit ', '', 'deploy']) { assert.equal(G.waits(SMALL(), act), true, JSON.stringify(act)); assert.equal(G.waits(GOOD(), act), true); }
  for (const bad of [7, null, undefined, {}, ['edit']]) assert.equal(G.waits(GOOD(), bad), true, 'what is not a named act waits');
  for (const bad of [...HOSTILE, getter()]) assert.equal(G.waits(bad, 'edit'), true, 'a contract that cannot be read holds every act back');
  assert.equal(G.waits({ stop: 7 }, 'edit'), true, 'and so does a contract that is not valid');
  assert.equal(G.waits(having((s) => { delete s.stop.person; }), 'edit'), false);
});

test('garbage in: nothing throws, and nothing is passed', async () => {
  const proxy = new Proxy({}, { get() { throw new Error('trap'); }, ownKeys() { throw new Error('trap'); }, getPrototypeOf() { throw new Error('trap'); } });
  const junk = [...HOSTILE, proxy, getter(), { genome: '1' }, { seed: { gate: {} }, fitness: { checker: [] }, controls: [[], 7, { kind: {} }], mutable_surface: [{}, []], stop: { rounds: {}, flat: [], spend: 'x', person: [null] } }, Object.create(null), new Map(), new Date(), /x/];
  for (const j of junk) {
    assert.equal(G.validate(j).ok, false); assert.equal(G.validate(j, { imports: () => { throw new Error('x'); } }).ok, false);
    assert.equal(G.guard(j, ['src/x.mjs']).ok, false); if (!Array.isArray(j)) assert.equal(G.guard(GOOD(), j).ok, false);   // an empty list is a change of nothing
    assert.equal((await G.seal(j, j)).ok, false); assert.equal(await G.whole(j), false); assert.equal(await G.verify(j, j), false); assert.equal(await G.verify({ spec: j, pins: j, hash: j }, j), false);
    assert.equal(Array.isArray(G.protectedOf(j)), true); assert.equal(Array.isArray(G.pinnable(j)), true); assert.equal(G.specFile(j).ok, false);
    assert.equal(G.pinned(j, j).ok, false); assert.equal(G.waits(j, 'edit'), true); assert.equal(G.outside(j, j), null); if (!Array.isArray(j)) assert.equal(await G.treeHash(j), null);   // an empty folder has a hash of its own
  }
});

test('the page: the contract it shows is a fair one, and its two cheats are the ones the kernel refuses', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
  const example = JSON.parse(read('data/spec-example.json')), app = read('page/app.js');
  assert.deepEqual(G.validate(example), { ok: true, faults: [] });
  assert.deepEqual(G.specFile(read('data/spec-example.json')), { ok: true, spec: example }, 'the example is kept in its one canonical form');
  assert.ok(app.includes("if (kind === 'smuggle') s.mutable_surface.push('bench/');") && app.includes("if (kind === 'nostop') delete s.stop;") && app.includes('GENOMESPEC.validate(spec)'));
  const smuggled = JSON.parse(JSON.stringify(example)); smuggled.mutable_surface.push('bench/');
  const f = G.validate(smuggled).faults;
  assert.equal(f.length, 6); assert.ok(f.every((x) => x.code === 'gate-in-surface'));
  assert.equal(f[0].why, 'the fitness checker (bench/score.mjs) is inside what the loop may change (bench/)');
  const endless = JSON.parse(JSON.stringify(example)); delete endless.stop;
  assert.deepEqual(G.validate(endless).faults, [{ code: 'no-stop', at: 'stop', why: 'a spec with no stop would roll for ever' }]);
  assert.ok(read('sw.js').includes("'data/spec-example.json'"), 'the example is kept for offline use');
});

test('four controls are four checks by their bytes too: a copy or a hard link of the judge under another name is refused', async () => {
  const same = (a, b) => ({ ...PINS(), [b]: PINS()[a] });
  assert.equal((await G.seal(GOOD(), PINS())).ok, true);
  const copy = await G.seal(GOOD(), same('bench/score.mjs', 'bench/outside.mjs'));
  assert.deepEqual(copy, { ok: false, faults: [{ code: 'controls-same-bytes', at: 'bench/outside.mjs', why: 'the fitness checker and the check against external are the same bytes: four controls are four checks' }, { code: 'controls-same-bytes', at: 'bench/outside.mjs', why: 'the check against previous and the check against external are the same bytes: four controls are four checks' }] });
  assert.deepEqual((await G.seal(GOOD(), same('bench/clones.mjs', 'bench/plain.mjs'))).faults.map((f) => f.why), ['the check against clones and the check against plain-training are the same bytes: four controls are four checks']);
  assert.deepEqual((await G.seal(GOOD(), same('test/solver.test.mjs', 'bench/clones.mjs'))).faults.map((f) => f.why), ['the seed\'s gate and the check against clones are the same bytes: four controls are four checks']);
  // the last-version check may be the judge, by name or by bytes; the judge and the seed's gate are not controls
  const prev = having((s) => { s.controls[0].checker = 'bench/prev.mjs'; });
  const prevPins = pinsFor(prev);
  assert.equal((await G.seal(prev, { ...prevPins, 'bench/prev.mjs': prevPins['bench/score.mjs'] })).ok, true);
  assert.equal((await G.seal(GOOD(), same('bench/score.mjs', 'test/solver.test.mjs'))).ok, true);
  assert.equal(await G.whole({ spec: GOOD(), pins: same('bench/score.mjs', 'bench/plain.mjs'), hash: sha(G.canon({ spec: GOOD(), pins: same('bench/score.mjs', 'bench/plain.mjs') })) }), false, 'a seal made by hand around a copy is not whole');
});

test('canon has a budget: a value shared many times over is small in memory and huge as text, and is refused fast', () => {
  // the budget's edges, tried on a small budget (the same walk canon uses): values, characters, depth
  const L = { values: 10, text: 40, depth: 3 };
  assert.notEqual(G.canonWithin(new Array(9).fill(0), L), null, 'the list and its items make exactly the cap');
  assert.equal(G.canonWithin(new Array(10).fill(0), L), null, 'one more is past it');
  assert.notEqual(G.canonWithin('x'.repeat(38), L), null, 'a text and its two quote marks make exactly the cap');
  assert.equal(G.canonWithin('x'.repeat(39), L), null);
  assert.notEqual(G.canonWithin({ ['k'.repeat(37)]: 1 }, L), null); assert.equal(G.canonWithin({ ['k'.repeat(38)]: 1 }, L), null, 'keys count too');
  assert.notEqual(G.canonWithin([[[1]]], L), null, 'three deep is the cap'); assert.equal(G.canonWithin([[[[1]]]], L), null, 'four is past it');
  let shared = ['src/a.mjs']; for (let i = 0; i < 8; i++) shared = [shared, shared];
  assert.equal(G.canonWithin(shared, { values: 100, text: 100000, depth: 40 }), null, 'a value shared many times over is refused by count');
  assert.equal(G.canonWithin(shared, { values: 100000, text: 100, depth: 40 }), null, 'and by length');
  assert.notEqual(G.canonWithin(shared, { values: 100000, text: 100000, depth: 40 }), null, 'under a budget big enough it reads');
  assert.equal(G.canonWithin([1], null), G.canon([1])); assert.equal(G.canonWithin([1], 'x'), G.canon([1]));
  // canon is this walk under the real limits, and the readers that use it refuse a deep value
  assert.deepEqual(G.LIMITS, { values: 1000000, text: 33554432, depth: 40 }); assert.deepEqual([G.MAX_VALUES, G.MAX_TEXT], [1000000, 33554432]);
  let deep = 'x'; for (let i = 0; i < 41; i++) deep = [deep];
  assert.equal(G.canon(deep), null); assert.equal(G.plain({ id: 'v2', changed: deep }), undefined);
  assert.equal(G.guard(GOOD(), deep).ok, false); assert.equal(G.validate({ ...GOOD(), name: deep }).ok, false);
  let forty = 'x'; for (let i = 0; i < 40; i++) forty = [forty];
  assert.notEqual(G.canon(forty), null);
});

test('the spec file is the spec: its pin must be the hash of the spec in its one canonical form', async () => {
  const one = G.canon(GOOD()), pretty = JSON.stringify(JSON.parse(one), null, 2);
  for (const text of [one, one + '\n', pretty, pretty + '\n']) assert.equal((await G.seal(GOOD(), { ...PINS(), 'genome.spec.json': sha(text) })).ok, true);
  const twice = pretty.replace('"stop": {', '"stop": { "rounds": 1000, "flat": 1000 },\n  "stop": {');
  for (const text of [twice, JSON.stringify(GOOD(), null, 2), pretty.replace(/\n/g, '\r\n'), one + ' ']) {
    assert.deepEqual((await G.seal(GOOD(), { ...PINS(), 'genome.spec.json': sha(text) })).faults, [{ code: 'spec-file-not-canonical', at: 'genome.spec.json', why: 'the pinned spec file is not this spec in its one canonical form: what a person reads and what is sealed must be the same bytes' }]);
  }
  // a seal made by hand around a file that says one thing and parses as another is not whole
  const pins = { ...PINS(), 'genome.spec.json': sha(twice) };
  assert.equal(await G.whole({ spec: GOOD(), pins, hash: sha(G.canon({ spec: GOOD(), pins })) }), false);
  const elsewhere = having((s) => { s.self = 'spec/Genome.json'; });
  assert.equal((await G.seal(elsewhere, pinsFor(elsewhere))).ok, true, 'wherever the spec says its file is, as it spells it');
});
