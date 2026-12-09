// light-store.test.mjs — the LIGHT store shim: the vendored LIGHT is exactly what SOURCE.json pins, every fixture round-trips
// byte for byte, old JSON still reads, garbage never throws, a write is atomic and verified. Gated by witness (every mutant killed).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, readdirSync, mkdirSync, existsSync, rmSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as L from '../vendor/light/light-store.mjs';
import { pack as vpack, unpack as vunpack } from '../vendor/light/vault.mjs';
import { dictIdOf } from '../vendor/light/packet.mjs';
import { findings } from '../scripts/light-dict-v2.mjs';

const here = (p) => new URL('../vendor/light/' + p, import.meta.url);
const sha = (b) => createHash('sha256').update(b).digest('hex');
const dir = () => mkdtempSync(join(tmpdir(), 'light-store-'));
const te = new TextEncoder(), td = new TextDecoder();
const DICT = L.loadDict(here('dict/v2.dict'));
const dictless = L.makeStore(null);

// fixtures: the shapes organs keep — nested records, unicode, empties, a growing log, binary
const rows = Array.from({ length: 300 }, (_, i) => ({ id: 'r' + i, at: '2026-12-09T0' + (i % 10) + ':00:00Z', ok: i % 3 !== 0, text: 'the build passed its gate ' + (i % 7), n: i * 1.5 }));
const FIXTURES = [
  ['empty object', {}], ['empty array', []], ['null', null], ['number', 0], ['string', 'x'], ['unicode', { t: 'Zażółć gęślą jaźń · 日本語 · 🙂', e: '\u0000\u001f"\\' }],
  ['nested', { a: { b: { c: [1, 2, { d: [] }] } }, k: 'v' }], ['records', rows], ['object of records', { v: 'store/1', rows, meta: { n: rows.length } }],
];
const isMagic = (b) => [...b.subarray(0, 4)].join() === '76,86,84,49' || (b[0] === 0x4c && b[1] === 0x56 && b[2] === 0x54 && b[3] === 0x31);
const bin = (n) => { const b = new Uint8Array(n); let x = 12345; for (let i = 0; i < n; i++) { x = (Math.imul(x, 1103515245) + 12345) >>> 0; b[i] = x >>> 24; } return b; };

test('the vendored LIGHT is byte for byte what SOURCE.json pins, and the shim is not part of it', () => {
  const src = JSON.parse(readFileSync(here('SOURCE.json'), 'utf8'));
  assert.equal(src.repo, 'sjgant80-hub/konomi-tongue');
  assert.match(src.commit, /^[0-9a-f]{40}$/);
  assert.deepEqual(Object.keys(src.files).sort(), ['codec.mjs', 'dict/v2.dict', 'packet.mjs', 'sha256.mjs', 'vault.mjs']);
  for (const [f, h] of Object.entries(src.files)) assert.equal(sha(readFileSync(here(f))), h, f + ' drifted from its pin');
  assert.match(readFileSync(here('NOTICE'), 'utf8'), /Thomas Frumkin/, 'the credit stays');
});

test('the public dictionary names no local model, tag, server, path, address or key', () => {
  const t = td.decode(DICT);
  assert.deepEqual(findings(t), [], 'the filter that made v2 finds nothing in it');
  assert.doesNotMatch(t, /qwen|llama|gemma|ollama|deepseek|nomic-embed|huihui|abliterat|C:[\\/]Users|\.si-didy|\.kar[\\/]|@gmail|@users\.noreply|ghp_|sk-[a-z]|BEGIN [A-Z ]*PRIVATE/i);
  assert.equal(L.loadDict(here('dict/v1.txt')), null, 'the withdrawn dictionary is not here');
  assert.ok(DICT.length > 100000 && DICT.length < 400000);
});

test('loadDict: the bytes when the file is there, null when it is not', () => {
  assert.ok(DICT instanceof Uint8Array && DICT.length > 100000);
  assert.equal(L.loadDict(here('dict/none.txt')), null);
  assert.equal(L.STORE_ID, dictIdOf(DICT));
  assert.notEqual(L.STORE_ID, 0);
});

