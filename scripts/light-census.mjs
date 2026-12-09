// light-census.mjs — the census of the estate's organs, by FIXED patterns (no model): which repositories keep a store or speak on a channel,
// and how far LIGHT reaches into them. Run once before the ripple (C0, sealed) and once after (C1).
//   node scripts/light-census.mjs --repos <gh repo list json> --out <state folder> [--work <clone folder>] [--concurrency 4] [--limit N] [--only a,b]
//   node scripts/light-census.mjs --summary <state folder>          print the counts from the rows already read
// A repository is cloned shallow into the work folder, its git-tracked source read by the rules below, and the clone removed. The rows
// (census.jsonl, one per repository, resumable) name repositories and stay local; only counts are published.
//
// THE RULE (v2, sealed with C0). Over git-tracked .mjs .js .cjs .ts .html .htm files under 1 MB, excluding vendor/, node_modules/, .github/, dist/,
// build/, minified files and tests:
//   nodeStore     writes JSON to disk: a writeFile/writeFileSync/appendFile/appendFileSync call in a file that also holds JSON.stringify or a .json/.jsonl name
//   nodeRead      JSON.parse(readFileSync(…))                   (a reader; a store only when something writes)
//   browserStore  indexedDB, localStorage or sessionStorage
//   channel       RTCPeerConnection, new WebSocket(, BroadcastChannel(, or a node-to-node /immune/share
//   light         vendored LIGHT: light/ or vendor/light/ codec, packet, vault or the store shim
// class: node-store (has nodeStore) · browser-store (browser only) · channel (a channel only) · none.  An organ is any class but none.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { readFileSync, writeFileSync, appendFileSync, existsSync, rmSync, mkdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const run = promisify(execFile);
export const CODE = /\.(mjs|js|cjs|ts|html?)$/i;
export const SKIP = /(^|\/)(vendor|node_modules|\.github|dist|build|test|tests|__tests__|\.git)\/|\.min\.js$|\.test\.[mc]?[jt]s$|\.spec\.[mc]?[jt]s$/i;
export const SIGNS = {
  nodeStoreCall: /\b(?:writeFileSync|appendFileSync|writeFile|appendFile)\s*\(/,
  jsonish: /JSON\.stringify|\.jsonl?\b/,
  streamJsonl: /createWriteStream\([^)]*\.jsonl/,
  nodeRead: /JSON\.parse\(\s*(?:fs\.|fsp\.|fsPromises\.)?(?:await\s+)?readFile(?:Sync)?\(/,
  browserStore: /\b(?:indexedDB|localStorage|sessionStorage)\b/,
  channel: /\bRTCPeerConnection\b|\bnew WebSocket\(|\bBroadcastChannel\(|\/immune\/share/,
  light: /(?:^|[/'"])(?:vendor\/)?light\/(?:codec|packet|vault|light-store)\.mjs['"]|light-store\.mjs['"]/m,
};

/** signsOf(path, text) → which of the signs this one file shows */
export function signsOf(path, text) {
  const html = /\.html?$/i.test(path);
  return {
    nodeStore: !html && ((SIGNS.nodeStoreCall.test(text) && SIGNS.jsonish.test(text)) || SIGNS.streamJsonl.test(text)),
    nodeRead: !html && SIGNS.nodeRead.test(text),
    browserStore: SIGNS.browserStore.test(text),
    channel: SIGNS.channel.test(text),
    light: SIGNS.light.test(text),
  };
}
export const classOf = (s) => (s.nodeStore ? 'node-store' : s.browserStore ? 'browser-store' : s.channel ? 'channel' : 'none');

/** scanDir(dir) → { files, signs, sites, class, pkg, workflows } read from the git-tracked files of a working copy */
export async function scanDir(dir) {
  const ls = await run('git', ['-C', dir, 'ls-files', '-z'], { maxBuffer: 256 << 20 });
  const all = ls.stdout.split('\0').filter(Boolean);
  const signs = { nodeStore: false, nodeRead: false, browserStore: false, channel: false, light: false }, sites = [], names = new Set();
  let read = 0;
  for (const f of all) {
    if (!CODE.test(f) || SKIP.test(f)) { if (/(^|\/)(vendor\/)?light\/(codec|packet|vault|light-store)\.mjs$/.test(f)) signs.light = true; continue; }
    let st; try { st = statSync(join(dir, f)); } catch { continue; }
    if (!st.isFile() || st.size > 1 << 20) continue;
    let t; try { t = readFileSync(join(dir, f), 'utf8'); } catch { continue; }
    read++;
    const s = signsOf(f, t);
    for (const k of Object.keys(signs)) if (s[k]) signs[k] = true;
    if ((s.nodeStore || s.nodeRead) && sites.length < 40) sites.push({ f, w: s.nodeStore, r: s.nodeRead });
    // the .json / .jsonl names this code mentions: a store another repository also names may be read there, so it is not wired from here
    if ((s.nodeStore || s.nodeRead) && names.size < 80) for (const m of t.matchAll(/['"`]([\w.\-/${}]*?[\w\-]+\.jsonl?)['"`]/g)) names.add(m[1].split('/').pop());
  }
  let pkg = null;
  try { const j = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8')); pkg = { type: j.type || 'commonjs', test: (j.scripts && j.scripts.test) || '' }; } catch { /* no package.json */ }
  const workflows = all.filter((f) => /^\.github\/workflows\/.+\.ya?ml$/.test(f));
  return { files: all.length, read, signs, sites, names: [...names].sort(), class: classOf(signs), pkg, workflows: workflows.length };
}

const rm = (d) => { try { rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); } catch { /* left for the next sweep */ } };

export async function census({ repos, out, work, concurrency = 4, limit = Infinity, only = null, owner = 'sjgant80-hub', maxKb = 400000 }) {
  mkdirSync(out, { recursive: true }); mkdirSync(work, { recursive: true });
  const file = join(out, 'census.jsonl');
  const done = new Set(existsSync(file) ? readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).name) : []);
  const todo = repos.filter((r) => !done.has(r.name) && (!only || only.includes(r.name))).slice(0, limit);
  let i = 0, n = 0;
  const one = async (r) => {
    const row = { name: r.name, private: !!r.isPrivate, archived: !!r.isArchived, fork: !!r.isFork, kb: r.diskUsage || 0, at: new Date().toISOString() };
    const dir = join(work, 'c-' + r.name);
    try {
      if (!r.defaultBranchRef) Object.assign(row, { scanned: false, why: 'empty repository', class: 'none' });
      else if ((r.diskUsage || 0) > maxKb) Object.assign(row, { scanned: false, why: `too large to clone for the census (${Math.round(r.diskUsage / 1024)} MB)`, class: 'unread' });
      else {
        rm(dir);
        await run('git', ['-c', 'core.autocrlf=false', 'clone', '-q', '--depth', '1', '--no-tags', '--single-branch', `https://github.com/${owner}/${r.name}.git`, dir], { timeout: 240000, maxBuffer: 64 << 20 });
        Object.assign(row, { scanned: true }, await scanDir(dir));
      }
    } catch (e) { Object.assign(row, { scanned: false, why: 'clone or read failed: ' + String(e.message || e).split('\n')[0].slice(0, 160), class: 'unread' }); }
    rm(dir);
    appendFileSync(file, JSON.stringify(row) + '\n');
    n++;
  };
  const worker = async () => { while (i < todo.length) { const r = todo[i++]; await one(r); if (n % 25 === 0) console.log(`census ${n}/${todo.length}`); } };
  await Promise.all(Array.from({ length: concurrency }, worker));
  return n;
}

/** summarize(rows) → the counts that are published (no names) */
export function summarize(rows) {
  const by = (f) => rows.filter(f).length;
  const organ = (r) => r.class === 'node-store' || r.class === 'browser-store' || r.class === 'channel';
  return {
    repos: rows.length, private: by((r) => r.private), archived: by((r) => r.archived), empty: by((r) => r.why === 'empty repository'),
    read: by((r) => r.scanned), unread: by((r) => !r.scanned && r.why !== 'empty repository'),
    organs: by(organ), nodeStore: by((r) => r.class === 'node-store'), browserStore: by((r) => r.class === 'browser-store'), channelOnly: by((r) => r.class === 'channel'),
    organsPrivate: by((r) => organ(r) && r.private), organsArchived: by((r) => organ(r) && r.archived),
    organsLight: by((r) => organ(r) && r.signs && r.signs.light),
    nodeStoreLive: by((r) => r.class === 'node-store' && !r.archived),
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
  if (a.includes('--summary')) {
    const f = join(opt('--summary'), 'census.jsonl');
    console.log(JSON.stringify(summarize(readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))), null, 1));
  } else {
    const repos = JSON.parse(readFileSync(opt('--repos'), 'utf8'));
    const n = await census({ repos, out: opt('--out'), work: opt('--work', join(opt('--out'), 'work')), concurrency: Number(opt('--concurrency', 4)), limit: Number(opt('--limit', Infinity)), only: opt('--only') ? opt('--only').split(',') : null });
    console.log('read', n, 'repositories this run');
  }
}
