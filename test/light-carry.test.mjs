// light-carry.test.mjs — the carrier puts exactly the vendored LIGHT and its shim into a folder, byte for byte, once; a second carry changes nothing;
// the folder it makes passes its own pin test and speaks LIGHT; and the census reads the signs it is told to read.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { carry, FILES } from '../scripts/light-carry.mjs';
import { signsOf, classOf, summarize } from '../scripts/light-census.mjs';

const src = (f) => readFileSync(new URL('../vendor/light/' + f, import.meta.url));

test('carry: every file lands byte for byte, a second carry changes nothing, drift is undone', () => {
  const d = mkdtempSync(join(tmpdir(), 'carry-'));
  const a = carry(d, { into: 'vendor/light' });
  assert.deepEqual(a.copied, FILES);
  for (const f of FILES) assert.deepEqual(readFileSync(join(d, 'vendor/light', f)), src(f), f);
  assert.deepEqual(carry(d, { into: 'vendor/light' }), { copied: [], unchanged: FILES, removed: [], attributes: false });
  writeFileSync(join(d, 'vendor/light/light-store.mjs'), 'tampered');
  assert.deepEqual(carry(d).copied, ['light-store.mjs'], 'a drifted file is put back');
  assert.deepEqual(readFileSync(join(d, 'vendor/light/light-store.mjs')), src('light-store.mjs'));
  rmSync(d, { recursive: true });
});

test('carry: the withdrawn dictionary v1 is removed from a folder an earlier carry filled, and a dry carry says so without touching it', () => {
  const d = mkdtempSync(join(tmpdir(), 'carry-'));
  mkdirSync(join(d, 'vendor/light/dict'), { recursive: true });
  writeFileSync(join(d, 'vendor/light/dict/v1.txt'), 'old dictionary');
  assert.deepEqual(carry(d, { dry: true }).removed, ['dict/v1.txt']);
  assert.equal(existsSync(join(d, 'vendor/light/dict/v1.txt')), true, 'a dry carry removes nothing');
  assert.deepEqual(carry(d).removed, ['dict/v1.txt']);
  assert.equal(existsSync(join(d, 'vendor/light/dict/v1.txt')), false);
  assert.deepEqual(carry(d).removed, [], 'and nothing to remove the second time');
  rmSync(d, { recursive: true });
});

test('carry: --into names another folder; a dry carry writes nothing; a git folder gets the -text line once', () => {
  const d = mkdtempSync(join(tmpdir(), 'carry-'));
  assert.deepEqual(carry(d, { into: 'vendor/light-store', dry: true }).copied, FILES);
  assert.equal(existsSync(join(d, 'vendor')), false);
  mkdirSync(join(d, '.git'));
  writeFileSync(join(d, '.gitattributes'), '* text=auto');
  assert.equal(carry(d, { into: 'vendor/light-store' }).attributes, true);
  assert.equal(readFileSync(join(d, '.gitattributes'), 'utf8'), '* text=auto\nvendor/light-store/** -text\n');
  assert.equal(carry(d, { into: 'vendor/light-store' }).attributes, false);
  assert.equal(readFileSync(join(d, '.gitattributes'), 'utf8'), '* text=auto\nvendor/light-store/** -text\n', 'not added twice');
  rmSync(d, { recursive: true });
});

test('carry with a pin test: the folder holds itself to its pins and the shim works in place', () => {
  const d = mkdtempSync(join(tmpdir(), 'carry-'));
  const r = carry(d, { into: 'vendor/light', pin: true });
  assert.ok(r.copied.includes('pin.test.mjs'));
  const env = { ...process.env }; delete env.NODE_TEST_CONTEXT;
  const t = spawnSync(process.execPath, ['--test', 'vendor/light/pin.test.mjs'], { cwd: d, encoding: 'utf8', env });
  assert.equal(t.status, 0, t.stdout + t.stderr);
  assert.equal(carry(d, { into: 'vendor/light', pin: true }).copied.length, 0);
  writeFileSync(join(d, 'vendor/light/codec.mjs'), readFileSync(join(d, 'vendor/light/codec.mjs'), 'utf8') + '\n// drift\n');
  const bad = spawnSync(process.execPath, ['--test', 'vendor/light/pin.test.mjs'], { cwd: d, encoding: 'utf8', env });
  assert.notEqual(bad.status, 0, 'a drifted codec fails its pin');
  rmSync(d, { recursive: true });
});

test('census signs: a node store, a reader, a browser store, a channel, vendored LIGHT; tests and vendor are not read as organs', () => {
  assert.deepEqual(signsOf('a.mjs', "fs.writeFileSync(f, JSON.stringify(x))"), { nodeStore: true, nodeRead: false, browserStore: false, channel: false, light: false });
  assert.equal(signsOf('a.mjs', "writeFileSync('out.json', text)").nodeStore, true, 'a .json name counts without JSON.stringify');
  assert.equal(signsOf('a.mjs', "writeFileSync(f, text)").nodeStore, false);
  assert.equal(signsOf('a.mjs', "const o = JSON.parse(fs.readFileSync(f, 'utf8'))").nodeRead, true);
  assert.equal(signsOf('a.html', "localStorage.setItem('k', JSON.stringify(v))").browserStore, true);
  assert.equal(signsOf('a.html', "writeFileSync(f, JSON.stringify(v))").nodeStore, false, 'a page does not write files');
  assert.equal(signsOf('a.js', 'new WebSocket(url)').channel, true);
  assert.equal(signsOf('a.mjs', "import { x } from './vendor/light/codec.mjs';").light, true);
  assert.equal(signsOf('a.mjs', "import { x } from './vendor/light-store/light-store.mjs';").light, true);
  assert.equal(classOf({ nodeStore: true, browserStore: true, channel: true }), 'node-store');
  assert.equal(classOf({ browserStore: true, channel: true }), 'browser-store');
  assert.equal(classOf({ channel: true }), 'channel');
  assert.equal(classOf({}), 'none');
  const s = summarize([{ name: 'a', class: 'node-store', scanned: true, signs: { light: true } }, { name: 'b', class: 'browser-store', scanned: true, private: true }, { name: 'c', class: 'none', scanned: false, why: 'x', archived: true }]);
  assert.deepEqual([s.repos, s.organs, s.nodeStore, s.browserStore, s.organsPrivate, s.organsLight, s.unread, s.archived], [3, 2, 1, 1, 1, 1, 1, 1]);
});
