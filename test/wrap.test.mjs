import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { wrap, nodes, parts, lift, dark, KONOMI, DSI } from '../scripts/wrap-page.mjs';
import { check, measure } from '../src/standard.mjs';

const kit = readFileSync(new URL('../kit/house.css', import.meta.url), 'utf8');
const OLD = `<!DOCTYPE html><html><head><title>old</title><link rel="manifest" href="m.json"><link rel="stylesheet" href="x.css"><style>:root{--bg:#fff;--fg:#111;--accent:#00f}.card{color:var(--fg)}</style><script>window.a=1</script></head><body>
<div class="wrap"><header><h1>Old name</h1><p>${'word '.repeat(60)}</p><button id="theme">t</button></header>
<nav><a href="#x">x</a></nav>
<section id="tool"><h2>The tool</h2><p>${'long '.repeat(60)}</p><p>short</p><input id="q"><img src="a.png"><br></section>
loose words
<section id="more"><h2>More &amp; more</h2><div id="inner"><div>deep</div></div><p>after</p></section>
<p>tail of more</p>
<footer>old foot</footer></div><script>go('<div>')</script></body></html>`;
const C = { name: 'N', title: 'T "q"', description: 'D', eyebrow: 'E', h1: 'It <em>works.</em>', sub: 'Do it 5 times.', button: 'Go now', claim: 'c', use: 'u', light: true, glass: ['id="tool"'], titles: { 'The tool': 'x' }, steps: ['one', 'two'],
  stats: [{ n: '5', lab: 'l', src: 's.json', what: 'w' }, { n: '6', lab: 'l', src: 'r.json' }], stack: [{ name: 'A', line: 'a' }, { name: 'B', line: 'b', gold: true, tag: 'in build' }], record: ['r1', 'r2', 'r3'] };

