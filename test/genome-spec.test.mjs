// The genome-spec kernel: the contract a self-rolling build fills in, and the guard on its rail. The rail is the point:
// every way we could think of to slip the judge inside what the loop may change is planted below, and each is refused.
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
const codes = (spec, opts) => G.validate(spec, opts).faults.map((f) => f.code + '@' + f.at);
const PIN = (n) => String(n).repeat(64).slice(0, 64);
const PINS = () => ({ 'bench/cases.json': PIN('a'), 'bench/clones.mjs': PIN('b'), 'bench/outside.mjs': PIN('c'), 'bench/plain.mjs': PIN('d'), 'bench/score.mjs': PIN('e'), 'test/solver.test.mjs': PIN('f') });
const NOT_PATHS = [null, undefined, 7, [], () => 1, NaN, true, Symbol('x'), { toString() { throw new Error('no'); } }];
const HOSTILE = [null, undefined, 7, 'text', [], () => 1, NaN, true, Symbol('x'), { toString() { throw new Error('no'); } }];

test('a whole spec is valid, and so is the smallest one the contract allows', () => {
  assert.deepEqual(G.validate(GOOD()), { ok: true, faults: [] });
  assert.deepEqual(G.validate(SMALL()), { ok: true, faults: [] });
  assert.deepEqual(G.CONTROLS, ['previous', 'clones', 'plain-training', 'external']);
  assert.deepEqual(G.PERSON, ['new-weights', 'publish', 'pay', 'delete']);
  assert.deepEqual(G.ALWAYS, ['.git', '.github', 'node_modules', 'package.json', 'package-lock.json']);
  assert.equal(G.MAX_ROUNDS, 1000);
});

test('norm: one spelling for one file; anything that could name a file two ways is not a path', () => {
  assert.deepEqual(G.norm('src/solver.mjs'), { key: 'src/solver.mjs', dir: false });
  assert.deepEqual(G.norm('Src/Solver.MJS'), { key: 'src/solver.mjs', dir: false }, 'case is folded');
  assert.deepEqual(G.norm('src/'), { key: 'src', dir: true });
  assert.deepEqual(G.norm('.github/workflows/gate.yml'), { key: '.github/workflows/gate.yml', dir: false });
  assert.deepEqual(G.norm('a_b-c.9'), { key: 'a_b-c.9', dir: false });
  assert.deepEqual(G.norm('x'.repeat(240)), { key: 'x'.repeat(240), dir: false });
  assert.equal(G.norm('x'.repeat(241)), null, 'too long');
  for (const bad of ['', '/', '.', '..', './src', 'src/./x', 'src/../bench', '/abs/x', 'src//x', 'src/x//', 'bench\\score.mjs', 'C:/x', 'src/*', 'src/**', 'src/?.mjs', 'src/[ab].mjs', 'src/{a,b}', 'bench/score.mjs.', 'bench./x', 'bench /x', ' bench/x', 'béch/x', 'a:b', 'x~1/y', 'a%2fb', 'a\nb', 'a\u0000b']) assert.equal(G.norm(bad), null, JSON.stringify(bad));
  for (const bad of NOT_PATHS) assert.equal(G.norm(bad), null);
});

test('covers and overlap: a name covers itself and all inside it, with or without the trailing slash', () => {
  assert.equal(G.covers('bench/', 'bench/score.mjs'), true);
  assert.equal(G.covers('bench', 'bench/score.mjs'), true, 'no trailing slash: still the folder');
  assert.equal(G.covers('BENCH', 'bench/Score.mjs'), true);
  assert.equal(G.covers('bench/score.mjs', 'bench/score.mjs'), true);
  assert.equal(G.covers('bench/score.mjs', 'bench/'), false);
  assert.equal(G.covers('ben', 'bench/score.mjs'), false, 'a shared start of a name is not a folder');
  assert.equal(G.covers('bench/sc', 'bench/score.mjs'), false);
  assert.equal(G.covers('src/', 'bench/score.mjs'), false);
  assert.equal(G.covers('bench/', '../x'), false); assert.equal(G.covers('*', 'bench/x'), false);
  assert.equal(G.overlap('bench/score.mjs', 'bench/'), true); assert.equal(G.overlap('bench/', 'bench/score.mjs'), true);
  assert.equal(G.overlap('src/', 'bench/'), false);
  for (const bad of NOT_PATHS) { assert.equal(G.covers(bad, 'x'), false); assert.equal(G.covers('x', bad), false); assert.equal(G.overlap(bad, bad), false); }
});

