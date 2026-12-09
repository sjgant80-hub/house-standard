// light-codemod.test.mjs — the wiring is deterministic and conservative: it rewrites exactly the two store patterns, leaves and names everything else,
// never reaches into a string, a comment or a regex, and what it writes still parses.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync, mkdtempSync, rmSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { codeMask, matchClose, splitArgs, calls, analyse, transform, resolveTarget } from '../scripts/light-codemod.mjs';

const parses = (src) => { const d = mkdtempSync(join(tmpdir(), 'cm-')), f = join(d, 'x.mjs'); writeFileSync(f, src); const r = spawnSync(process.execPath, ['--check', f], { encoding: 'utf8' }); rmSync(d, { recursive: true }); return r.status === 0 ? '' : r.stderr; };
const yes = () => true;

test('codeMask: strings, comments, regexes and template text are not code; ${…} inside a template is', () => {
  const src = "a('x(' /* y( */) // z(\n`tpl(${f(1)})`; /re(/.test(s); b";
  const m = codeMask(src), code = [...src].filter((_, i) => m[i]).join('');
  assert.ok(code.includes('a(') && code.includes('f(1)') && code.includes('.test(s)') && code.includes('b'));
  assert.ok(!code.includes('x(') && !code.includes('y(') && !code.includes('z(') && !code.includes('tpl(') && !code.includes('re('));
});

test('matchClose and splitArgs see through nested brackets, strings and templates', () => {
  const src = "f(a, g(b, c), 'x,y', `p${h(1, 2)}`, [1, 2], { k: 3, l: 4 })", m = codeMask(src);
  const close = matchClose(src, m, 1);
  assert.equal(close, src.length - 1);
  assert.deepEqual(splitArgs(src, m, 2, close).map((a) => a.text), ['a', 'g(b, c)', "'x,y'", '`p${h(1, 2)}`', '[1, 2]', '{ k: 3, l: 4 }']);
  assert.equal(matchClose('f(a', codeMask('f(a'), 1), -1);
});

test('calls: fs. and bare names, never a method of something else', () => {
  const src = "fs.writeFileSync(a, b); writeFileSync(c, d); obj.writeFileSync(e, f); 'writeFileSync(g, h)'; // writeFileSync(i, j)", m = codeMask(src);
  assert.deepEqual(calls(src, m, 'writeFileSync').map((c) => c.args[0].text), ['a', 'c']);
});

test('reads: JSON.parse(readFileSync(PATH, utf8)) becomes loadJson(PATH); every other shape is left', () => {
  const t = (s) => transform(s, { decide: yes });
  assert.equal(t("const x = JSON.parse(readFileSync(p, 'utf8'));").source.split('\n')[1], "const x = loadJson(p);");
  assert.match(t("const x = JSON.parse(fs.readFileSync(join(d, 'a.json'), 'utf-8'));").source, /const x = loadJson\(join\(d, 'a\.json'\)\);/);
  assert.match(t("const x = JSON.parse(fs.readFileSync(p, { encoding: 'utf8' }));").source, /loadJson\(p\)/);
  assert.match(t("const x = JSON.parse(readFileSync(p).toString());").source, /loadJson\(p\)/);
  assert.match(t('const x = JSON.parse(readFileSync(p, "utf8").toString());').source, /loadJson\(p\)/);
  for (const s of ["JSON.parse(readFileSync(p))", "JSON.parse(readFileSync(p, 'latin1'))", "JSON.parse(readFileSync(0, 'utf8'))", "JSON.parse(readFileSync('/dev/stdin', 'utf8'))", "JSON.parse(await readFile(p, 'utf8'))", "JSON.parse(text)", "JSON.parse(readFileSync(p, 'utf8'), reviver)", "JSON.parse(f(readFileSync(p, 'utf8')))"]) {
    const r = transform(s, { decide: yes });
    assert.equal(r.source, s, 'left alone: ' + s);
    assert.equal(r.wired.length, 0);
  }
  assert.equal(transform("JSON.parse(readFileSync(p, 'utf8').slice(1))", { decide: yes }).source.includes('loadJson'), false);
  const r = transform("JSON.parse(await readFile(p, 'utf8'))", { decide: yes });
  assert.match(r.left[0].why, /shape this does not rewrite/);
});

