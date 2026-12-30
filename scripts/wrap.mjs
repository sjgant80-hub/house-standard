// wrap.mjs — lift an old plain page into the crystal house:  node scripts/wrap.mjs <repo folder> [--check]
// It reads <repo>/page/legacy.html (the old page, kept whole) and <repo>/page/house.json (the front: what it does, its
// numbers, its button), and writes <repo>/index.html. --check: exits 1 when index.html is not what they build.
import { readFileSync, writeFileSync, mkdirSync, copyFileSync, cpSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { wrap } from './wrap-page.mjs';

const here = fileURLToPath(new URL('../', import.meta.url)), dir = process.argv[2];
if (!dir) { console.error('usage: node scripts/wrap.mjs <repo folder> [--check]'); process.exit(2); }
const page = wrap(readFileSync(join(dir, 'page/legacy.html'), 'utf8'), JSON.parse(readFileSync(join(dir, 'page/house.json'), 'utf8')), readFileSync(join(here, 'kit/house.css'), 'utf8'));
if (!page) { console.error('not wrapped: the old page has no body, or house.json has no headline'); process.exit(1); }
if (process.argv.includes('--check')) { const same = readFileSync(join(dir, 'index.html'), 'utf8') === page; console.log(same ? 'index.html is what it builds' : 'index.html is not what it builds'); process.exit(same ? 0 : 1); }
mkdirSync(join(dir, 'vendor/house'), { recursive: true });
for (const f of ['crystal.js', 'house.js', 'front.js']) copyFileSync(join(here, 'kit', f), join(dir, 'vendor/house', f));
cpSync(join(here, 'vendor/fonts'), join(dir, 'vendor/fonts'), { recursive: true });
writeFileSync(join(dir, 'index.html'), page);
console.log(`wrapped ${dir}: ${page.length} characters`);
