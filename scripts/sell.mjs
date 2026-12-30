// node scripts/sell.mjs <url | file | repo name> ... → does each first screen sell? Exit 1 when one does not.
import { readFileSync, existsSync } from 'node:fs';
import { first, sell, report } from '../src/sell.mjs';
const quiet = process.argv.includes('--quiet'), pages = process.argv.slice(2).filter((x) => !x.startsWith('--'));
const read = async (p) => (existsSync(p) ? readFileSync(p, 'utf8') : (await fetch(/^https?:/.test(p) ? p : `https://sjgant80-hub.github.io/${p}/`)).text());
let bad = 0;
for (const [p, html] of await Promise.all(pages.map(async (p) => [p, await read(p).catch((e) => String(e))]))) {
  const s = first(html), r = sell(s); if (!r.ok) bad++;
  console.log(`${r.ok ? 'SELLS' : 'FAILS'}  ${p}  “${s.h1}”`); if (!quiet || !r.ok) for (const x of report(r).filter((l) => !quiet || l.startsWith('FAIL'))) console.log('   ' + x);
}
console.log(`${pages.length - bad} of ${pages.length} first screens sell`); process.exit(bad ? 1 : 0);