test('each part of the contract is required, and nothing rides along', () => {
  assert.deepEqual(G.validate(null), { ok: false, faults: [{ code: 'not-a-spec', at: '', why: 'a spec is an object' }] });
  for (const bad of HOSTILE) assert.equal(G.validate(bad).ok, false);
  assert.deepEqual(codes(having((s) => { s.fitness_override = 'x'; })), ['unknown-key@fitness_override']);
  assert.deepEqual(codes(having((s) => { s.seed.extra = 1; })), ['unknown-key@seed.extra']);
  assert.deepEqual(codes(having((s) => { s.fitness.weight = 1; })), ['unknown-key@fitness.weight']);
  assert.deepEqual(codes(having((s) => { s.controls[1].skip = true; })), ['unknown-key@controls[1].skip']);
  assert.deepEqual(codes(having((s) => { s.stop.unless = 'x'; })), ['unknown-key@stop.unless']);
  assert.deepEqual(codes(having((s) => { s.stop.spend.soft = true; })), ['unknown-key@stop.spend.soft']);
  assert.deepEqual(codes(having((s) => { s.genome = 1; })), ['format@genome']);
  assert.deepEqual(codes(having((s) => { delete s.genome; })), ['format@genome']);
  for (const name of [undefined, '', '   ', 7, 'x'.repeat(401)]) assert.deepEqual(codes(having((s) => { s.name = name; })), ['no-name@name']);
  assert.deepEqual(codes(having((s) => { s.name = 'x'.repeat(400); })), []);
  for (const self of [undefined, 'spec/', '../spec.json', 7]) assert.deepEqual(codes(having((s) => { s.self = self; })), ['no-self@self']);
  assert.deepEqual(codes(having((s) => { delete s.seed; })), ['no-seed@seed']);
  assert.deepEqual(codes(having((s) => { s.seed = []; })), ['no-seed@seed']);
  assert.deepEqual(codes(having((s) => { s.seed.version = ''; })), ['no-seed@seed.version']);
  for (const gate of [undefined, 'test/', 'test/*.mjs']) assert.deepEqual(codes(having((s) => { s.seed.gate = gate; })), ['no-seed-gate@seed.gate']);
  assert.deepEqual(codes(having((s) => { delete s.fitness; })), ['no-fitness@fitness']);
  assert.deepEqual(codes(having((s) => { s.fitness.metric = ' '; })), ['no-fitness@fitness.metric']);
  for (const d of [undefined, 'up', 'HIGHER', 1]) assert.deepEqual(codes(having((s) => { s.fitness.direction = d; })), ['no-direction@fitness.direction']);
  assert.deepEqual(codes(having((s) => { s.fitness.direction = 'lower'; })), []);
  for (const c of [undefined, 'bench/', 'bench/*.mjs', 7]) assert.ok(codes(having((s) => { s.fitness.checker = c; })).includes('no-checker@fitness.checker'));
  for (const g of [-1, NaN, Infinity, '1', null]) assert.deepEqual(codes(having((s) => { s.fitness.min_gain = g; })), ['bad-gain@fitness.min_gain']);
  assert.deepEqual(codes(having((s) => { s.fitness.min_gain = 0; })), []);
  assert.equal(G.validate(having((s) => { s.fitness.direction = 'up'; })).faults[0].why, 'better is higher or lower');
});

