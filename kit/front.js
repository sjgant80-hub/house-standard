// front.js — the layer of a wrapped page: the crystal lit by the page's own parts, and folded parts that open for a link
import CRYSTAL from './crystal.js';
import { reveal, light, bindScroll } from './house.js';
const $ = (id) => document.getElementById(id), rows = [...document.querySelectorAll('#built-from .srow')];
const crystal = CRYSTAL.mount($('crystal'), { energy: 0.9 });
if (crystal && rows.length) {
  crystal.setFaces(Array.from({ length: CRYSTAL.FACES }, () => 1));
  crystal.onHover((i) => { const r = rows[i % rows.length]; $('facet').textContent = r.querySelector('b').textContent + ' · ' + r.querySelector('.tag').textContent; });
  bindScroll(crystal, 0.9);
}
reveal(document); light(document);
// a link to a part that is folded opens it first
const show = () => { let e = location.hash.length > 1 && document.getElementById(decodeURIComponent(location.hash.slice(1))); const t = e; for (; e; e = e.parentElement) if (e.tagName === 'DETAILS') e.open = true; if (t) t.scrollIntoView(); };
addEventListener('hashchange', show); if (location.hash) show();
