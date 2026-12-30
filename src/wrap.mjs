// wrap.mjs — an old plain page in, the same page inside the crystal house out. Nothing on the old page is thrown away
// and no script of its is touched: what a visitor presses goes on the glass, every other part folds behind a click,
// and the front says what it does, with its numbers and a button.
//   wrap(oldHtml, config, kitCss) → the new page        nodes(html) → the page's parts, in order
// Pure and total: no files, no network, and garbage in gives an empty string out.
import { scope } from '../scripts/retrofit.mjs';

export const KONOMI = 'Powered by the Konomi architecture, created by Thomas Frumkin.';
export const DSI = 'DSI (Distributed Synthetic Intelligence) and GEP by Gary W. Floyd, Lumiea Systems Research Division — ThunderStruck Service LLC.';
const VOID = /^(?:area|base|br|col|embed|hr|img|input|link|meta|source|track|wbr)$/;
const str = (x) => (typeof x === 'string' ? x : ''), list = (x) => (Array.isArray(x) ? x : []);
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const text = (s) => s.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();

// nodes(html) → [{ tag, open, inner, html }] for each element at the top of html; loose words between them are kept as p
export function nodes(html) {
  const s = str(html).replace(/<!--[\s\S]*?-->/g, ''), out = [];
  const re = /<(\/?)([a-zA-Z][\w-]*)\b((?:"[^"]*"|'[^']*'|[^>"'])*)>/g;
  let depth = 0, from = 0, start = 0, tag = '', open = '', last = 0;
  const loose = (a, b) => { const t = s.slice(a, b).replace(/<\/[^>]*>/g, '').trim(); if (t) out.push({ tag: 'p', open: '<p>', inner: t, html: `<p>${t}</p>` }); };
  for (let m = re.exec(s); m !== null; m = re.exec(s)) {
    const name = m[2].toLowerCase(), closed = VOID.test(name) || m[3].endsWith('/');
    if (m[1] === '' && (name === 'script' || name === 'style' || name === 'textarea')) {
      const end = s.toLowerCase().indexOf(`</${name}>`, re.lastIndex), stop = end === -1 ? s.length : end + name.length + 3;
      if (depth === 0) { loose(last, m.index); out.push({ tag: name, open: m[0], inner: s.slice(re.lastIndex, end === -1 ? s.length : end), html: s.slice(m.index, stop) }); last = stop; }
      re.lastIndex = stop; continue;
    }
    if (m[1] === '') {
      if (depth === 0) { loose(last, m.index); if (closed) { out.push({ tag: name, open: m[0], inner: '', html: m[0] }); last = re.lastIndex; continue; } start = m.index; from = re.lastIndex; tag = name; open = m[0]; }
      if (!closed) depth++;
    } else if (depth > 0) {
      depth--;
      if (depth === 0) { out.push({ tag, open, inner: s.slice(from, m.index), html: s.slice(start, re.lastIndex) }); last = re.lastIndex; }
    }
  }
  loose(last, s.length);
  return out;
}

// parts(html) → the nodes that hold something, with the page's own wrappers opened up
export const parts = (html) => nodes(html).flatMap((n) => (n.tag === 'main' || (n.tag === 'div' && /\bclass="(?:wrap|container|shell)\b/.test(n.open)) ? parts(n.inner) : [n]));

// dark(css) → the old page's own colour names, given the house's colours, for a page that was light
const ROLES = [[/bg|paper|page/, '#040b13'], [/card|panel|surface|soft-?bg/, '#08141f'], [/muted|dim|soft|sub|faint/, '#a9bac7'], [/line|border|rule/, 'rgba(174,190,203,.16)'], [/red|bad|cold|danger|fail/, '#ff6b6b'], [/frontier|gold|amber|learn|warn/, '#ffcf6a'], [/fg|ink|text/, '#eaf3f8'], [/accent|spiral|green|leaf|warm|ok|good/, '#49e8c8'], [/blue|ctl|link/, '#7db4ff']];
export function dark(css, kit = '') {
  const names = [...new Set([...str(css).matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]))], kept = new Set([...str(kit).matchAll(/(--[\w-]+)\s*:/g)].map((m) => m[1]));
  const set = names.map((n) => [n, (ROLES.find(([re]) => re.test(n)) || [])[1]]).filter((e) => e[1]);
  const line = (l) => l.map(([n, v]) => `${n}:${v}`).join(';');
  const own = set.filter(([n]) => !kept.has(n));
  return `${own.length ? `:root{${line(own)}}\n` : ''}${set.length ? `.legacy{${line(set)}}` : ''}`;
}

const heading = (n) => text((/<h[23]\b[^>]*>([\s\S]*?)<\/h[23]>/i.exec(n.html) || ['', ''])[1]);
const holds = (n, keys) => keys.some((k) => n.html.includes(k));
const plain = (h) => h.replace(/<h1\b([^>]*)>([\s\S]*?)<\/h1>/gi, '<p$1><b>$2</b></p>');
const fold = (title, inner) => `<details class="fold"><summary>${esc(title)}</summary><div class="legacy">${inner}</div></details>`;

// lift(html, id) → [the element that carries the id, the html without it]
export function lift(html, id) {
  const s = str(html), m = new RegExp(`<([a-z][\\w-]*)\\b[^>]*\\bid="${id}"[^>]*>`, 'i').exec(s);
  if (!m) return ['', s];
  const tags = new RegExp(`<(/?)${m[1]}\\b[^>]*>`, 'gi'); tags.lastIndex = m.index;
  let depth = 0;
  for (let g = tags.exec(s); g !== null; g = tags.exec(s)) { depth += g[1] ? -1 : 1; if (depth === 0) return [s.slice(m.index, tags.lastIndex), s.slice(0, m.index) + s.slice(tags.lastIndex)]; }
  return ['', s];
}
// brief(html) → the glass is for pressing: a long paragraph on it folds
const brief = (h) => h.replace(/<p\b[^>]*>[\s\S]*?<\/p>/gi, (p) => (text(p).split(' ').length > 40 ? `<details class="fold"><summary>How this works</summary>${p}</details>` : p));

export function wrap(old, config, kitCss) {
  const page = str(old).split('\r\n').join('\n'), c = config && typeof config === 'object' ? config : {}, at = page.search(/<body\b/i);
  if (at < 0 || !c.h1) return '';
  const head = page.slice(0, at), end = page.lastIndexOf('</body>'), inside = page.slice(page.indexOf('>', at) + 1, end === -1 ? page.length : end);
  const css = [...page.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/gi)].map((m) => m[1]).join('\n');
  const all = parts(inside).filter((n) => n.tag !== 'style'), scripts = all.filter((n) => n.tag === 'script').map((n) => n.html);
  const seen = all.filter((n) => n.tag !== 'script'), gone = seen.filter((n) => n.tag === 'header' || n.tag === 'nav' || /sr-only/.test(n.open)), foot = seen.filter((n) => n.tag === 'footer');
  const rest = seen.filter((n) => !gone.includes(n) && !foot.includes(n)), glass = rest.filter((n) => holds(n, list(c.glass)));
  const folds = [], lifted = [], named = Object(c.titles);
  for (const id of list(c.lift)) for (const n of rest) { const [piece, left] = lift(n.html, id); if (piece) { lifted.push(piece); n.html = left; break; } }
  for (const n of rest.filter((x) => !glass.includes(x))) { const h = heading(n); if (h || folds.length === 0) folds.push([named[h] || h || 'More about it', n.html]); else folds[folds.length - 1][1] += `\n${n.html}`; }
  // the old top bar: only what its scripts look for is kept, out of sight, and what a visitor presses goes on the glass
  const kept = gone.map((n) => n.html.replace(/<p\b(?![^>]*\bid=)[^>]*>[\s\S]*?<\/p>/gi, '')).filter((h) => /\sid="|sr-only/.test(h));
  const keepHead = (head.match(/<!-- FALL_KIT_BEGIN[\s\S]*?FALL_KIT_END v1 -->|<script\b(?![^>]*ld\+json)[\s\S]*?<\/script>|<script type="application\/ld\+json">[\s\S]*?<\/script>|<link\b[^>]*>|<meta (?:http-equiv|(?:property|name)="(?:og:|twitter:|theme-color))[^>]*>/gi) || []).filter((l) => !/rel="stylesheet"|fonts\./i.test(l));
  const stats = list(c.stats).map((s) => `<div class="stat reveal"><div class="n">${s.n}</div><div class="lab">${s.lab}</div><a class="src" href="${esc(s.src)}">${esc(s.what || 'the record')}</a></div>`).join('');
  const rows = list(c.stack).map((r, i) => `<div class="srow${r.gold ? ' gold' : ''}"><div class="d">${String(i + 1).padStart(2, '0')}</div><div class="nm"><b>${esc(r.name)}</b><span>${esc(r.line)}</span><span class="tag ${r.gold ? 'gd' : 'cy'}">${esc(r.tag || 'tested')}</span></div></div>`).join('\n      ');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${esc(c.title)}</title>
<meta name="description" content="${esc(c.description)}">
${keepHead.join('\n')}
<style>
${str(kitCss).trim()}
/* the old page's own styles, for its own content only */
${scope(css)}
${c.light ? dark(css, kitCss) : ''}
${LOCAL}
${str(c.css)}
</style>
</head>
<body>
<main id="top">
<header class="hero">
  <canvas id="crystal" role="img" aria-label="A crystal of faces. Each lit face is one part of this build."></canvas>
  <div class="hero-shade"></div>
  <div class="wrap hero-in">
    <p class="eyebrow reveal">${esc(c.eyebrow)}</p>
    <h1>${c.h1}</h1>
    <p class="lede reveal">${c.sub}</p>
    <div class="cta"><a class="btn primary" href="${esc(c.go || '#glass-wrap')}">${esc(c.button)}</a></div>
  </div>
  <p class="facet" id="facet" aria-live="polite">Each lit face is one part of it · point at the crystal</p>
</header>
<section class="pad" id="what-it-did"><div class="wrap">
  <p class="kline reveal">What it did</p>
  <h2 class="claim reveal">${c.claim}</h2>
  <div class="stats">${stats}</div>
</div></section>
<section class="pad proof" id="glass-wrap"><div class="wrap">
  <p class="kline reveal">Use it now, right here</p>
  <h2 class="claim reveal">${c.use}</h2>
  <div class="glass">${str(c.tool)}<div class="legacy">${brief(plain(lifted.concat(glass.map((n) => n.html)).join('\n')))}</div></div>
</div></section>
<section class="pad alt" id="start-here"><div class="wrap">
  <p class="kline reveal">Start here</p>
  <ol class="steps-now reveal">${list(c.steps).map((s) => `<li>${s}</li>`).join('')}</ol>
</div></section>
<section class="pad" id="built-from"><div class="wrap">
  <p class="kline reveal">How it is built</p>
  <h2 class="claim reveal">Small cubes that click together. <b>One job each.</b></h2>
  <div class="stack reveal">
      ${rows}</div>
  <p class="cap" style="margin-top:16px">${KONOMI} ${DSI}</p>
</div></section>
<section class="pad alt" id="go-deeper"><div class="wrap">
  <p class="kline reveal">Go deeper</p>
  ${folds.map(([t, h]) => fold(t, plain(h))).join('\n  ')}
  <details class="honest reveal"><summary>The full record</summary><div class="in">${list(c.record).map((p) => `<p>${p}</p>`).join('')}${foot.map((n) => `<div class="legacy">${plain(n.inner)}</div>`).join('')}</div></details>
</div></section>
<footer><div class="wrap frow">
  <div><div class="brand">${esc(c.name)}</div><div class="fnote">Built by Kar · supplied by <a href="https://www.ai-nativesolutions.com">AI Native Solutions</a><br>${KONOMI}<br>${DSI}</div></div>
</div></footer>
</main>
${kept.length ? `<div hidden>${plain(kept.join('\n'))}</div>` : ''}
${scripts.join('\n')}
<script type="module" src="vendor/house/front.js"></script>
</body>
</html>
`;
}

const LOCAL = `.steps-now{margin:0;padding-left:1.2em;color:var(--soft)}.steps-now li{margin:.4em 0}
.proof .glass{text-align:left}.proof .claim{margin-inline:auto}.legacy{overflow-wrap:anywhere}.legacy table{max-width:100%}.legacy pre{white-space:pre-wrap}
.legacy h2,.legacy h3{color:#eaf3f8}
details.fold{border:1px solid rgba(174,190,203,.14);border-radius:12px;margin:10px 0;background:rgba(8,19,32,.6)}
details.fold>summary{padding:14px 16px;cursor:pointer;font-weight:600;min-height:44px;display:flex;align-items:center}
details.fold>.legacy{padding:0 16px 16px;overflow-x:auto}`;