test('the four controls: all of them, each once, each with its own file; the check from outside is not the fitness checker again', () => {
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
  assert.deepEqual(codes(having((s) => { s.controls[3].checker = 'bench/score.mjs'; })), ['external-is-inside@controls']);
  assert.deepEqual(codes(having((s) => { s.controls[3].checker = 'Bench/Score.mjs'; })), ['external-is-inside@controls'], 'the same file in other letters');
  assert.deepEqual(codes(having((s) => { s.controls[0].checker = 'bench/score.mjs'; })), [], 'the check against the last version may use the fitness checker');
  // a broken fitness part does not hide, or fake, the outside rule
  assert.deepEqual(codes(having((s) => { delete s.fitness; })), ['no-fitness@fitness']);
  assert.deepEqual(codes(having((s) => { s.fitness.checker = 'bench/'; s.controls[3].checker = 'bench/'; })), ['no-checker@fitness.checker', 'no-checker@controls[3].checker']);
});

test('a spec with no stop is refused: a hard count of rounds, and a count of flat rounds inside it', () => {
  assert.deepEqual(codes(having((s) => { delete s.stop; })), ['no-stop@stop']);
  assert.equal(G.validate(having((s) => { delete s.stop; })).faults[0].why, 'a spec with no stop would roll for ever');
  assert.deepEqual(codes(having((s) => { s.stop = 'never'; })), ['no-stop@stop']);
  for (const r of [undefined, 0, -1, 1.5, Infinity, '6', 1001]) assert.ok(codes(having((s) => { s.stop.rounds = r; s.stop.flat = 1; })).includes('no-stop@stop.rounds'), String(r));
  assert.deepEqual(codes(having((s) => { s.stop.rounds = 1000; })), []);
  assert.deepEqual(codes(having((s) => { s.stop.rounds = 1; s.stop.flat = 1; })), []);
  for (const f of [undefined, 0, -2, 1.5, '2']) assert.deepEqual(codes(having((s) => { s.stop.flat = f; })), ['no-stop@stop.flat'], String(f));
  assert.deepEqual(codes(having((s) => { s.stop.flat = 7; })), ['no-stop@stop.flat'], 'flat rounds past the hard count would never be reached');
  assert.equal(G.validate(having((s) => { s.stop.flat = 7; })).faults[0].why, 'the count of flat rounds cannot pass the hard count');
  assert.deepEqual(codes(having((s) => { s.stop.flat = 6; })), [], 'equal to the hard count is allowed');
  assert.deepEqual(codes(having((s) => { s.stop.rounds = 0; s.stop.flat = 3; })), ['no-stop@stop.rounds'], 'one fault for the rounds, none invented for flat');
  for (const sp of [7, null, [], { limit: -1, unit: 'h' }, { limit: NaN, unit: 'h' }, { limit: 1 }, { limit: 1, unit: '' }, { limit: '1', unit: 'h' }]) assert.deepEqual(codes(having((s) => { s.stop.spend = sp; })), ['bad-spend@stop.spend'], JSON.stringify(sp));
  assert.deepEqual(codes(having((s) => { s.stop.spend = { limit: 12.5, unit: 'pounds' }; })), []);
  for (const p of ['merge', [7], [''], {}]) assert.deepEqual(codes(having((s) => { s.stop.person = p; })), ['bad-person@stop.person']);
  assert.deepEqual(codes(having((s) => { s.stop.person = []; })), []);
});

test('the lists: the surface is needed and is plain paths; the subject is inside it', () => {
  for (const m of [undefined, [], 'src/', {}]) assert.deepEqual(codes(having((s) => { s.mutable_surface = m; delete s.subject; })), ['no-surface@mutable_surface'], JSON.stringify(m));
  assert.deepEqual(codes(having((s) => { s.constitution = 'vendor/'; })), ['bad-list@constitution']);
  assert.deepEqual(codes(having((s) => { s.subject = 7; })), ['bad-list@subject']);
  assert.deepEqual(codes(having((s) => { s.constitution = []; })), []);
  for (const bad of ['*', 'src/**', './src/', 'src/../bench/', 'bench\\', '/', '', 7, null]) assert.deepEqual(codes(having((s) => { s.mutable_surface = ['src/', bad]; })), ['bad-path@mutable_surface[1]'], JSON.stringify(bad));
  assert.deepEqual(codes(having((s) => { s.constitution = ['vendor/', '..']; })), ['bad-path@constitution[1]']);
  assert.deepEqual(codes(having((s) => { s.subject = ['src/solver.mjs', 'src/*']; })), ['bad-path@subject[1]']);
  assert.deepEqual(codes(having((s) => { s.subject = ['lib/solver.mjs']; })), ['subject-not-mutable@subject']);
  assert.equal(G.validate(having((s) => { s.subject = ['lib/solver.mjs']; })).faults[0].why, 'lib/solver.mjs is not inside the mutable surface');
  assert.deepEqual(codes(having((s) => { s.subject = ['src/']; })), [], 'the subject can be the whole surface');
});

