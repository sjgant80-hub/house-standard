// light-dict-v2.test.mjs — the filter that makes LIGHT's public dictionary: what it drops, what it keeps, and that the committed dictionary is clean.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PATTERNS, hit, filterDict, findings, privateRe } from '../scripts/light-dict-v2.mjs';

test('a line that names a locally run model, its tag or its server is dropped', () => {
  for (const l of ['  "model": "qwen2.5:7b",', '"base": "llama3.2:1b"', 'gemma3:12b', 'run it on Ollama at 127.0.0.1', 'mistral-7b', 'a DeepSeek key', 'huihui-ai/x', 'abliterated build', 'nomic-embed-text', 'nomic embed', 'phi3 mini', 'phi: 1.618', 'a gguf file', 'model_x:latest', 'name:70b', 'tiny:1.5b']) assert.ok(hit(l, null), l);
  assert.equal(hit('"model": "qwen2.5:7b",', null), 'model');
  assert.equal(hit('thing:7b', null), 'tag');
});

test('a local path or an address is dropped; the estate\'s public URLs and ordinary words are kept', () => {
  assert.equal(hit('C:/Users/someone/x', null), 'path');
  assert.equal(hit('see D:\\work\\x', null), 'path');
  assert.equal(hit('/c/Users/x', null), 'path');
  assert.equal(hit('in .si-didy/brain', null), 'path');
  assert.equal(hit('~/.kar/receipts', null), 'path');
  assert.equal(hit('a person at sjgan on a laptop', null), 'path');
  assert.equal(hit('someone@example.com', null), 'address');
  for (const keep of ['https://sjgant80-hub.github.io/fallcrm/', '"url": "https://github.com/sjgant80-hub/x"', 'http://localhost:3000/a', 'file://x', 'economic', 'Provenance is economic', 'graphics and phish', 'a "tag": "release"', 'note: 12 items', 'at 10:30 on 5m', '# Run', '- Multi-provider AI: Gemini (free) → Anthropic (paid)']) assert.equal(hit(keep, null), null, keep);
});

test('a private repository is dropped as a whole name and nothing else is', () => {
  const re = privateRe(['secret-thing', 'a.b']);
  assert.ok(re.test('see secret-thing today') && re.test('secret-thing') && re.test('"secret-thing"') && re.test('x a.b y'));
  assert.ok(!re.test('secret-thing-two') && !re.test('my-secret-thing') && !re.test('secretthing') && !re.test('axb'));
  assert.equal(privateRe([]), null);
  assert.equal(hit('see secret-thing', re), 'private');
  assert.equal(hit('see secret-thing', null), null);
});

test('filterDict keeps every other line, in order, with its final newline, and counts what it dropped', () => {
  const text = 'one\n"model": "qwen2.5:7b",\ntwo\nC:/Users/x\nthree\nsomeone@example.com\nsecret-thing\nfour\n';
  const r = filterDict(text, ['secret-thing']);
  assert.equal(r.text, 'one\ntwo\nthree\nfour\n');
  assert.equal(r.kept, 4);
  assert.deepEqual(r.dropped, { model: 1, tag: 0, path: 1, address: 1, private: 1 });
  assert.equal(filterDict('a\nb', []).text, 'a\nb', 'no final newline in, none out');
  assert.equal(filterDict('', []).text, '');
  assert.equal(filterDict('a\n\nb\n', []).text, 'a\n\nb\n', 'a blank line is kept');
});

test('findings lists what the public patterns find, by line', () => {
  assert.deepEqual(findings('fine\nqwen here\nfine\nx@y.com'), [{ n: 2, why: 'model', line: 'qwen here' }, { n: 4, why: 'address', line: 'x@y.com' }]);
  assert.deepEqual(findings('all\nclean'), []);
  assert.deepEqual(Object.keys(PATTERNS), ['model', 'tag', 'path', 'address']);
});

test('the committed dictionary v2 is clean, and the withdrawn v1 is not in the repository', () => {
  const t = readFileSync(new URL('../vendor/light/dict/v2.dict', import.meta.url), 'utf8');
  assert.deepEqual(findings(t), []);
  assert.ok(t.split('\n').length > 4000 && t.includes('https://sjgant80-hub.github.io/'), 'the public lines are still there');
  assert.throws(() => readFileSync(new URL('../vendor/light/dict/v1.txt', import.meta.url)), /ENOENT/);
});
