// light-dict-scan.mjs — which repositories hold a byte-exact copy of a given file (here: the withdrawn LIGHT dictionary v1), found by the git blob hash in each
// repository's tree, so a copy under any name or folder is found and nothing is cloned.
//   node scripts/light-dict-scan.mjs --repos <gh repo list json> --file <path of the file> --out <jsonl> [--owner sjgant80-hub]
// A tree that GitHub reports as truncated is listed as "truncated" (its copies, if any, are not ruled out). Resumable: repositories already in --out are skipped.
import { readFileSync, appendFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';

export const blobSha = (buf) => createHash('sha1').update(Buffer.concat([Buffer.from(`blob ${buf.length}\0`), buf])).digest('hex');

export function scan({ repos, want, out, owner = 'sjgant80-hub' }) {
  const done = new Set(existsSync(out) ? readFileSync(out, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l).name) : []);
  let n = 0;
  for (const r of repos) {
    if (done.has(r.name)) continue;
    const row = { name: r.name, private: !!r.isPrivate, archived: !!r.isArchived, fork: !!r.isFork, hits: [] };
    const g = spawnSync('gh', ['api', `repos/${owner}/${r.name}/git/trees/HEAD?recursive=1`], { encoding: 'utf8', timeout: 90000, maxBuffer: 256 << 20 });
    if (g.status !== 0) { row.error = (g.stderr || '').trim().split('\n')[0].slice(0, 120); }
    else { try { const j = JSON.parse(g.stdout); row.truncated = !!j.truncated; row.hits = (j.tree || []).filter((t) => t.type === 'blob' && want.has(t.sha)).map((t) => t.path); } catch { row.error = 'unreadable tree'; } }
    appendFileSync(out, JSON.stringify(row) + '\n');
    n++;
  }
  return n;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const a = process.argv.slice(2), opt = (k, d) => { const i = a.indexOf(k); return i >= 0 ? a[i + 1] : d; };
  const want = new Set(opt('--file').split(',').map((f) => blobSha(readFileSync(f))));
  console.log('looking for blob', [...want].join(','), '; scanned this run:', scan({ repos: JSON.parse(readFileSync(opt('--repos'), 'utf8')), want, out: opt('--out'), owner: opt('--owner', 'sjgant80-hub') }));
}