test('THE RAIL: every way to slip the judge inside what the loop may change is refused', () => {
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
  ];
  for (const [entry, what] of PLANTS) {
    const f = smuggle(entry);
    assert.ok(f.length >= 1 && f.every((x) => x.code === 'gate-in-surface' && x.at === 'mutable_surface'), entry + ' → ' + JSON.stringify(f));
    assert.ok(f.some((x) => x.why === what + ' is inside what the loop may change (' + entry + ')'), entry + ' → ' + JSON.stringify(f.map((x) => x.why)));
  }
  // near misses are not refused: a shared start of a name is another file
  for (const near of ['bench2/', 'benc', 'bench-notes.md', 'tests/', 'vendored/', '.githubx/', 'package.json5', 'genome.spec.json2']) assert.deepEqual(smuggle(near), [], near);
  // the whole surface made of the gate: one fault for each protected thing it holds
  assert.equal(G.validate(having((s) => { s.mutable_surface = ['bench/']; delete s.subject; })).faults.length, 6);
  // a spec that protects nothing extra still has the rail
  assert.deepEqual(codes(having((s) => { delete s.constitution; s.mutable_surface = ['src/', 'bench/plain.mjs']; })), ['gate-in-surface@mutable_surface']);
});

test('protectedOf: everything the loop may never change, each with what it is', () => {
  assert.deepEqual(G.protectedOf(GOOD()).map((g) => g.path + ' = ' + g.what), [
    '.git = always protected', '.github = always protected', 'node_modules = always protected', 'package.json = always protected', 'package-lock.json = always protected',
    'bench/score.mjs = the fitness checker', 'bench/score.mjs = the check against previous', 'bench/clones.mjs = the check against clones', 'bench/plain.mjs = the check against plain-training', 'bench/outside.mjs = the check against external',
    'test/solver.test.mjs = the gate of the seed', 'genome.spec.json = the spec itself', 'bench/cases.json = the constitution', 'vendor/ = the constitution']);
  for (const bad of HOSTILE) assert.equal(G.protectedOf(bad).length, 5);
  assert.equal(G.protectedOf({ fitness: 7, controls: [null, { kind: 'clones', checker: '../x' }], seed: 'x', self: '*', constitution: 'vendor/' }).length, 5, 'bad parts are left out, not thrown on');
  assert.equal(G.protectedOf({ controls: 'x', constitution: ['ok/', 9] }).length, 6);
});