test('same: equal bytes, and only equal bytes', () => {
  assert.equal(L.same(Uint8Array.of(1, 2, 3), Uint8Array.of(1, 2, 3)), true);
  assert.equal(L.same(Uint8Array.of(1, 2, 3), Uint8Array.of(1, 2, 4)), false, 'same length, one byte apart');
  assert.equal(L.same(Uint8Array.of(1, 2, 3), Uint8Array.of(1, 2)), false);
  assert.equal(L.same(new Uint8Array(0), new Uint8Array(0)), true);
});

test('LS1 pack and unpack: every fixture round-trips, as LIGHT, with the vault magic', () => {
  for (const [name, v] of FIXTURES) {
    const p = L.pack(v);
    assert.equal(p.ok, true, name);
    assert.deepEqual([...p.bytes.subarray(0, 4)], [0x4c, 0x56, 0x54, 0x31], name + ' is a LIGHT vault');
    const u = L.unpack(p.bytes);
    assert.equal(u.ok, true, name);
    assert.equal(u.format, 'light');
    assert.deepEqual(u.value, v, name);
    assert.deepEqual(dictless.unpack(dictless.pack(v).bytes).value, v, name + ' without a dictionary');
  }
  const big = L.pack(rows);
  assert.ok(big.bytes.length * 3 < JSON.stringify(rows).length, 'a thousand-line log is under a third of its JSON: ' + big.bytes.length);
});

test('LS1 packBytes and unpackBytes: arbitrary bytes come back byte for byte, empty and binary included', () => {
  for (const b of [new Uint8Array(0), Uint8Array.of(0), Uint8Array.of(0x4c, 0x56, 0x54), bin(1), bin(5000), te.encode('line\r\nline\n')]) {
    const p = L.packBytes(b);
    assert.equal(p.ok, true);
    const u = L.unpackBytes(p.bytes);
    assert.equal(u.ok, true);
    assert.equal(u.format, 'light');
    assert.deepEqual(u.bytes, b);
  }
  assert.deepEqual(L.packBytes('text'), { ok: false, why: 'not bytes' });
  assert.deepEqual(L.packBytes(null), { ok: false, why: 'not bytes' });
  assert.deepEqual(L.unpackBytes([1, 2]), { ok: false, why: 'not bytes' });
});

test('LS3 reads of old JSON still work: unpack, readStore, loadStore, readLines, loadJson', () => {
  const d = dir();
  for (const [name, v] of FIXTURES) {
    const f = join(d, name.replace(/ /g, '-') + '.json');
    writeFileSync(f, JSON.stringify(v, null, 1));
    const r = L.readStore(f, 'fb');
    assert.equal(r.ok, true, name);
    assert.equal(r.format, 'plain');
    assert.deepEqual(r.value, v, name);
    assert.deepEqual(L.loadStore(f, 'fb'), v);
    assert.deepEqual(L.loadJson(f), v);
    assert.deepEqual(L.unpack(readFileSync(f)), { ok: true, value: v, format: 'plain' });
  }
  const jl = join(d, 'log.jsonl');
  writeFileSync(jl, rows.map((r) => JSON.stringify(r)).join('\n') + '\n');
  const r = L.readLines(jl);
  assert.deepEqual([r.ok, r.bad, r.format], [true, 0, 'plain']);
  assert.deepEqual(r.value, rows);
  assert.deepEqual(L.unpackBytes(te.encode('anything at all')), { ok: true, bytes: te.encode('anything at all'), format: 'plain' });
  rmSync(d, { recursive: true });
});