test('nodes: every top element, once, whole, with loose words kept', () => {
  assert.deepEqual(nodes('<!-- <p>no</p> --><p>a</p>hi<br><div x="a>b"><div>b</div></div><img src=a>end').map((n) => [n.tag, n.inner]), [['p', 'a'], ['p', 'hi'], ['br', ''], ['div', '<div>b</div>'], ['img', ''], ['p', 'end']]);
  assert.deepEqual(nodes('<script>a("</p><p>")</script><p>x</p>').map((n) => n.html), ['<script>a("</p><p>")</script>', '<p>x</p>']);
  assert.deepEqual(nodes('<div><script>"</div>"</script></div><p>y</p>').map((n) => n.tag), ['div', 'p']);
  assert.equal(nodes('<script>open').at(0).inner, 'open'); assert.deepEqual(nodes('</p>'), []); assert.deepEqual(nodes('<svg/>x').map((n) => n.tag), ['svg', 'p']);
  assert.equal(nodes('<section id="a">b</section>')[0].open, '<section id="a">');
  assert.deepEqual(nodes('<STYLE>p{}</STYLE><P>a</P>').map((n) => n.tag)[1], 'p');
});
test('nodes: a stray close is not a part, and tags inside a style or a text box are only words', () => {
  assert.deepEqual(nodes('</p></p><p>a</p>').map((n) => n.html), ['<p>a</p>']);
  assert.deepEqual(nodes('<style>i:after{content:"<p>"}</style><textarea><div></textarea><p>x</p>').map((n) => n.tag), ['style', 'textarea', 'p']);
  assert.equal(nodes('<style>a').at(0).html, '<style>a');
});
test('wrap: a paragraph of 40 words stays on the glass and one of 41 folds; the parts are numbered from 01', () => {
  const at = (n) => wrap(`<body><section id="tool"><p>${'w '.repeat(n)}</p></section></body>`, C, kit).includes('How this works');
  assert.equal(at(40), false); assert.equal(at(41), true);
  assert.match(wrap(OLD, C, kit), /<div class="d">01<\/div>[\s\S]*<div class="d">02<\/div>/); assert.ok(wrap(OLD, { ...C, titles: null }, kit).includes('More &amp;amp; more'));
  assert.ok(wrap('<body><p>last words</p>', C, kit).includes('last words')); assert.ok(!wrap('<body><p>a</p></body><p>AFTER</p>', C, kit).includes('AFTER'));
  assert.ok(wrap('<meta http-equiv="X" content="y"><body>a', C, kit).includes('<meta http-equiv="X" content="y">'));
});
test('parts: wrappers open, everything else stays shut', () => {
  assert.deepEqual(parts('<main><div class="wrap x"><p>a</p><div class="card"><p>b</p></div></div></main><section class="wrap">c</section>').map((n) => n.open), ['<p>', '<div class="card">', '<section class="wrap">']);
});
test('lift: takes the element out whole, and only that one', () => {
  assert.deepEqual(lift('a<div id="k"><div>x</div></div>b', 'k'), ['<div id="k"><div>x</div></div>', 'ab']);
  assert.deepEqual(lift('<p>a</p>', 'k'), ['', '<p>a</p>']); assert.deepEqual(lift('<div id="k">', 'k'), ['', '<div id="k">']); assert.deepEqual(lift(null, 'k'), ['', '']);
});
test('dark: the old colour names get the house colours, and the kit keeps its own names', () => {
  const d = dark(':root{--bg:#fff;--ink:#000;--odd:1px;--spiral:#0a0}', ':root{--ink:#eee}');
  assert.equal(d, ':root{--bg:#040b13;--spiral:#49e8c8}\n.legacy{--bg:#040b13;--ink:#eaf3f8;--spiral:#49e8c8}');
  assert.equal(dark('p{}', ''), ''); assert.equal(dark(':root{--ink:1}', '--ink:2'), '.legacy{--ink:#eaf3f8}'); assert.equal(dark(null), '');
});
test('wrap: the new page passes the house standard, carries both credits twice, and loses nothing that works', () => {
  const h = wrap(OLD, C, kit), m = measure(h);
  assert.deepEqual(check(h).rules.filter((r) => !r.pass), []);
  assert.equal(h.split(KONOMI).length, 3); assert.equal(h.split(DSI).length, 3); assert.equal(m.controls, 2);   // one input, inside the glass and inside its section
  assert.equal((h.match(/<h1/g) || []).length, 1); assert.ok(h.includes('<h1>It <em>works.</em></h1>'));
  for (const s of ["go('<div>')", 'window.a=1', 'id="theme"', 'rel="manifest"', 'loose words', 'old foot', 'tail of more', '<title>T &quot;q&quot;</title>', '.legacy .card', '<li>one</li><li>two</li>', '>w</a>', '>the record</a>', 'srow gold', 'tag gd">in build', 'tag cy">tested', '<p>r1</p><p>r2</p>', 'href="#glass-wrap">Go now']) assert.ok(h.includes(s), s);
  for (const s of ['x.css', 'word word', '<nav>', 'undefined']) assert.ok(!h.includes(s), s);
  const glass = h.slice(h.indexOf('<div class="glass">'), h.indexOf('id="start-here"'));
  assert.ok(glass.includes('id="q"') && glass.includes('<summary>How this works</summary><p>long') && glass.includes('<p>short</p>') && !glass.includes('loose words'));
  assert.match(h, /<summary>More about it<\/summary><div class="legacy"><p>loose words<\/p><\/div>/);
  assert.match(h, /<summary>More &amp;amp; more<\/summary>[\s\S]{0,140}deep[\s\S]{0,80}tail of more/);
});
test('wrap: named folds, a tool of its own, a lifted part, another target, a dark page', () => {
  const h = wrap(OLD, { ...C, light: false, titles: { 'More &amp; more': 'Deeper' }, lift: ['inner', 'nope'], tool: '<button>mine</button>', go: '#x', css: '.z{}' }, kit);
  assert.ok(h.includes('<summary>Deeper</summary>') && h.includes('href="#x">Go now') && h.includes('.z{}') && !h.includes('.legacy{--bg:#040b13'));
  const glass = h.slice(h.indexOf('<div class="glass">'), h.indexOf('id="start-here"')); assert.ok(glass.startsWith('<div class="glass"><button>mine</button>') && glass.includes('deep')); assert.equal(h.split('id="inner"').length, 2);
});
test('wrap: garbage in, an empty string out, and never a throw', () => {
  for (const bad of [undefined, null, 5, '', 'x', {}, []]) { assert.equal(wrap(bad, C, kit), ''); assert.equal(wrap(OLD, bad, kit), ''); assert.ok(Array.isArray(nodes(bad))); }
  assert.ok(wrap('<body>a', { h1: 'x' }, null).includes('<h1>x</h1>'));
});
