// sell.mjs: does the first screen sell? It reads the headline, the line under it, the numbers beside it and the buttons, and says
// what is missing. The rules are distilled from the copywriting, copy-editing and cro skills of coreyhaines31/marketingskills (MIT),
// written again here as checks, with this house's own rule on top: a hedge or a count of failures never stands in the headline.
//   first(html)            → { name, eyebrow, h1, sub, wins, buttons } the words a visitor meets before scrolling
//   tells(text)            → [name, ...] the shapes that make copy read as machine-written
//   sell(screen)           → { ok, rules: [{ id, name, ok, note }] }
//   report(result)         → those rules as lines to print
// Pure and total: anything that is not text reads as nothing.
const str = (x) => (typeof x === 'string' ? x : ''), list = (x) => (Array.isArray(x) ? x : []);
const words = (t) => str(t).match(/[\p{L}\p{N}][\p{L}\p{N}.,'’%×-]*/gu) || [];
export const LIMITS = Object.freeze({ headline: 12, line: 32 });
export const TELLS = Object.freeze([
  ['it is not this, it is that', /\b(?:it|this|that)(?:['’]s| is)(?: not|n['’]t)\b[^.!?]*[,.;] *(?:it|this|that)(?:['’]s| is)\b|\bnot (?:just|only|merely)\b|\bnot because\b/iu],
  ['a list of what it lacks', /\bno [\p{L}-]+(?: [\p{L}-]+)?[,.] (?:and )?no [\p{L}-]+/iu],
  ['a question it answers itself', /\b(?:the (?:result|catch|best part|secret|answer)|why does this matter)\?/iu],
  ['a drum roll before the point', /\b(?:the best part|here['’]s the (?:thing|secret)|one word|the truth is|the takeaway)\b/iu],
  ['a stock phrase', /in today['’]s|\bwhether you['’]re\b|\bsay (?:goodbye|hello) to\b|\breimagined\b|\bredefined\b|\bnext level\b|\bthe future of\b|\bunlock\b|\bunleash\b|\ball-in-one\b|\beverything you need\b/iu],
  ['a puffed-up word', /\b(?:seamless|robust|cutting-edge|innovative|revolutionary|game-chang\p{L}*|world-class|best-in-class|supercharge|empower\p{L}*|leverag\p{L}*|utili[sz]\p{L}*|holistic|synergy|paradigm|effortless\p{L}*)\b/iu],
  ['a long dash', /—|\s–\s/u],
]);
export const tells = (text) => TELLS.filter(([, re]) => re.test(str(text))).map(([name]) => name);
const WEAK = /^(?:submit|sign up|learn more|click here|get started|read more|more|go|open|enter|continue)$/iu;
const HEDGE = /\b(?:may|might|could|perhaps|possibly|hopefully|aims? to|tries to|not yet|experimental|prototype|demo|work in progress|in development|not (?:legal|financial|medical) advice|nothing more|honest about|limits? (?:first|stated)|misses|(?:kept|left|stay|claims?) in red|failures?)\b/iu, COUNT = /\b\d+ (?:claims? )?(?:passed|failed|green|red)\b/iu;
const strip = (h) => str(h).replace(/<(script|style|svg|template)\b[\s\S]*?<\/\1>/giu, ' ').replace(/<[^>]+>/gu, ' ').replace(/&amp;/gu, '&').replace(/&(?:nbsp|#160);/gu, ' ').replace(/&(?:mdash|#8212);/gu, '—').replace(/&(?:rarr|#8594);/gu, '→').replace(/&(?:rsquo|#39|#8217);/gu, '’').replace(/\s+/gu, ' ').trim();
export function first(html) {
  const h = str(html).replace(/<!--[\s\S]*?-->/gu, ''), at = h.search(/<h1\b/iu), end = at < 0 ? -1 : h.slice(at).search(/<\/(?:section|header)>/iu), rest = at < 0 ? '' : h.slice(at, end === -1 ? at + 9000 : at + end);
  const one = (re, from) => strip((re.exec(from) || [])[1]), all = (re) => [...rest.matchAll(re)].map((m) => strip(m[1])).filter(Boolean);
  return {
    name: one(/<title[^>]*>([\s\S]*?)<\/title>/iu, h).split(/\s[—·|:-]\s|:\s/u)[0],
    eyebrow: strip((/<p[^>]*class="[^"]*(?:eyebrow|kline|kicker)[^"]*"[^>]*>([\s\S]*?)<\/p>\s*$/iu.exec(h.slice(0, Math.max(0, at))) || [])[1]),
    h1: one(/<h1[^>]*>([\s\S]*?)<\/h1>/iu, rest), sub: all(/<p\b[^>]*>([\s\S]*?)<\/p>/giu)[0] || '',
    wins: strip(rest.replace(/<h1[\s\S]*?<\/h1>/iu, ' ')), buttons: all(/<(?:a|button)\b[^>]*>([\s\S]*?)<\/(?:a|button)>/giu),
  };
}
export function sell(screen) {
  const s = screen && typeof screen === 'object' ? screen : {}, h1 = str(s.h1).trim(), sub = str(s.sub).trim(), both = `${h1} ${sub}`, n = words(h1).length, m = words(sub).length, flat = (t) => str(t).toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
  const buttons = list(s.buttons).map((b) => str(b).replace(/[^\p{L}\p{N}\s'’]/gu, '').trim()).filter(Boolean), strong = buttons.filter((b) => !WEAK.test(b)), found = tells(both), soft = HEDGE.exec(both) || COUNT.exec(both);
  const rules = [], rule = (id, name, ok, note) => rules.push({ id, name, ok, note });
  const named = n > 0 && n < 5 && flat(h1) === flat(s.name);   // a title may repeat a real headline; a name is short
  rule('S1', 'What is it?', n >= 3 && n <= LIMITS.headline && !named, !h1 ? 'there is no headline' : named ? 'the headline is only the name' : `the headline is ${n} words (3 to ${LIMITS.headline})`);
  rule('S2', 'What do I get?', m >= 5 && m <= LIMITS.line, sub ? `the line under it is ${m} words (5 to ${LIMITS.line})` : 'there is no line under the headline');
  rule('S3', 'Where do I press?', strong.length > 0, strong.length ? `the button says “${strong[0]}”` : buttons.length ? `the button only says “${buttons[0]}”` : 'there is no button beside the headline');
  rule('S4', 'Proof beside the promise', /\d/u.test(`${both} ${str(s.wins)}`), /\d/u.test(`${both} ${str(s.wins)}`) ? 'a number stands on the first screen' : 'there is no number on the first screen');
  rule('S5', 'Sounds like a person', found.length === 0, found.length ? `it has ${found.join(', and ')}` : 'no tell found');
  rule('S6', 'Says it straight', !soft, soft ? `“${soft[0]}” stands in the headline or the line under it` : 'no hedge and no count of failures');
  return { ok: rules.every((r) => r.ok), rules };
}
export const report = (result) => list(result && result.rules).map((r) => `${r.ok ? 'PASS' : 'FAIL'} ${r.id} ${r.name} ${r.note}`);