test('writeStore then readStore: a file on disk, LIGHT inside, smaller, identical, and loadJson reads it too', () => {
  const d = dir(), f = join(d, 'a', 'b', 'store.json');
  for (const [name, v] of FIXTURES) {
    const w = L.writeStore(f, v);
    assert.equal(w.ok, true, name);
    assert.equal(w.in, JSON.stringify(v).length === te.encode(JSON.stringify(v)).length ? JSON.stringify(v).length : te.encode(JSON.stringify(v)).length, 'in counts the JSON bytes');
    assert.equal(w.out, readFileSync(f).length, 'out counts the file');
    const lightLen = L.pack(v).bytes.length, plainLen = te.encode(JSON.stringify(v)).length;
    assert.equal(w.format, lightLen < plainLen ? 'light' : 'plain', name + ': LIGHT only where it wins');
    assert.equal(isMagic(readFileSync(f)), w.format === 'light');
    const r = L.readStore(f, 'fb');
    assert.deepEqual([r.ok, r.format], [true, w.format]);
    assert.deepEqual(r.value, v, name);
    assert.deepEqual(L.loadStore(f, 'fb'), v);
    assert.deepEqual(L.loadJson(f), v);
  }
  assert.deepEqual(readdirSync(join(d, 'a', 'b')), ['store.json'], 'no temp file is left behind');
  rmSync(d, { recursive: true });
});

test('writeBytes and readBytes: byte for byte; an empty store is a store', () => {
  const d = dir(), f = join(d, 'x.bin');
  for (const b of [new Uint8Array(0), bin(3000), te.encode('{"a":1}'), te.encode(JSON.stringify(rows))]) {
    const w = L.writeBytes(f, b), want = L.packBytes(b).bytes.length < b.length ? 'light' : 'plain';
    assert.deepEqual(w, { ok: true, in: b.length, out: readFileSync(f).length, format: want });
    assert.deepEqual(L.readBytes(f), { ok: true, bytes: b, format: want });
  }
  assert.equal(L.writeBytes(f, te.encode(JSON.stringify(rows))).format, 'light', 'a log of records is smaller in LIGHT, so it is LIGHT');
  assert.equal(L.writeBytes(f, bin(3000)).format, 'plain', 'bytes LIGHT cannot shrink stay as they are');
  assert.equal(L.writeBytes(f, te.encode('{}')).format, 'plain', 'a file of a few bytes stays plain');
  assert.equal(L.writeBytes(f, 'not bytes').ok, false);
  assert.equal(L.writeBytes('', te.encode('x')).why, 'no path');
  assert.equal(L.writeBytes(null, te.encode('x')).why, 'no path');
  assert.equal(L.writeBytes(7, te.encode('x')).why, 'no path');
  assert.equal(L.writeBytes(undefined, te.encode('x')).ok, false);
  rmSync(d, { recursive: true });
});

test('a value that is not JSON is refused and the old file is untouched', () => {
  const d = dir(), f = join(d, 's.json');
  assert.equal(L.writeStore(f, { keep: 'me' }).ok, true);
  const before = readFileSync(f);
  const circ = {}; circ.self = circ;
  for (const bad of [circ, 10n, undefined, () => 1, Symbol('s')]) {
    const w = L.writeStore(f, bad);
    assert.deepEqual([w.ok, w.why], [false, 'not JSON']);
    assert.deepEqual(readFileSync(f), before, 'the file is as it was');
    assert.deepEqual(L.pack(bad), { ok: false, why: 'not JSON' });
  }
  assert.deepEqual(L.loadStore(f, 'fb'), { keep: 'me' });
  assert.deepEqual(readdirSync(d), ['s.json']);
  rmSync(d, { recursive: true });
});

test('a failed write leaves the target and no temp file: the target is a folder', () => {
  const d = dir(), f = join(d, 'target');
  mkdirSync(f);
  const w = L.writeStore(f, { a: 1 });
  assert.equal(w.ok, false);
  assert.match(w.why, /^write failed: /);
  assert.deepEqual(readdirSync(d), ['target'], 'the temp file is gone');
  assert.equal(existsSync(f), true);
  rmSync(d, { recursive: true });
});