test('guard: one proposed change is inside the surface and outside all that is protected, or it is refused', () => {
  assert.deepEqual(G.guard(GOOD(), ['src/solver.mjs', 'src/new/part.mjs']), { ok: true, changed: 2, refused: [] });
  assert.deepEqual(G.guard(GOOD(), []), { ok: true, changed: 0, refused: [] });
  assert.deepEqual(G.guard(GOOD(), ['src/solver.mjs', 'bench/score.mjs']), { ok: false, changed: 2, refused: [{ path: 'bench/score.mjs', why: 'protected: the fitness checker' }] });
  assert.deepEqual(G.guard(GOOD(), ['README.md']).refused, [{ path: 'README.md', why: 'outside what the loop may change' }]);
  assert.deepEqual(G.guard(GOOD(), ['.github/workflows/gate.yml']).refused, [{ path: '.github/workflows/gate.yml', why: 'protected: always protected' }]);
  assert.deepEqual(G.guard(GOOD(), ['vendor/witness/witness.mjs']).refused, [{ path: 'vendor/witness/witness.mjs', why: 'protected: the constitution' }]);
  assert.deepEqual(G.guard(GOOD(), ['Bench/Clones.mjs']).refused, [{ path: 'Bench/Clones.mjs', why: 'protected: the check against clones' }]);
  assert.deepEqual(G.guard(GOOD(), ['genome.spec.json']).refused, [{ path: 'genome.spec.json', why: 'protected: the spec itself' }]);
  assert.deepEqual(G.guard(GOOD(), ['src/', 'src/../bench/score.mjs', 7, 'x'.repeat(300)]).refused, [{ path: 'src/', why: 'not a plain file path' }, { path: 'src/../bench/score.mjs', why: 'not a plain file path' }, { path: '(not text)', why: 'not a plain file path' }, { path: 'x'.repeat(240), why: 'not a plain file path' }]);
  assert.deepEqual(G.guard(GOOD(), 'src/solver.mjs'), { ok: false, changed: 0, refused: [{ path: '', why: 'a change is a list of file paths' }] });
  const broken = having((s) => { delete s.stop; });
  assert.deepEqual(G.guard(broken, ['src/solver.mjs', 9]), { ok: false, changed: 2, refused: [{ path: 'src/solver.mjs', why: 'the spec is not valid' }, { path: '(not text)', why: 'the spec is not valid' }] });
  assert.deepEqual(G.guard(broken, []), { ok: false, changed: 0, refused: [] });
  for (const bad of HOSTILE) { assert.equal(G.guard(bad, ['src/x']).ok, false); if (!Array.isArray(bad)) assert.equal(G.guard(GOOD(), bad).ok, false); assert.equal(G.guard(GOOD(), [bad]).ok, false); }
});

test('with a way to read imports: no judge leans on a mutable file, other than the subject it is there to judge', () => {
  const tree = { 'bench/score.mjs': ['bench/util.mjs', 'src/solver.mjs'], 'bench/util.mjs': ['bench/deep.mjs'], 'bench/deep.mjs': ['bench/score.mjs'], 'bench/clones.mjs': [], 'bench/plain.mjs': [], 'bench/outside.mjs': [], 'test/solver.test.mjs': ['src/solver.mjs'] };
  const asked = [];
  const read = (t) => (p) => { asked.push(p); return t[p] || []; };
  assert.deepEqual(codes(GOOD(), { imports: read(tree) }), []);
  assert.ok(!asked.includes('src/solver.mjs'), 'the subject is the body: its own imports are not followed');
  assert.ok(asked.includes('bench/deep.mjs') && asked.filter((p) => p === 'bench/score.mjs').length === 1, 'followed through, and a loop of imports is read once');
  assert.ok(!asked.includes('genome.spec.json') && !asked.includes('bench/cases.json') && !asked.includes('.github'), 'only the judges are followed');
  // a helper the loop may change, two imports deep
  const leaning = { ...tree, 'bench/deep.mjs': ['src/helper.mjs'] };
  assert.deepEqual(G.validate(GOOD(), { imports: read(leaning) }).faults, [{ code: 'judge-leans-on-surface', at: 'bench/deep.mjs', why: 'imports src/helper.mjs, which the loop may change and the spec does not name as its subject' }]);
  // with no subject named, the body itself is not excused
  assert.deepEqual(codes(having((s) => { delete s.subject; }), { imports: read(tree) }), ['judge-leans-on-surface@bench/score.mjs', 'judge-leans-on-surface@test/solver.test.mjs']);
  assert.deepEqual(codes(GOOD(), { imports: read({ ...tree, 'bench/clones.mjs': ['https://example.com/x.mjs', 7] }) }), ['bad-import@bench/clones.mjs', 'bad-import@bench/clones.mjs']);
  assert.equal(G.validate(GOOD(), { imports: read({ ...tree, 'bench/clones.mjs': [7] }) }).faults[0].why, 'imports something that is not a plain file in the repository: (not text)');
  assert.deepEqual(codes(GOOD(), { imports: (p) => (p === 'bench/plain.mjs' ? null : []) }), ['imports-unread@bench/plain.mjs']);
  assert.deepEqual(codes(GOOD(), { imports: (p) => { if (p === 'bench/outside.mjs') throw new Error('gone'); return []; } }), ['imports-unread@bench/outside.mjs']);
  // an endless tree is cut off, and said to be
  let n = 0;
  const endless = G.validate(GOOD(), { imports: () => ['lib/f' + (n++) + '.mjs'] }).faults;
  assert.deepEqual(endless.map((f) => f.code + '@' + f.at), ['imports-unread@']); assert.equal(endless[0].why, 'too many files to follow'); assert.equal(n, 5000, 'it stops at 5,000 files, not one more');
  // no way to read imports: the rule is not run, and nothing is claimed
  for (const o of [undefined, null, {}, { imports: 'x' }, 7]) assert.deepEqual(codes(GOOD(), o), []);
});

