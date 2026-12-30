// check.mjs — hold a built page to the house standard, from the command line. Exits 1 when it fails.
//   node scripts/check.mjs <index.html> [more pages…]
import { readFileSync } from 'node:fs';
import STANDARD from '../src/standard.mjs';
import { first, sell } from '../src/sell.mjs';

const files = process.argv.slice(2);
if (files.length === 0) { console.error('usage: node scripts/check.mjs <index.html> [more pages…]'); process.exit(2); }
let bad = 0;
for (const f of files) {
  let html = '';
  try { html = readFileSync(f, 'utf8'); } catch { console.log(`FAIL ${f}: not a file that can be read`); bad++; continue; }
  const r = STANDARD.check(html);
  const s = sell(first(html));
  if (!r.pass || !s.ok) bad++;
  console.log(`${r.pass && s.ok ? 'PASS' : 'FAIL'} ${f} · ${r.measured.viewWords} words before a click, longest paragraph ${r.measured.longest}`);
  for (const x of r.rules) if (!x.pass) console.log(`  ${x.id} ${x.name}: ${x.why}`);
  for (const x of s.rules) if (!x.ok) console.log(`  ${x.id} ${x.name}: ${x.note}`);
}
process.exit(bad ? 1 : 0);