test('garbage never throws: a missing file, a folder, random bytes, a cut file, a flipped byte, a wrong version', () => {
  const d = dir(), f = join(d, 'g.json');
  const missing = L.readStore(f, 'fb');
  assert.deepEqual([missing.ok, missing.missing, missing.value], [false, true, 'fb']);
  assert.deepEqual(L.loadStore(f, 'fb'), 'fb');
  const lm = L.readLines(f);
  assert.deepEqual([lm.ok, lm.missing, lm.value], [false, true, []]);
  mkdirSync(join(d, 'dir'));
  const asDir = L.readStore(join(d, 'dir'), 'fb');
  assert.deepEqual([asDir.ok, asDir.missing, asDir.value], [false, false, 'fb'], 'a folder is unreadable, not missing');
  assert.match(asDir.why, /^could not read: /);
  assert.equal(L.readBytes(join(d, 'dir')).ok, false);
  assert.equal(L.readLines(join(d, 'dir')).missing, false);

  const good = L.pack(rows).bytes;
  const cut = good.slice(0, good.length >> 1), flipped = good.slice(); flipped[flipped.length >> 1] ^= 0x10, flipped[40] ^= 0x01;
  const wrongV = good.slice(); wrongV[4] = 9;
  const notStore = vpack([{ path: 'other', bytes: te.encode('{}') }], {});
  for (const [name, b] of [['cut', cut], ['flipped', flipped], ['wrong version', wrongV], ['header only', good.slice(0, 9)], ['magic only', good.slice(0, 4)], ['random', bin(400)]]) {
    writeFileSync(f, b);
    for (const r of [L.unpack(b), L.unpackBytes(b), L.readStore(f, 'fb'), L.readLines(f), L.readBytes(f)]) assert.equal(typeof r.ok, 'boolean', name);
    if (name !== 'random') {
      assert.equal(L.unpack(b).ok, false, name);
      const r = L.readStore(f, 'fb');
      assert.deepEqual([r.ok, r.value, r.missing], [false, 'fb', false], name);
      assert.equal(L.readLines(f).ok, false, name);
      assert.throws(() => L.loadJson(f), /^Error: light-store: .*g\.json: /, name);
    }
  }
  assert.equal(L.unpack(bin(400)).ok, false, 'random bytes are not JSON');
  assert.deepEqual(L.unpack(bin(400)), { ok: false, why: 'not JSON' });
  assert.equal(notStore.ok, true);
  assert.deepEqual(L.unpackBytes(notStore.bytes), { ok: false, why: 'a LIGHT vault, but not a store' });
  const two = vpack([{ path: 'store', bytes: te.encode('1') }, { path: 'store2', bytes: te.encode('2') }]);
  assert.deepEqual(L.unpackBytes(two.bytes), { ok: false, why: 'a LIGHT vault, but not a store' });
  const wrongName = vpack([{ path: 'storex', bytes: te.encode('1') }]);
  assert.equal(L.unpackBytes(wrongName.bytes).ok, false);
  for (const n of [undefined, null, 5, 'text', {}, [], new ArrayBuffer(4)]) assert.deepEqual(L.unpack(n), { ok: false, why: 'not bytes' });
  rmSync(d, { recursive: true });
});

test('fuzz: a thousand random buffers through every reader, none throws', () => {
  let x = 7;
  for (let i = 0; i < 1000; i++) {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    const b = bin(x % 70), head = i % 2 ? Uint8Array.from([0x4c, 0x56, 0x54, 0x31, 1, ...b]) : b;
    assert.doesNotThrow(() => { L.unpack(head); L.unpackBytes(head); dictless.unpack(head); });
  }
});

test('a dictionary the reader does not hold is refused in words; the reverse is fine', () => {
  const withDict = L.pack({ a: 1 }).bytes, without = dictless.pack({ a: 1 }).bytes;
  const r = dictless.unpackBytes(withDict);
  assert.equal(r.ok, false);
  assert.match(r.why, /is not held here/);
  assert.deepEqual(L.unpack(without), { ok: true, value: { a: 1 }, format: 'light' }, 'a store with the dictionary reads one without');
  assert.equal(dictless.id, 0);
  assert.equal(L.makeStore(new Uint8Array(0)).id, 0);
  assert.equal(L.makeStore('text').id, 0);
  assert.equal(L.makeStore(Uint8Array.of(1, 2, 3)).id, dictIdOf(Uint8Array.of(1, 2, 3)));
  const other = L.makeStore(te.encode('{"another":"dictionary"}\n'.repeat(30)));
  assert.equal(other.unpackBytes(withDict).ok, false, 'a different dictionary is not this one');
  assert.deepEqual(other.unpack(other.pack({ z: 1 }).bytes).value, { z: 1 });
});