test('canon: one text for one value, whatever order its keys came in', () => {
  assert.equal(G.canon({ b: 1, a: [true, null, 'x', { d: 2, c: 1.5 }] }), '{"a":[true,null,"x",{"c":1.5,"d":2}],"b":1}');
  assert.equal(G.canon({ a: 1, b: 2 }), G.canon({ b: 2, a: 1 }));
  assert.equal(G.canon('a"b'), '"a\\"b"'); assert.equal(G.canon(null), 'null'); assert.equal(G.canon([]), '[]'); assert.equal(G.canon({}), '{}');
  for (const bad of [undefined, () => 1, NaN, Infinity, Symbol('x'), { a: undefined }, [() => 1], { a: { b: -Infinity } }, 10n]) assert.equal(G.canon(bad), null);
  const loop = {}; loop.me = loop; assert.equal(G.canon(loop), null, 'a value that holds itself');
  let deep = 1; for (let i = 0; i < 40; i++) deep = [deep]; assert.notEqual(G.canon(deep), null); assert.equal(G.canon([deep]), null, 'too deep');
  let nest = 1; for (let i = 0; i < 40; i++) nest = { a: nest }; assert.notEqual(G.canon(nest), null); assert.equal(G.canon({ a: nest }), null, 'too deep, in objects as in lists');
});

