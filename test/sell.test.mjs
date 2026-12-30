import test from 'node:test';
import assert from 'node:assert/strict';
import { LIMITS, TELLS, tells, first, sell, report } from '../src/sell.mjs';
const good = { name: 'Box', h1: 'Undo what your AI learned.', sub: 'Pick a moment and wind it back, with a receipt.', wins: '95% less', buttons: ['Wind one back'] };
const bad = (change) => sell({ ...good, ...change }).rules.filter((r) => !r.ok).map((r) => r.id), note = (id, change = {}) => sell({ ...good, ...change }).rules.find((r) => r.id === id).note;
const many = (n) => Array(n).fill('word').join(' ');
test('a first screen that sells passes all six, and says why', () => {
  const r = sell(good); assert.equal(r.ok, true); assert.deepEqual(r.rules.map((x) => x.id), ['S1', 'S2', 'S3', 'S4', 'S5', 'S6']);
  assert.deepEqual(report(r), ['PASS S1 What is it? the headline is 5 words (3 to 12)', 'PASS S2 What do I get? the line under it is 10 words (5 to 32)', 'PASS S3 Where do I press? the button says “Wind one back”', 'PASS S4 Proof beside the promise a number stands on the first screen', 'PASS S5 Sounds like a person no tell found', 'PASS S6 Says it straight no hedge and no count of failures']);
  assert.deepEqual(LIMITS, { headline: 12, line: 32 });
});
test('the headline says what it does, and is not the name', () => {
  assert.deepEqual(bad({ h1: '' }), ['S1']); assert.equal(note('S1', { h1: '' }), 'there is no headline');
  assert.deepEqual(bad({ h1: 'two words' }), ['S1']); assert.deepEqual(bad({ h1: 'now three words' }), []); assert.deepEqual(bad({ h1: many(12) }), []); assert.deepEqual(bad({ h1: many(13) }), ['S1']);
  assert.deepEqual(bad({ name: 'The Black Box', h1: 'The black-box!' }), ['S1']); assert.equal(note('S1', { name: 'The AI Box', h1: 'The AI Box' }), 'the headline is only the name');
  assert.deepEqual(bad({ name: 'one two three four', h1: 'One two three four' }), ['S1']); assert.deepEqual(bad({ name: good.h1 }), []); assert.deepEqual(bad({ name: '', h1: '...' }), ['S1']); assert.equal(note('S1', { name: '', h1: '...' }), 'the headline is 0 words (3 to 12)');
});
test('the line under it, the button and the proof', () => {
  assert.deepEqual(bad({ sub: '' }), ['S2']); assert.equal(note('S2', { sub: '' }), 'there is no line under the headline'); assert.deepEqual(bad({ sub: many(4) }), ['S2']); assert.deepEqual(bad({ sub: many(5) }), []); assert.deepEqual(bad({ sub: many(32) }), []); assert.deepEqual(bad({ sub: many(33) }), ['S2']);
  assert.deepEqual(bad({ buttons: [] }), ['S3']); assert.equal(note('S3', { buttons: ['→'] }), 'there is no button beside the headline'); assert.equal(note('S3', { buttons: ['Learn more →'] }), 'the button only says “Learn more”'); assert.deepEqual(bad({ buttons: ['Open', 'Load a file'] }), []); assert.deepEqual(bad({ buttons: 'Load' }), ['S3']);
  assert.deepEqual(bad({ wins: 'less' }), ['S4']); assert.equal(note('S4', { wins: null }), 'there is no number on the first screen'); assert.deepEqual(bad({ wins: '', h1: 'Review 12,000 pages today' }), []); assert.deepEqual(bad({ wins: '', sub: 'It reads 40 pages in one go.' }), []);
});
test('every tell is caught, and plain words are not', () => {
  const caught = { 'it is not this, it is that': ["It's not a tool, it's a teammate.", 'This isn’t a tool. This is a friend.', 'It is not slow; it is careful.', 'Not just fast.', 'Not only fast.', 'Not merely fast.', 'Not because it is hard.'], 'a list of what it lacks': ['No setup call, no templates.', 'No fees. No forms.', 'No setup, and no wait.'], 'a question it answers itself': ['The result? Faster.', 'Why does this matter? Trust.', 'The catch? None.'], 'a drum roll before the point': ["Here's the thing: it learns.", 'The truth is simple.', 'One word: speed.'], 'a stock phrase': ["In today's world", 'Whether you’re big or small', 'Say goodbye to bills', 'Search, reimagined', 'Unlock your files', 'An all-in-one kit', 'Everything you need today'], 'a puffed-up word': ['A robust kit', 'Seamless work', 'It empowers teams', 'We leverage it', 'Utilise it', 'Utilize it', 'A game-changer', 'Effortlessly quick'], 'a long dash': ['One AI — yours', 'One AI – yours'] };
  assert.deepEqual(Object.keys(caught), TELLS.map(([n]) => n));
  for (const [name, lines] of Object.entries(caught)) for (const l of lines) assert.ok(tells(l).includes(name), `${name}: ${l}`);
  for (const l of ['No card required.', 'It says no when the answer is not there.', 'Is your lock safe?', '2019–2024', 'It is not in your notes.', 'Your notes stay on your device.', 'The key is unlocked.']) assert.deepEqual(tells(l), [], l);
  assert.deepEqual(bad({ sub: 'A robust and seamless way — to do your work.' }), ['S5']); assert.equal(note('S5', { sub: 'A robust way to do it — today.' }), 'it has a puffed-up word, and a long dash'); assert.deepEqual(tells(null), []);
});
test('no hedge and no count of failures in the headline or the line under it', () => {
  assert.deepEqual(bad({ sub: 'It may help you find what you lost.' }), ['S6']); assert.equal(note('S6', { h1: 'A demo of a thing' }), '“demo” stands in the headline or the line under it'); assert.deepEqual(bad({ sub: 'Six claims sealed: 4 passed, 2 failed so far.' }), ['S6']); assert.deepEqual(bad({ sub: 'We ran it and 6 claims failed on the day.' }), ['S6']);
  assert.deepEqual(bad({ wins: '4 passed, 2 failed' }), []);
  for (const l of ['Know your rights today. Not legal advice.', 'It learns a pattern. Honest about the limits.', 'A sealed test of AI, failures kept in red.', 'We show you the misses beside the hits.', 'Hide a message in words. Limits first.', 'A small tool for you, and nothing more.']) assert.deepEqual(bad({ sub: l }), ['S6'], l);
  for (const l of ['A red flag goes up at 14 days.', 'Prove what is gone, in one click.']) assert.deepEqual(bad({ sub: l }), [], l);
});
test('first() reads the screen a visitor meets, and nothing further down', () => {
  const html = '<title>Box: undo it</title><header><p class="eyebrow">AI &amp; you</p>\n<h1>Undo <em>it</em> now</h1><!-- <p>old</p> --><p class="sub">Wind it&nbsp;back.</p><svg><text>9</text></svg><b>95%</b><a class="btn">Wind one &rarr;</a><button>Load</button></header><section><p>4 later</p><button>Later</button></section>';
  assert.deepEqual(first(html), { name: 'Box', eyebrow: 'AI & you', h1: 'Undo it now', sub: 'Wind it back.', wins: 'Wind it back. 95% Wind one → Load', buttons: ['Wind one →', 'Load'] });
  assert.equal(first('<title>The Box — undo it</title>').name, 'The Box'); assert.equal(first('<title>Black-Box</title>').name, 'Black-Box'); assert.equal(first('<h1>No end here</h1><p>It’s a line&mdash;yes&rsquo;s</p>').sub, 'It’s a line—yes’s');
  assert.equal(first('<h1>A</h1>' + 'x'.repeat(8990) + '<p>far</p>').sub, ''); assert.equal(first('<div>' + 'y'.repeat(50) + '</section><h1>B</h1><p>near</p></section><p>gone</p>').wins, 'near');
  assert.equal(first('<h1>B</h1><p>near</p></section><p>gone</p>').wins, 'near'); assert.equal(first('<p class="eyebrow">Hi</p>').eyebrow, '');
  for (const x of [null, undefined, 4, '', {}]) { assert.deepEqual(first(x), { name: '', eyebrow: '', h1: '', sub: '', wins: '', buttons: [] }); assert.equal(sell(x).ok, false); assert.deepEqual(report(x), []); }
});