test('the dictionary earns its place: a short record is smaller with it than without', () => {
  const rec = { v: 'ledger/1', ok: true, status: 'passed', name: 'the gate', checks: [] };
  assert.ok(L.pack(rec).bytes.length < dictless.pack(rec).bytes.length, 'with ' + L.pack(rec).bytes.length + ' without ' + dictless.pack(rec).bytes.length);
});

test('a lying codec cannot get a write through: the verification refuses, and so does a throw', () => {
  const lie = L.makeStore(null, { pack: (e, o) => { const p = vpack([{ path: 'store', bytes: te.encode('{"x":2}') }], o); return p; }, unpack: vunpack });
  assert.deepEqual(lie.pack({ x: 1 }), { ok: false, why: 'the LIGHT bytes did not read back the same, so nothing is written' }, 'a vault of other bytes');
  const d = dir(), f = join(d, 'l.json');
  assert.equal(lie.writeStore(f, { x: 1 }).ok, false);
  assert.equal(existsSync(f), false, 'nothing was written');
  const flaky = L.makeStore(null, { pack: vpack, unpack: () => ({ ok: false, why: 'cannot' }) });
  assert.deepEqual(flaky.pack({ x: 1 }), { ok: false, why: 'the LIGHT bytes did not read back the same, so nothing is written' }, 'a vault that will not read back');
  const refusing = L.makeStore(null, { pack: () => ({ ok: false, why: 'too big' }), unpack: vunpack });
  assert.deepEqual(refusing.pack({ x: 1 }), { ok: false, why: 'too big' });
  const boom = L.makeStore(null, { pack: () => { throw new Error('boom'); }, unpack: vunpack });
  assert.deepEqual(boom.pack({ x: 1 }), { ok: false, why: 'could not encode: boom' });
  const str = L.makeStore(null, { pack: () => { throw 'plain'; }, unpack: vunpack });
  assert.deepEqual(str.pack({ x: 1 }), { ok: false, why: 'could not encode: plain' });
  const dec = L.makeStore(null, { pack: vpack, unpack: () => { throw new Error('bang'); } });
  assert.deepEqual(dec.unpackBytes(Uint8Array.of(0x4c, 0x56, 0x54, 0x31, 1, 0, 0, 0, 0)), { ok: false, why: 'could not decode: bang' });
  assert.deepEqual(dec.pack({ x: 1 }), { ok: false, why: 'the LIGHT bytes did not read back the same, so nothing is written' }, 'the read-back that throws also refuses the write');
  rmSync(d, { recursive: true });
});

test('readLines: every record, blank lines skipped, bad lines counted not fatal, text only', () => {
  const d = dir(), f = join(d, 'l.jsonl');
  writeFileSync(f, '{"a":1}\n\n   \n{"b":2}\nnot json\n[3]\r\n{"c":');
  const r = L.readLines(f);
  assert.deepEqual([r.ok, r.bad, r.format], [true, 2, 'plain']);
  assert.deepEqual(r.value, [{ a: 1 }, { b: 2 }, [3]]);
  writeFileSync(f, Uint8Array.of(0xff, 0xfe, 0x7b, 0x7d));
  assert.deepEqual(L.readLines(f), { ok: false, value: [], why: 'not text' });
  assert.deepEqual(L.writeLines(f, []), { ok: true, in: 0, out: 0, format: 'plain' });
  assert.deepEqual(L.readLines(f), { ok: true, value: [], bad: 0, format: 'plain' });
  rmSync(d, { recursive: true });
});