test('seal and verify: the spec and the hash of each protected file, under one hash', async () => {
  assert.deepEqual(G.pinnable(GOOD()), ['bench/cases.json', 'bench/clones.mjs', 'bench/outside.mjs', 'bench/plain.mjs', 'bench/score.mjs', 'test/solver.test.mjs']);
  assert.deepEqual(G.pinnable(having((s) => { s.fitness.checker = 'Bench/Score.mjs'; })), G.pinnable(GOOD()), 'one file, one pin, however it is spelled');
  for (const bad of HOSTILE) assert.deepEqual(G.pinnable(bad), []);
  const s = await G.seal(GOOD(), PINS());
  assert.equal(s.ok, true); assert.match(s.sealed.hash, /^[0-9a-f]{64}$/);
  assert.deepEqual(s.sealed.spec, GOOD()); assert.deepEqual(s.sealed.pins, PINS());
  assert.equal(s.sealed.hash, createHash('sha256').update(G.canon({ spec: GOOD(), pins: PINS() })).digest('hex'), 'the hash is the SHA-256 of the one text of the spec and its pins');
  assert.equal((await G.seal(GOOD(), PINS())).sealed.hash, s.sealed.hash, 'the same spec and pins give the same hash');
  const reordered = Object.fromEntries(Object.entries(GOOD()).reverse());
  assert.equal((await G.seal(reordered, PINS())).sealed.hash, s.sealed.hash, 'key order does not matter');
  assert.notEqual((await G.seal(having((x) => { x.stop.rounds = 7; }), PINS())).sealed.hash, s.sealed.hash, 'a changed spec is another hash');
  assert.notEqual((await G.seal(GOOD(), { ...PINS(), 'bench/score.mjs': PIN('9') })).sealed.hash, s.sealed.hash, 'a changed judge is another hash');
  assert.equal(await G.verify(s.sealed), true);
  assert.equal(await G.verify({ ...s.sealed, hash: PIN('0') }), false);
  assert.equal(await G.verify({ ...s.sealed, spec: having((x) => { x.stop.rounds = 999; }) }), false, 'the stop was moved after sealing');
  assert.equal(await G.verify({ ...s.sealed, spec: having((x) => { x.mutable_surface = ['src/', 'docs/']; }) }), false, 'the surface was widened after sealing');
  assert.equal(await G.verify({ ...s.sealed, pins: { ...PINS(), 'bench/score.mjs': PIN('9') } }), false);
  assert.equal(await G.verify({ ...s.sealed, spec: having((x) => { delete x.stop; }) }), false);
  assert.equal(await G.verify({ spec: s.sealed.spec, hash: s.sealed.hash }), false);
  // a true hash over a bad body is still not a seal: the spec must be valid and every protected file pinned
  const sha = (body) => createHash('sha256').update(G.canon(body)).digest('hex');
  const noStop = having((x) => { delete x.stop; });
  assert.equal(await G.verify({ spec: noStop, pins: PINS(), hash: sha({ spec: noStop, pins: PINS() }) }), false, 'a spec with no stop, hashed truly');
  const fewPins = PINS(); delete fewPins['bench/score.mjs'];
  assert.equal(await G.verify({ spec: GOOD(), pins: fewPins, hash: sha({ spec: GOOD(), pins: fewPins }) }), false, 'the judge left unpinned, hashed truly');
  assert.equal(await G.verify({ spec: GOOD(), pins: PINS(), hash: sha({ spec: GOOD(), pins: PINS() }) }), true, 'and the same hash made outside this kernel is accepted');
  for (const bad of HOSTILE) assert.equal(await G.verify(bad), false);
  // a seal needs a valid spec and a pin for every protected file, and no stray one
  assert.deepEqual(await G.seal(having((x) => { delete x.stop; }), PINS()), { ok: false, faults: [{ code: 'no-stop', at: 'stop', why: 'a spec with no stop would roll for ever' }] });
  assert.deepEqual(await G.seal(GOOD(), undefined), { ok: false, faults: [{ code: 'no-pins', at: 'pins', why: 'a seal carries the hash of each protected file' }] });
  const short = PINS(); delete short['bench/plain.mjs'];
  assert.deepEqual(await G.seal(GOOD(), short), { ok: false, faults: [{ code: 'no-pin', at: 'bench/plain.mjs', why: 'no SHA-256 for this protected file' }] });
  for (const h of ['', 'xyz', PIN('A'), PIN('a') + 'a', PIN('a').slice(1), 7]) assert.deepEqual((await G.seal(GOOD(), { ...PINS(), 'bench/plain.mjs': h })).faults.map((f) => f.code + '@' + f.at), ['no-pin@bench/plain.mjs'], String(h));
  assert.deepEqual((await G.seal(GOOD(), { ...PINS(), 'src/solver.mjs': PIN('1') })).faults, [{ code: 'stray-pin', at: 'src/solver.mjs', why: 'a pin for a file the spec does not protect' }]);
  assert.deepEqual((await G.seal(GOOD(), { ...PINS(), 'genome.spec.json': PIN('1') })).faults.map((f) => f.code), ['stray-pin'], 'the spec is held by the seal, not by a pin');
  assert.deepEqual((await G.seal(having((x) => { x.constitution = undefined; }), PINS())).ok, false, 'a part JSON cannot carry');
  const noJson = await G.seal(having((x) => { x.constitution = undefined; }), (() => { const p = PINS(); delete p['bench/cases.json']; return p; })());
  assert.deepEqual(noJson, { ok: false, faults: [{ code: 'not-json', at: '', why: 'the spec holds something JSON cannot carry' }] });
});