test('writes: writeFileSync(PATH, JSON.stringify(V…)) becomes saveJson(PATH, V); the indent and the trailing newline go, anything else stays', () => {
  const t = (s) => transform(s, { decide: yes });
  assert.match(t("writeFileSync(f, JSON.stringify(v));").source, /\nsaveJson\(f, v\);/);
  assert.match(t("fs.writeFileSync(f, JSON.stringify(v, null, 1) + '\\n');").source, /\nsaveJson\(f, v\);/);
  assert.match(t('fs.writeFileSync(join(a, "b.json"), JSON.stringify({ k: [1, 2] }, null, 2) + "\\n", "utf8");').source, /\nsaveJson\(join\(a, "b\.json"\), \{ k: \[1, 2\] \}\);/);
  assert.match(t("writeFileSync(f, JSON.stringify(rows.map((r) => ({ ...r })), undefined, '\\t'));").source, /saveJson\(f, rows\.map\(\(r\) => \(\{ \.\.\.r \}\)\)\);/);
  for (const s of ["writeFileSync(f, JSON.stringify(v), 'latin1');", "writeFileSync(f, JSON.stringify(v), { flag: 'a' });", "writeFileSync(f, JSON.stringify(v, replacer, 2));", "writeFileSync(f, JSON.stringify(v) + 'x');", "writeFileSync(f, text);", "writeFileSync(f);", "writeFileSync(f, JSON.stringify(v) + '\\n' + more);"]) {
    assert.equal(t(s).source, s, 'left alone: ' + s);
  }
  const a = t("writeFileSync(f, JSON.stringify(v), { flag: 'a' });");
  assert.match(a.left[0].why, /options/);
  const ap = t("appendFileSync(f, JSON.stringify(rec) + '\\n');");
  assert.equal(ap.source, "appendFileSync(f, JSON.stringify(rec) + '\\n');");
  assert.match(ap.left[0].why, /append/);
  assert.match(t("await writeFile(f, JSON.stringify(v));").left[0].why, /async/);
  assert.equal(t("appendFile(f, text);").left.length, 0, 'an append that is not JSON is not this tool\'s business');
});

test('nothing inside a string, a comment or a regex is touched', () => {
  const s = "// JSON.parse(readFileSync(p, 'utf8'))\n/* writeFileSync(f, JSON.stringify(v)) */\nconst a = \"JSON.parse(readFileSync(p, 'utf8'))\";\nconst b = `writeFileSync(f, JSON.stringify(v))`;\nconst re = /writeFileSync\\(x/;\n";
  const r = transform(s, { decide: yes });
  assert.equal(r.source, s);
  assert.equal(r.wired.length, 0);
});