test('writeLines and appendLines: one record a line, LIGHT on disk, appends keep every line byte for byte', () => {
  const d = dir(), f = join(d, 'log.jsonl');
  assert.deepEqual(L.writeLines(f, rows.slice(0, 3)).ok, true);
  assert.equal(td.decode(L.readBytes(f).bytes), rows.slice(0, 3).map((r) => JSON.stringify(r) + '\n').join(''));
  const a = L.appendLines(f, rows.slice(3, 5));
  assert.equal(a.ok, true);
  assert.equal(td.decode(L.readBytes(f).bytes), rows.slice(0, 5).map((r) => JSON.stringify(r) + '\n').join(''), 'no blank line, no lost line');
  assert.deepEqual(L.readLines(f).value, rows.slice(0, 5));
  assert.deepEqual(L.appendLines(f, []).ok, true);
  assert.deepEqual(L.readLines(f).value, rows.slice(0, 5));
  const fresh = join(d, 'new', 'fresh.jsonl');
  assert.equal(L.appendLines(fresh, [{ a: 1 }]).ok, true, 'a store that is not there yet is made');
  assert.deepEqual(L.readLines(fresh).value, [{ a: 1 }]);
  // an old plain file with no final newline and a line that is not JSON: both kept, the join is a newline
  const old = join(d, 'old.jsonl');
  writeFileSync(old, '{"o":1}\nbroken');
  assert.equal(L.appendLines(old, [{ n: 2 }]).ok, true);
  assert.equal(td.decode(L.readBytes(old).bytes), '{"o":1}\nbroken\n{"n":2}\n');
  assert.deepEqual(L.readLines(old).format, 'plain', 'a store of a few dozen bytes stays plain, appended to or not');
  const empty = join(d, 'empty.jsonl');
  writeFileSync(empty, '');
  L.appendLines(empty, [{ e: 1 }]);
  assert.equal(td.decode(L.readBytes(empty).bytes), '{"e":1}\n', 'an empty file takes no leading newline');
  // refused: records that are not a list or not JSON, and a store that is there but will not read
  assert.deepEqual(L.appendLines(f, 'x'), { ok: false, why: 'records is a list' });
  assert.deepEqual(L.writeLines(f, { a: 1 }), { ok: false, why: 'records is a list' });
  const circ = {}; circ.self = circ;
  assert.deepEqual(L.appendLines(f, [{ ok: 1 }, circ]), { ok: false, why: 'not JSON' });
  assert.deepEqual(L.writeLines(f, [circ]), { ok: false, why: 'not JSON' });
  assert.deepEqual(L.readLines(f).value, rows.slice(0, 5), 'a refused append changed nothing');
  const broken = L.pack(rows).bytes.slice(0, 60);
  writeFileSync(f, broken);
  const r = L.appendLines(f, [{ z: 1 }]);
  assert.equal(r.ok, false);
  assert.match(r.why, /^the store is there but will not read, so nothing is appended: /);
  assert.deepEqual(readFileSync(f), Buffer.from(broken), 'a store that will not read is never overwritten');
  rmSync(d, { recursive: true });
});

test('loadJson and saveJson throw as the calls they replace did', () => {
  const d = dir(), f = join(d, 'j.json');
  assert.throws(() => L.loadJson(f), (e) => e.code === 'ENOENT', 'a missing file is ENOENT, as readFileSync says');
  L.saveJson(f, { a: [1, 2] });
  assert.deepEqual(L.loadJson(f), { a: [1, 2] });
  writeFileSync(f, '{ not json');
  assert.throws(() => L.loadJson(f), SyntaxError);
  const circ = {}; circ.self = circ;
  assert.throws(() => L.saveJson(f, circ), /^Error: light-store: .*j\.json: not JSON$/);
  assert.throws(() => L.saveJson(join(d, 'dir'), undefined), /not JSON/);
  mkdirSync(join(d, 'dir'));
  assert.throws(() => L.saveJson(join(d, 'dir'), { a: 1 }), /write failed/);
  assert.equal(readFileSync(f, 'utf8'), '{ not json', 'a refused save left the file');
  rmSync(d, { recursive: true });
});

test('the same store, written by one process and read by another, is the same value', async () => {
  const d = dir(), f = join(d, 'x.json');
  L.writeStore(f, FIXTURES[8][1]);
  const { spawnSync } = await import('node:child_process');
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', `import { loadJson } from ${JSON.stringify(here('light-store.mjs').href)}; process.stdout.write(JSON.stringify(loadJson(${JSON.stringify(f)})))`], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  assert.deepEqual(JSON.parse(r.stdout), FIXTURES[8][1]);
  rmSync(d, { recursive: true });
});

