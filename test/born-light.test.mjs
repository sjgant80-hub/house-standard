// born-light.test.mjs — the scaffold test: a repository made by scripts/new.mjs is BORN speaking LIGHT. It carries the vendored codec and the
// store shim byte for byte as this repository holds them, its own test (scaffold/test/light.test.mjs) passes, and its gate lists the vendored
// folder as not-to-mutate with the reason, so nothing is silently exempted.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync, mkdtempSync, rmSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const root = new URL('..', import.meta.url), at = (p) => new URL(p, root);
const LIGHT = ['codec.mjs', 'packet.mjs', 'sha256.mjs', 'vault.mjs', 'light-store.mjs', 'SOURCE.json', 'NOTICE', 'dict/v2.dict'];

test('the scaffold carries a LIGHT test, and the builder copies the LIGHT folder whole', () => {
  assert.ok(existsSync(at('scaffold/test/light.test.mjs')), 'scaffold/test/light.test.mjs');
  const n = readFileSync(at('scripts/new.mjs'), 'utf8');
  for (const f of LIGHT) assert.ok(n.includes(`'${f}'`), `new.mjs does not copy ${f}`);
  assert.match(readFileSync(at('scaffold/gitattributes'), 'utf8'), /^vendor\/light\/\*\* -text$/m, 'the pinned bytes are never rewritten by line-ending conversion');
  assert.ok(readdirSync(at('vendor/light/')).includes('light-store.mjs'));
  const src = JSON.parse(readFileSync(at('vendor/light/SOURCE.json'), 'utf8'));
  assert.equal(createHash('sha256').update(readFileSync(at('vendor/light/light-store.mjs'))).digest('hex'), src.shim['light-store.mjs'], 'SOURCE.json pins the shim a new repository is born with');
});

test('a repository born from the scaffold speaks LIGHT: the files are byte for byte this repository\'s, and its own tests pass', () => {
  const d = mkdtempSync(join(tmpdir(), 'born-')), name = 'born-light-check';
  const r = spawnSync(process.execPath, [fileOf('scripts/new.mjs'), name, 'Born Light', 'A check that a new repository is born speaking LIGHT.', '--into', d], { encoding: 'utf8', timeout: 240000 });
  assert.equal(r.status, 0, (r.stdout || '') + (r.stderr || ''));
  const born = join(d, name);
  for (const f of LIGHT) assert.deepEqual(readFileSync(join(born, 'vendor/light', f)), readFileSync(at('vendor/light/' + f)), `${f} is not byte for byte`);
  assert.ok(existsSync(join(born, 'test/light.test.mjs')));
  assert.match(readFileSync(join(born, '.gitattributes'), 'utf8'), /vendor\/light\/\*\* -text/);
  const gates = readFileSync(join(born, 'scripts/gates.mjs'), 'utf8');
  assert.match(gates, /'vendor\/light\/\*\*': '[^']{40,}'/, 'the vendored folder is listed as not-to-mutate, with its reason');
  const env = { ...process.env }; delete env.NODE_TEST_CONTEXT;
  const t = spawnSync(process.execPath, ['--test', 'test/light.test.mjs'], { cwd: born, encoding: 'utf8', env });
  assert.equal(t.status, 0, t.stdout + t.stderr);
  assert.match(t.stdout, /(ℹ|#) pass 3/);
  rmSync(d, { recursive: true, force: true });
});

function fileOf(p) { return new URL(p, root).pathname.replace(/^\/([A-Za-z]:)/, '$1').split('%20').join(' '); }