test('decide() chooses: a no is named, a yes is wired, and the import appears once, only for the names used', () => {
  const src = "import { readFileSync, writeFileSync } from 'node:fs';\nimport { join } from 'node:path';\n\nconst a = JSON.parse(readFileSync(A, 'utf8'));\nconst b = JSON.parse(readFileSync(B, 'utf8'));\nwriteFileSync(C, JSON.stringify(a));\n";
  const r = transform(src, { decide: (s) => (s.pathExpr === 'B' ? 'a committed file' : s.pathExpr === 'C' ? false : true), shimRel: '../vendor/light/light-store.mjs' });
  assert.equal(r.source, "import { readFileSync, writeFileSync } from 'node:fs';\nimport { join } from 'node:path';\nimport { loadJson } from '../vendor/light/light-store.mjs';   // LIGHT (Konomi architecture, Thomas Frumkin): writes LIGHT, reads LIGHT or the old plain JSON\n\nconst a = loadJson(A);\nconst b = JSON.parse(readFileSync(B, 'utf8'));\nwriteFileSync(C, JSON.stringify(a));\n");
  assert.deepEqual(r.wired.map((w) => [w.kind, w.line]), [['read', 4]]);
  assert.deepEqual(r.left.map((l) => [l.why, l.line]).sort(), [['a committed file', 5], ['not wired by the caller', 6]]);
  assert.equal(parses(r.source), '');
  const w = transform("import fs from 'fs';\nfs.writeFileSync(f, JSON.stringify(v));\n", { decide: yes });
  assert.match(w.source, /import \{ saveJson \} from '\.\/vendor\/light\/light-store\.mjs';/);
  assert.equal((w.source.match(/import \{/g) || []).length, 1);
  const none = transform(src, { decide: () => false });
  assert.equal(none.source, src);
});

test('the import goes after the last top-level import, after a shebang and a header comment, or at the top when there are none; CRLF stays CRLF', () => {
  const body = "const v = JSON.parse(readFileSync(p, 'utf8'));\n";
  assert.match(transform("#!/usr/bin/env node\n// a header\nimport a from 'a';\nimport {\n  b,\n  c,\n} from 'b';\n" + body, { decide: yes }).source, /from 'b';\nimport \{ loadJson \}/);
  assert.match(transform("#!/usr/bin/env node\n// a header\n" + body, { decide: yes }).source, /^#!\/usr\/bin\/env node\n\/\/ a header\nimport \{ loadJson \}/);
  assert.match(transform(body, { decide: yes }).source, /^import \{ loadJson \} from '\.\/vendor\/light\/light-store\.mjs';.*\nconst v = loadJson\(p\);\n$/);
  const crlf = transform("import a from 'a';\r\n" + body.replace(/\n/g, '\r\n'), { decide: yes }).source;
  assert.ok(!/[^\r]\n/.test(crlf), 'every line ending is still CRLF');
  assert.equal(parses(transform("#!/usr/bin/env node\nimport a from 'node:fs';\n" + body.replace('readFileSync(p', 'a.readFileSync(p'), { decide: yes }).source), '');
});

test('a file that already says loadJson or saveJson is not touched: the name would clash', () => {
  const s = "const loadJson = () => 1;\nconst v = JSON.parse(readFileSync(p, 'utf8'));\n";
  const r = transform(s, { decide: yes });
  assert.equal(r.source, s);
  assert.match(r.left.at(-1).why, /already uses the names/);
});

test('resolveTarget: a path in the home folder or the environment is outside the repository; a literal names its file; an identifier is looked up in the same file', () => {
  const src = "const HOME = homedir();\nconst P = {\n  sent: join(HOME, '.kar', 'to-grok-sent.json'),\n  seen: join(KAR,\n    'from-grok-seen.json'),\n  note: 'x',\n};\nconst STORE = path.join(__dirname, 'data', 'ledger.jsonl');\nconst T = `${process.env.TMP}/t.json`;\n";
  const r = (e) => resolveTarget(e, src);
  assert.deepEqual(r('P.sent'), { frags: ['.kar', 'to-grok-sent.json'], outside: true, relative: false, unresolved: false });
  assert.deepEqual(r('P.seen').frags, ['from-grok-seen.json']);
  assert.deepEqual(r('STORE'), { frags: ['data', 'ledger.jsonl'], outside: false, relative: true, unresolved: false });
  assert.equal(r('T').outside, true);
  assert.deepEqual(r("'data/state.json'"), { frags: ['data/state.json'], outside: false, relative: false, unresolved: false });
  assert.equal(r('p').unresolved, true, 'a parameter names no file');
  assert.equal(r("join(homedir(), '.x', 'y.json')").outside, true);
  assert.equal(r('`${dir}/out.json`').frags[0], '/out.json');
  assert.equal(r("'~/.cache/z.json'").outside, true);
});

test('analyse finds the sites in order with their lines, and resolves each path', () => {
  const src = "const STORE = join(homedir(), 'a.json');\nconst x = JSON.parse(readFileSync(STORE, 'utf8'));\nwriteFileSync(STORE, JSON.stringify(x, null, 1));\n";
  const a = analyse(src);
  assert.deepEqual(a.sites.map((s) => [s.kind, s.line, s.pathExpr, s.resolved.outside]), [['read', 2, 'STORE', true], ['write', 3, 'STORE', true]]);
  assert.equal(a.sites[1].valueExpr, 'x');
  assert.equal(src.slice(a.sites[1].start, a.sites[1].end), "writeFileSync(STORE, JSON.stringify(x, null, 1))");
});

test('applied twice, a transform changes nothing the second time; two sites on one line both go', () => {
  const src = "import fs from 'node:fs';\nconst a = JSON.parse(fs.readFileSync(A, 'utf8')), b = JSON.parse(fs.readFileSync(B, 'utf8'));\n";
  const once = transform(src, { decide: yes });
  assert.equal(once.wired.length, 2);
  assert.match(once.source, /const a = loadJson\(A\), b = loadJson\(B\);/);
  const twice = transform(once.source, { decide: yes });
  assert.equal(twice.source, once.source);
  assert.equal(parses(once.source), '');
});

test('shapes with the wrong number of arguments are left exactly alone', () => {
  const t = (s) => transform(s, { decide: yes }).source;
  for (const s of ["JSON.parse(readFileSync())", "JSON.parse(readFileSync(p, 'utf8', x))", "writeFileSync(f, JSON.stringify())", "writeFileSync(f, JSON.stringify(a, null, 2, 3))", "writeFileSync(f, JSON.stringify(a, replacerFn))", "writeFileSync(JSON.stringify(a))", "writeFileSync(f, JSON.stringify(a), 'utf8', x)", "writeFileSync(f, x + JSON.stringify(v))", "JSON.parse(x + readFileSync(p, 'utf8'))"]) assert.equal(t(s), s, s);
  assert.equal(transform("writeFile(f)", { decide: yes }).left.length, 0, 'a writeFile with no data is nothing to say about');
  assert.equal(transform("writeFile(f, text)", { decide: yes }).left.length, 0, 'an async write that is not JSON is not this tool\'s business');
});

test('resolveTarget follows a definition through brackets, braces and lines, and stops after three steps', () => {
  const src = "const A = join(HOME, [x, y].join('/'), { a: 1, b: 2 }.c, 'a-file.json');\nconst B = A;\nconst C = B;\nconst D = C;\nconst E = D;\nconst F = join(HOME,\n  'multi.json');\nconst G = HOME +\n  'op.json';\nconst H = 'plain.json'\nconst I = 'next.json'\n";
  assert.ok(resolveTarget('A', src).frags.includes('a-file.json'));
  assert.ok(resolveTarget('C', src).frags.includes('a-file.json'), 'two steps are followed');
  const d = resolveTarget('D', src);
  assert.equal(d.frags.includes('a-file.json'), false, 'three steps are not');
  assert.equal(d.unresolved, true);
  assert.ok(resolveTarget('F', src).frags.includes('multi.json'), 'a call that runs over two lines');
  assert.ok(resolveTarget('G', src).frags.includes('op.json'), 'a line that ends on an operator goes on');
  assert.deepEqual(resolveTarget('H', src).frags, ['plain.json'], 'a line that ends a definition ends it');
});

test('codeMask: a { or $ in template text is not a ${…}; braces inside one do not end it; an unterminated regex ends at its line', () => {
  const code = (s) => { const m = codeMask(s); return [...s].filter((_, i) => m[i]).join(''); };
  const a = code("g(`{ z( } $ y( ${h(1)} `)");
  assert.ok(a.includes('g(') && a.includes('h(1)'));
  assert.ok(!a.includes('z(') && !a.includes('y('));
  assert.ok(code("g(`${ {a: 1}.a + f(3) }`, h(2))").includes('f(3)'), 'code after an inner object, still inside the ${…}');
  const b = code("x = /abc\ncall(y)");
  assert.ok(b.includes('call(y)'), 'an unterminated regex does not swallow the next line');
  assert.ok(code("/a(/.test(s)").includes('.test(s)'), 'a regex at the very start of a file');
  assert.ok(!code("/a(/.test(s)").includes('a('));
  assert.ok(code("a = b / c(d) / e").includes('c(d)'), 'a division is not a regex');
});

test('the import goes at the top when code comes before the first import', () => {
  const r = transform("const x = 1;\nimport a from 'a';\nconst v = JSON.parse(readFileSync(p, 'utf8'));\n", { decide: yes }).source;
  assert.ok(r.startsWith("import { loadJson }"), r.slice(0, 60));
});

test('splitArgs and calls: empty arguments are dropped, brackets of every kind hold their commas, a call that never closes is skipped', () => {
  const s = "f(a, , b, [c, d], {e: 1, g: 2}, (h, i))", m = codeMask(s);
  assert.deepEqual(splitArgs(s, m, 2, s.length - 1).map((a) => a.text), ['a', 'b', '[c, d]', '{e: 1, g: 2}', '(h, i)']);
  assert.deepEqual(splitArgs('   ', codeMask('   '), 0, 3), []);
  assert.deepEqual(calls('readFileSync(a, b', codeMask('readFileSync(a, b'), 'readFileSync'), []);
  assert.deepEqual(calls('x(1, 2) y(3)', codeMask('x(1, 2) y(3)'), 'y').map((c) => c.args[0].text), ['3']);
});

test('a definition ends at the bracket that closes what it sat in', () => {
  const r = (src, id) => resolveTarget(id, src).frags;
  assert.deepEqual(r("foo(sent: 'a.json') + 'trailer.json'", 'sent'), ['a.json']);
  assert.deepEqual(r("[sent: 'b.json'] + 'trailer.json'", 'sent'), ['b.json']);
  assert.deepEqual(r("{ sent: 'c.json' } + 'trailer.json'", 'sent'), ['c.json']);
  assert.deepEqual(r("const sent = 'd.json'; const z = 'trailer.json';", 'sent'), ['d.json']);
});