// ── v2: the withdrawn dictionary is still readable where a machine holds it; the public repositories hold v2 only ──
const OLD = te.encode('{"an":"older","dictionary":true}\n'.repeat(60) + 'the withdrawn dictionary\n'.repeat(20));
const oldStore = L.makeStore(OLD);

test('legacy dictionaries: v1-style data is READ by a store that names the old dictionary, and WRITTEN under the new one', () => {
  const v = { a: [1, 2, 3], note: 'written under the old dictionary', rows: rows.slice(0, 20) };
  const oldBytes = oldStore.pack(v).bytes;
  assert.equal(L.unpackBytes(oldBytes).ok, false, 'the public store does not hold it');
  assert.match(L.unpackBytes(oldBytes).why, /is not held here/);
  const both = L.makeStore(DICT, undefined, [OLD]);
  assert.deepEqual(both.unpack(oldBytes), { ok: true, value: v, format: 'light' }, 'read');
  assert.deepEqual(both.unpack(oldBytes).value, both.unpack(both.pack(v).bytes).value, 'and the new bytes say the same');
  assert.notDeepEqual(both.pack(v).bytes, oldBytes, 'written under the new dictionary');
  assert.equal(both.inspectBytes(both.pack(v).bytes).current, true);
  assert.equal(both.inspectBytes(oldBytes).current, false);
  for (const bad of [null, undefined, 'x', [null], [new Uint8Array(0)], [5], {}]) {
    const s = L.makeStore(DICT, undefined, bad);
    assert.equal(s.unpackBytes(oldBytes).ok, false, 'junk in the list names no dictionary: ' + JSON.stringify(bad));
    assert.deepEqual(s.unpack(s.pack({ k: 1 }).bytes).value, { k: 1 });
  }
  assert.deepEqual(L.makeStore(DICT, undefined, [OLD, OLD]).unpack(oldBytes).value, v, 'a dictionary named twice is fine');
  assert.equal(L.makeStore(DICT, undefined, [te.encode('some other dictionary '.repeat(40))]).unpackBytes(oldBytes).ok, false, 'a different one does not open it');
});

test('inspectBytes: plain, a LIGHT vault and which dictionary it names, and bytes too short to be one', () => {
  assert.deepEqual(L.inspectBytes(te.encode('{"a":1}')), { format: 'plain' });
  assert.deepEqual(L.inspectBytes(new Uint8Array(0)), { format: 'plain' });
  assert.deepEqual(L.inspectBytes('text'), { format: 'plain' });
  assert.deepEqual(L.inspectBytes(Uint8Array.of(0x4c, 0x56, 0x54, 0x31, 1, 0, 0, 0)), { format: 'plain' }, 'a header cut short is not a vault');
  assert.deepEqual(L.inspectBytes(Uint8Array.of(0x4c, 0x56, 0x54, 0x31, 1, 0, 0, 0, 0)), { format: 'light', dictId: 0, current: true }, 'a header of nine bytes is the shortest vault');
  const mine = L.pack(rows).bytes, none = dictless.pack(rows).bytes, theirs = oldStore.pack(rows).bytes;
  assert.deepEqual(L.inspectBytes(mine), { format: 'light', dictId: L.STORE_ID, current: true });
  assert.deepEqual(L.inspectBytes(none), { format: 'light', dictId: 0, current: true }, 'no dictionary needs none');
  assert.deepEqual(L.inspectBytes(theirs), { format: 'light', dictId: dictIdOf(OLD), current: false });
  assert.equal(dictless.inspectBytes(mine).current, false);
});