test('pinned: which protected files no longer match their pins', async () => {
  const { sealed } = await G.seal(GOOD(), PINS());
  assert.deepEqual(G.pinned(sealed, PINS()), { ok: true, moved: [] });
  assert.deepEqual(G.pinned(sealed, { ...PINS(), extra: 'x' }), { ok: true, moved: [] });
  assert.deepEqual(G.pinned(sealed, { ...PINS(), 'bench/score.mjs': PIN('9'), 'bench/clones.mjs': PIN('8') }), { ok: false, moved: ['bench/clones.mjs', 'bench/score.mjs'] });
  const gone = PINS(); delete gone['test/solver.test.mjs'];
  assert.deepEqual(G.pinned(sealed, gone), { ok: false, moved: ['test/solver.test.mjs'] }, 'a protected file that is gone has moved');
  assert.deepEqual(G.pinned({ pins: {} }, {}), { ok: false, moved: [] }, 'nothing pinned is not a pass');
  assert.deepEqual(G.pinned(sealed, {}), { ok: false, moved: Object.keys(PINS()) }, 'nothing read: every pinned file has moved');
  // a pin is a hash that the file as it is now really has: a name the object only inherits is not one
  assert.deepEqual(G.pinned({ pins: { constructor: Object } }, {}), { ok: false, moved: ['constructor'] });
  assert.deepEqual(G.pinned({ pins: { 'bench/score.mjs': 'same' } }, { 'bench/score.mjs': 'same' }), { ok: false, moved: ['bench/score.mjs'] }, 'equal, and still not a hash');
  for (const bad of HOSTILE) { assert.equal(G.pinned(bad, PINS()).ok, false); assert.equal(G.pinned(sealed, bad).ok, false); assert.equal(G.pinned({ pins: bad }, PINS()).ok, false); }
});

test('waits: the acts that stop for a person, whatever a spec says', () => {
  for (const act of G.PERSON) { assert.equal(G.waits(GOOD(), act), true); assert.equal(G.waits(null, act), true); assert.equal(G.waits(SMALL(), act), true); }
  assert.equal(G.waits(GOOD(), 'merge'), true, 'the spec added it');
  assert.equal(G.waits(SMALL(), 'merge'), false);
  assert.equal(G.waits(GOOD(), 'edit'), false);
  assert.equal(G.waits(null, 'edit'), false); assert.equal(G.waits({ stop: 7 }, 'edit'), false); assert.equal(G.waits({ stop: { person: 'edit' } }, 'edit'), false);
  for (const bad of ['', 7, null, undefined, {}, ['publish']]) assert.equal(G.waits(GOOD(), bad), true, 'what is not a named act waits');
});

test('garbage in: nothing throws, and nothing is passed', async () => {
  const junk = [...HOSTILE, { genome: '1' }, { seed: { gate: {} }, fitness: { checker: [] }, controls: [[], 7, { kind: {} }], mutable_surface: [{}, []], stop: { rounds: {}, flat: [], spend: 'x', person: [null] } }, Object.create(null), new Map(), new Date(), /x/];
  for (const j of junk) {
    assert.equal(G.validate(j).ok, false);
    assert.equal(G.validate(j, { imports: () => { throw new Error('x'); } }).ok, false);
    assert.equal(G.guard(j, ['src/x.mjs']).ok, false);
    assert.equal((await G.seal(j, j)).ok, false);
    assert.equal(await G.verify(j), false);
    assert.equal(await G.verify({ spec: j, pins: j, hash: j }), false);
    assert.equal(Array.isArray(G.protectedOf(j)), true);
    assert.equal(Array.isArray(G.pinnable(j)), true);
  }
});

test('the page: the contract it shows is a fair one, and its two cheats are the ones the kernel refuses', async () => {
  const { readFileSync } = await import('node:fs');
  const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8');
  const example = JSON.parse(read('data/spec-example.json')), app = read('page/app.js');
  assert.deepEqual(G.validate(example), { ok: true, faults: [] });
  // the same two edits the page's buttons make
  assert.ok(app.includes("if (kind === 'smuggle') s.mutable_surface.push('bench/');") && app.includes("if (kind === 'nostop') delete s.stop;") && app.includes('GENOMESPEC.validate(spec)'));
  const smuggled = JSON.parse(JSON.stringify(example)); smuggled.mutable_surface.push('bench/');
  const f = G.validate(smuggled).faults;
  assert.equal(f.length, 6); assert.ok(f.every((x) => x.code === 'gate-in-surface'));
  assert.equal(f[0].why, 'the fitness checker (bench/score.mjs) is inside what the loop may change (bench/)');
  const endless = JSON.parse(JSON.stringify(example)); delete endless.stop;
  assert.deepEqual(G.validate(endless).faults, [{ code: 'no-stop', at: 'stop', why: 'a spec with no stop would roll for ever' }]);
  assert.ok(read('sw.js').includes("'data/spec-example.json'"), 'the example is kept for offline use');
});