test('upgrade: a file written under an older dictionary is re-encoded, read back, and only then replaced; anything else is left', () => {
  const d = dir(), f = join(d, 'u.json');
  const both = L.makeStore(DICT, undefined, [OLD]);
  writeFileSync(f, oldStore.pack(rows).bytes);
  const u = both.upgrade(f);
  assert.deepEqual([u.ok, u.changed, u.was], [true, true, 'light']);
  assert.equal(u.in, JSON.stringify(rows).length);
  assert.equal(u.out, readFileSync(f).length);
  assert.deepEqual(L.readStore(f, null).value, rows, 'the public store now reads it');
  assert.deepEqual(both.upgrade(f), { ok: true, changed: false, was: 'light' }, 'already current');
  writeFileSync(f, JSON.stringify(rows));
  assert.deepEqual(both.upgrade(f), { ok: true, changed: false, was: 'plain' }, 'plain is not touched');
  assert.equal(JSON.parse(readFileSync(f, 'utf8')).length, rows.length);
  assert.equal(L.upgrade(join(d, 'none.json')).ok, false);
  assert.match(L.upgrade(join(d, 'none.json')).why, /^could not read: /);
  const held = oldStore.pack(rows).bytes;
  writeFileSync(f, held);
  const cant = L.upgrade(f);
  assert.equal(cant.ok, false, 'a dictionary this machine does not hold cannot be upgraded');
  assert.deepEqual(readFileSync(f), Buffer.from(held), 'and the file is as it was');
  rmSync(d, { recursive: true });
});

test('loadLegacy: the dictionaries a list of paths names; a path that is not there is left out', () => {
  const d = dir(), a = join(d, 'a.dict'), b = join(d, 'b.dict');
  writeFileSync(a, OLD); writeFileSync(b, te.encode('second dictionary'));
  assert.deepEqual(L.loadLegacy(a), [new Uint8Array(OLD)]);
  assert.deepEqual(L.loadLegacy(`${a} , ${join(d, 'missing.dict')},, ${b}`).map((x) => x.length), [OLD.length, 17]);
  for (const none of ['', '  ', undefined, null, ',,']) assert.deepEqual(L.loadLegacy(none), []);
  rmSync(d, { recursive: true });
});

test('LIGHT_LEGACY_DICT names the older dictionaries of the default store: a child process reads v1-style data with it and not without', async () => {
  const d = dir(), a = join(d, 'old.dict'), f = join(d, 'o.json');
  writeFileSync(a, OLD);
  writeFileSync(f, oldStore.pack({ from: 'the old dictionary' }).bytes);
  const { spawnSync } = await import('node:child_process');
  const prog = `import { loadStore } from ${JSON.stringify(here('light-store.mjs').href)}; process.stdout.write(JSON.stringify(loadStore(${JSON.stringify(f)}, 'unreadable')))`;
  const run = (env) => spawnSync(process.execPath, ['--input-type=module', '-e', prog], { encoding: 'utf8', env: { ...process.env, ...env } });
  assert.equal(run({ LIGHT_LEGACY_DICT: a }).stdout, '{"from":"the old dictionary"}');
  const without = { ...process.env }; delete without.LIGHT_LEGACY_DICT;
  assert.equal(spawnSync(process.execPath, ['--input-type=module', '-e', prog], { encoding: 'utf8', env: without }).stdout, '"unreadable"');
  rmSync(d, { recursive: true });
});

test('plain where LIGHT would be larger, LIGHT where it is not: the edge, and bytes that look like a vault', () => {
  const d = dir(), f = join(d, 'p.json');
  for (const n of [1, 10, 40]) { const b = te.encode('x'.repeat(n)); const w = L.writeBytes(f, b); assert.equal(w.format, 'plain', n + ' bytes'); assert.equal(w.out, n); assert.deepEqual(readFileSync(f), Buffer.from(b)); }
  const big = te.encode(JSON.stringify(rows));
  const w = L.writeBytes(f, big);
  assert.equal(w.format, 'light');
  assert.ok(w.out < w.in);
  // bytes that begin with the vault magic are never left plain: they would be read as a vault and refused
  const lookalike = Uint8Array.from([0x4c, 0x56, 0x54, 0x31, ...bin(30)]);
  const x = L.writeBytes(f, lookalike);
  assert.equal(x.format, 'light');
  assert.deepEqual(L.readBytes(f), { ok: true, bytes: lookalike, format: 'light' });
  // a store whose LIGHT size equals its plain size is plain: LIGHT must win, not tie
  let eq = null;
  for (let n = 30; n < 400 && !eq; n++) { const b = te.encode('{"k":"' + 'ab'.repeat(n) + '"}'); if (L.packBytes(b).bytes.length === b.length) eq = b; }
  if (eq) assert.equal(L.writeBytes(f, eq).format, 'plain', 'a tie is plain');
  rmSync(d, { recursive: true });
});
