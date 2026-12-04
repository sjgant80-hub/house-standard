// genome-spec.mjs — the contract a self-rolling build fills in, and the guard on its rail.
//
// A build that makes its own next version is given five things, and no more:
//   seed             version 1: the smallest build that runs and passes its own gate
//   fitness          what "better" means, as a number that one named checker file works out
//   controls         the four checks every version must beat, on every round, each its own file: the version before it,
//                    clones of it, plain extra training, and a check from outside
//   mutable_surface  the files the next version may change
//   stop             when the rolling ends: a hard count of rounds, and a count of rounds with no gain
//
// THE RAIL: the gate sits outside what the loop may change. A loop that can edit its own judge will cheat it.
//   validate(spec)          refuses a spec that leaves any judge, the spec itself, the constitution or the files that
//                           decide what runs (ALWAYS) inside the mutable surface, one whose controls are not four separate
//                           files, and one with no stop. Given an `imports` reader, it also refuses a judge that imports a
//                           file the loop may change, or one that is not pinned.
//   guard(spec, changed)    rules on one proposed change, by name: every changed file inside the surface, outside all that
//                           is protected, and never a name that decides what runs, at any depth.
//   pinnable(spec)          everything the seal must pin: each judge, the spec, the constitution, every ALWAYS name, and
//                           "." (the top of the repository). A name can be written through a link; a pin cannot be fooled
//                           by one, so the pins, read again each round, are what holds the rail.
//   seal(spec, pins)        hashes the spec with those pins. verify(sealed, held) is true only when the seal is whole AND
//                           its hash is the one held where the loop cannot reach. pinned(sealed, now) says what moved.
//   waits(spec, act)        true unless the act is a plain edit: every other act stops for a person.
//
// What the contract asks of the hands that use it, because code cannot check it here:
//   · a judge runs the build in a process of its own: it never imports a file the loop may change (enforced when an
//     imports reader is given), and the engine never loads the build's code into its own process;
//   · a change list comes from the engine's own look at the whole tree, ignored files included, never the proposer's
//     word; an imports reader returns real paths, never the path through a link;
//   · the hash a seal is checked against is kept outside the loop's reach: a commit, a page, a person's record.
// Every function takes one plain-data snapshot of what it is given and works only on that, so a value that answers
// differently on each read is read once. Nothing here throws on bad input: a bad spec is refused with its faults listed.

const freeze = (x) => Object.freeze(x);
export const CONTROLS = freeze(['previous', 'clones', 'plain-training', 'external']);
// acts that stop for a person: these always, and in fact every act but a plain edit (see waits)
export const PERSON = freeze(['new-weights', 'publish', 'pay', 'delete']);
export const FREE = freeze(['edit']);
// never the loop's to change, whatever a spec says: the history, the CI, and every file that decides what runs or how
export const ALWAYS = freeze(['.git', '.github', '.gitlab-ci.yml', '.circleci', '.husky', '.gitattributes', '.gitmodules', 'node_modules', 'package.json', 'package-lock.json', 'npm-shrinkwrap.json', '.npmrc', '.yarnrc', '.yarnrc.yml', '.yarn', 'yarn.lock', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', '.pnpmfile.cjs', 'bun.lockb', 'bunfig.toml', 'deno.json', 'deno.jsonc', 'import_map.json', '.nvmrc', '.node-version', '.tool-versions', 'tsconfig.json', 'jsconfig.json', '.babelrc', '.mocharc.json', 'makefile', 'dockerfile']);
// names that decide what runs wherever they sit, not only at the top
export const ANY_DEPTH = freeze(['.git', 'node_modules', 'package.json', 'package-lock.json', '.npmrc']);
// a top-level name that matches one of these is held like an ALWAYS name (by guard: it cannot be listed one by one)
const ALWAYS_LIKE = [/^\.env(\.|$)/, /^[a-z0-9_-]+\.config\.(js|cjs|mjs|ts|cts|mts|json)$/, /^\.mocharc/, /^\.babelrc/];
export const ABSENT = 'absent';
export const MAX_ROUNDS = 1000;
export const MAX_LIST = 1000;
const MAX_CHANGED = 10000, MAX_FILES = 5000, MAX_EDGES = 50000;

const KEYS = ['genome', 'name', 'self', 'seed', 'fitness', 'controls', 'mutable_surface', 'subject', 'constitution', 'stop'];
const INNER = { seed: ['version', 'gate'], fitness: ['metric', 'direction', 'checker', 'min_gain'], stop: ['rounds', 'flat', 'spend', 'person'], spend: ['limit', 'unit'], control: ['kind', 'checker'] };
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isText = (x) => typeof x === 'string' && x.trim().length > 0 && x.length <= 400;
const SEG = /^[A-Za-z0-9._-]+$/;
const HEX = /^[0-9a-f]{64}$/;
const DEVICE = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])(\.|$)/i;   // names Windows sends to a device, not a file

/** canon(x) → one text for one value: keys in order, no spaces. null for anything that is not plain JSON data: a value
 *  JSON cannot carry, a getter, an object with its own prototype, an array with a hole or an extra key, a loop. */
export function canon(x) {
  const walk = (v, depth) => {
    if (depth > 40) throw new Error('too deep');
    if (v === null || typeof v === 'boolean' || typeof v === 'string') return JSON.stringify(v);
    if (typeof v === 'number') { if (!Number.isFinite(v)) throw new Error('not a number JSON carries'); return JSON.stringify(v); }
    if (typeof v !== 'object') throw new Error('not JSON');
    const proto = Object.getPrototypeOf(v), keys = Reflect.ownKeys(v);
    // an own data property, or a throw (a missing one throws on its own when asked for its value)
    const value = (k) => { const d = Object.getOwnPropertyDescriptor(v, k); if (!('value' in d) || (!Array.isArray(v) && !d.enumerable)) throw new Error('not plain data'); return d.value; };
    if (Array.isArray(v)) {
      if (proto !== Array.prototype || keys.length !== v.length + 1) throw new Error('an array with a hole, or more than its items');
      const out = [];
      for (let i = 0; i < v.length; i++) out.push(walk(value(String(i)), depth + 1));
      return '[' + out.join(',') + ']';
    }
    if ((proto !== Object.prototype && proto !== null) || keys.some((k) => typeof k !== 'string')) throw new Error('not plain data');
    return '{' + keys.slice().sort().map((k) => JSON.stringify(k) + ':' + walk(value(k), depth + 1)).join(',') + '}';
  };
  try { return walk(x, 0); } catch { return null; }
}

/** plain(x) → a plain-data copy of x, read once; undefined when x is not plain JSON data. */
export function plain(x) { const t = canon(x); return t === null ? undefined : JSON.parse(t); }

/** norm(p) → { key, dir } for a path inside the repository, or null. The grammar is narrow on purpose, so two spellings
 *  cannot name one file: plain letters, digits, dot, dash and underscore, parts joined by "/", no "." or ".." part, no
 *  part ending in a dot, no device name, no backslash, no pattern. A trailing "/" names a folder. Case is folded. */
export function norm(p) {
  if (typeof p !== 'string' || p.length === 0 || p.length > 240) return null;
  const dir = p.endsWith('/'), parts = (dir ? p.slice(0, -1) : p).split('/');
  for (const s of parts) if (!SEG.test(s) || s.endsWith('.') || DEVICE.test(s)) return null;   // "." and ".." end in a dot too
  return { key: parts.join('/').toLowerCase(), dir };
}

/** covers(a, b): a names b, or a folder that holds b, said of names alone. overlap: either covers the other. */
export function covers(a, b) {
  const x = norm(a), y = norm(b);
  return x !== null && y !== null && (x.key === y.key || y.key.startsWith(x.key + '/'));
}
export const overlap = (a, b) => covers(a, b) || covers(b, a);
const keyCovers = (x, y) => x === y || y.startsWith(x + '/');
const file = (p) => { const n = norm(p); return n !== null && !n.dir; };
const show = (x) => (typeof x === 'string' ? x.slice(0, 240) : '(not text)');
/** deep(key) → the name that decides what runs, when one sits anywhere in the path, else null. */
const deep = (key) => key.split('/').find((s) => ANY_DEPTH.includes(s)) || null;
const alwaysLike = (key) => { const top = key.split('/')[0]; return ALWAYS_LIKE.some((re) => re.test(top)) ? top : null; };

// the protected entries of a plain spec, each with what it is; bad paths are left out here and reported by validate()
const JUDGE = 'judge', ALL = 'always';
function guarded(s) {
  const out = ALWAYS.map((path) => ({ path, what: 'always protected', kind: ALL }));
  if (!isObj(s)) return out;
  const add = (path, what, kind) => { if (norm(path)) out.push({ path, what, kind }); };
  if (isObj(s.fitness)) add(s.fitness.checker, 'the fitness checker', JUDGE);
  if (Array.isArray(s.controls)) for (const c of s.controls) if (isObj(c)) add(c.checker, 'the check against ' + show(c.kind), JUDGE);
  if (isObj(s.seed)) add(s.seed.gate, 'the gate of the seed', JUDGE);
  add(s.self, 'the spec itself', 'self');
  if (Array.isArray(s.constitution)) for (const p of s.constitution) add(p, 'the constitution', 'constitution');
  return out;
}

/** protectedOf(spec) → every path the loop may never change, each with what it is. */
export function protectedOf(spec) {
  try { return guarded(plain(spec)).map(({ path, what }) => ({ path, what })); } catch { return ALWAYS.map((path) => ({ path, what: 'always protected' })); }
}

function check(s, opts) {
  const faults = [], said = new Set(), say = (code, at, why) => { const k = code + ' ' + at + ' ' + why; if (!said.has(k)) { said.add(k); faults.push({ code, at, why }); } };
  if (!isObj(s)) return [{ code: 'not-a-spec', at: '', why: 'a spec is an object of plain data' }];
  const strict = (obj, allowed, at) => { for (const k of Object.keys(obj)) if (!allowed.includes(k)) say('unknown-key', at + k, 'a spec holds only what the contract names'); };
  strict(s, KEYS, '');
  if (s.genome !== '1') say('format', 'genome', 'this kernel reads format "1"');
  if (!isText(s.name)) say('no-name', 'name', 'the build has a name');
  if (!file(s.self)) say('no-self', 'self', 'the spec says where its own file is, so that file can be protected');

  if (!isObj(s.seed)) say('no-seed', 'seed', 'a spec starts from a seed that runs');
  else {
    strict(s.seed, INNER.seed, 'seed.');
    if (!isText(s.seed.version)) say('no-seed', 'seed.version', 'the seed has a version');
    if (!file(s.seed.gate)) say('no-seed-gate', 'seed.gate', 'the seed names the file of its own gate');
  }
  if (!isObj(s.fitness)) say('no-fitness', 'fitness', 'a spec says what better means');
  else {
    strict(s.fitness, INNER.fitness, 'fitness.');
    if (!isText(s.fitness.metric)) say('no-fitness', 'fitness.metric', 'better is a named number');
    if (s.fitness.direction !== 'higher' && s.fitness.direction !== 'lower') say('no-direction', 'fitness.direction', 'better is higher or lower');
    if (!file(s.fitness.checker)) say('no-checker', 'fitness.checker', 'one named file works the number out');
    if (s.fitness.min_gain !== undefined && !(Number.isFinite(s.fitness.min_gain) && s.fitness.min_gain >= 0)) say('bad-gain', 'fitness.min_gain', 'the smallest gain that counts is a number, zero or more');
  }

  // the four controls: all of them, each once, each its own file; only the check against the last version may be the
  // fitness checker, and none may be the seed's own gate
  const judgeKey = isObj(s.fitness) && file(s.fitness.checker) ? norm(s.fitness.checker).key : null;
  const gateKey = isObj(s.seed) && file(s.seed.gate) ? norm(s.seed.gate).key : null;
  const controlKey = {};
  if (!Array.isArray(s.controls)) say('no-controls', 'controls', 'the four controls ride on every round');
  else if (s.controls.length > MAX_LIST) say('too-long', 'controls', 'at most ' + MAX_LIST + ' entries');
  else {
    const seen = [];
    s.controls.forEach((c, i) => {
      const at = 'controls[' + i + ']';
      if (!isObj(c)) { say('bad-control', at, 'a control is an object'); return; }
      strict(c, INNER.control, at + '.');
      if (!CONTROLS.includes(c.kind)) { say('bad-control', at + '.kind', 'a control is one of: ' + CONTROLS.join(', ')); return; }
      if (seen.includes(c.kind)) { say('control-twice', at + '.kind', 'each control is named once'); return; }
      seen.push(c.kind);
      if (!file(c.checker)) { say('no-checker', at + '.checker', 'each control names the file that runs it'); return; }
      controlKey[c.kind] = norm(c.checker).key;
    });
    for (const k of CONTROLS) if (!seen.includes(k)) say('control-missing', 'controls', 'no control against: ' + k);
    for (const k of CONTROLS) {
      const key = controlKey[k];
      if (key === undefined) continue;
      if (k !== 'previous' && key === judgeKey) say('control-is-the-judge', 'controls', 'the check against ' + k + ' is the fitness checker again: it must be a file of its own');
      if (key === gateKey) say('control-is-the-seed-gate', 'controls', 'the check against ' + k + ' is the seed\'s own gate: it must be a file of its own');
    }
    const byFile = {};
    for (const k of CONTROLS) if (controlKey[k] !== undefined) (byFile[controlKey[k]] ||= []).push(k);
    for (const [key, kinds] of Object.entries(byFile)) if (kinds.length > 1) say('controls-share-a-file', 'controls', kinds.join(' and ') + ' are one file (' + key + '): four controls are four files');
  }

  const paths = (list, at, need) => {
    if (list === undefined && !need) return [];
    if (!Array.isArray(list)) { say(need ? 'no-surface' : 'bad-list', at, need ? 'at least one path the loop may change' : 'a list of paths'); return []; }
    if (list.length > MAX_LIST) { say('too-long', at, 'at most ' + MAX_LIST + ' entries'); return []; }
    const good = list.filter((p, i) => { if (norm(p)) return true; say('bad-path', at + '[' + i + ']', 'not a plain path inside the repository: no pattern, no "..", no backslash, no device name'); return false; });
    if (need && good.length === 0 && list.length === 0) say('no-surface', at, 'at least one path the loop may change');
    return good;
  };
  const surface = paths(s.mutable_surface, 'mutable_surface', true);
  paths(s.constitution, 'constitution', false);
  const subject = paths(s.subject, 'subject', false);
  for (const p of subject) {
    if (!file(p)) say('subject-not-a-file', 'subject', p + ' is a folder: name the files themselves');
    else if (!surface.some((m) => covers(m, p))) say('subject-not-mutable', 'subject', p + ' is not inside the mutable surface');
  }

  if (!isObj(s.stop)) say('no-stop', 'stop', 'a spec with no stop would roll for ever');
  else {
    strict(s.stop, INNER.stop, 'stop.');
    const r = s.stop.rounds, f = s.stop.flat, hard = Number.isInteger(r) && r >= 1 && r <= MAX_ROUNDS;
    if (!hard) say('no-stop', 'stop.rounds', 'a hard count of rounds, from 1 to ' + MAX_ROUNDS);
    if (!(Number.isInteger(f) && f >= 1)) say('no-stop', 'stop.flat', 'the count of rounds with no gain that ends the roll, 1 or more');
    else if (hard && f > r) say('no-stop', 'stop.flat', 'the count of flat rounds cannot pass the hard count');
    if (s.stop.spend !== undefined) {
      const sp = s.stop.spend;
      if (!isObj(sp)) say('bad-spend', 'stop.spend', 'a spend wall is a limit and its unit');
      else { strict(sp, INNER.spend, 'stop.spend.'); if (!(Number.isFinite(sp.limit) && sp.limit >= 0) || !isText(sp.unit)) say('bad-spend', 'stop.spend', 'a spend wall is a limit, zero or more, and its unit'); }
    }
    if (s.stop.person !== undefined && !(Array.isArray(s.stop.person) && s.stop.person.length <= MAX_LIST && s.stop.person.every(isText))) say('bad-person', 'stop.person', 'a list of the acts that wait for a person');
  }

  // the rail: nothing protected is inside what the loop may change, and no part of the surface is a name that decides
  // what runs. Every path is turned into its key once.
  const prot = guarded(s).map((g) => ({ ...g, key: norm(g.path).key, label: g.what + ' (' + g.path + ')' }));
  for (const m of surface) {
    const mk = norm(m).key;
    let hit = false;
    for (const g of prot) if (keyCovers(mk, g.key) || keyCovers(g.key, mk)) { hit = true; say('gate-in-surface', 'mutable_surface', g.label + ' is inside what the loop may change (' + m + ')'); }
    const d = deep(mk), like = alwaysLike(mk);
    if (hit) continue;
    if (d) say('gate-in-surface', 'mutable_surface', 'always protected (' + d + ', at any depth) is inside what the loop may change (' + m + ')');
    else if (like) say('gate-in-surface', 'mutable_surface', 'always protected (' + like + ') is inside what the loop may change (' + m + ')');
  }

  // with a way to read imports: every file a judge runs is pinned, none is one the loop may change, and the check from
  // outside does not lean on the judge, the seed's gate or another control
  if (isObj(opts) && typeof opts.imports === 'function') {
    const roots = [...new Set(prot.filter((g) => g.kind === JUDGE || (g.kind === 'constitution' && !norm(g.path).dir)).map((g) => g.path))];
    const isSurface = (k) => surface.some((m) => keyCovers(norm(m).key, k));
    const isPinned = (k) => prot.some((g) => g.kind !== ALL || g.key !== '.git' ? keyCovers(g.key, k) : false);
    const graph = new Map(), bad = new Set();
    let edges = 0, cut = false;
    const depsOf = (at) => {
      const k = norm(at).key;
      if (graph.has(k)) return graph.get(k);
      let next;
      try { next = opts.imports(at); } catch { next = null; }
      if (!Array.isArray(next)) { if (!bad.has(k)) { bad.add(k); say('imports-unread', at, 'its imports could not be read'); } graph.set(k, []); return []; }
      const ok = [];
      for (const dep of next) {
        if (++edges > MAX_EDGES) { cut = true; break; }
        if (!file(dep)) { say('bad-import', at, 'imports something that is not a plain file in the repository: ' + show(dep)); continue; }
        ok.push(dep);
      }
      graph.set(k, ok);
      return ok;
    };
    const closure = (root) => {
      const seen = new Set([norm(root).key]), queue = [root];
      for (let i = 0; i < queue.length && !cut; i++) {
        if (seen.size > MAX_FILES) { cut = true; break; }
        for (const dep of depsOf(queue[i])) {
          const k = norm(dep).key;
          if (seen.has(k)) continue;
          seen.add(k);
          if (isSurface(k)) { say('judge-imports-surface', queue[i], 'imports ' + dep + ', which the loop may change: a judge runs the build in a process of its own, it never imports it'); continue; }
          if (!isPinned(k)) say('judge-leans-on-unpinned', queue[i], 'imports ' + dep + ', which is not pinned: name it in the constitution');
          queue.push(dep);
        }
      }
      return seen;
    };
    const reach = new Map();
    for (const r of roots) { reach.set(norm(r).key, closure(r)); if (cut) break; }
    const ext = controlKey.external;
    if (reach.has(ext)) {
      for (const [name, key] of [['the fitness checker', judgeKey], ['the seed\'s gate', gateKey], ...CONTROLS.filter((k) => k !== 'external').map((k) => ['the check against ' + k, controlKey[k]])]) {
        if (key && key !== ext && reach.get(ext).has(key)) say('external-not-outside', 'controls', 'the check from outside reaches ' + name + ' (' + key + '): it must stand on its own');
      }
    }
    if (cut) say('imports-unread', '', 'too many files or imports to follow');
  }
  return faults;
}

/** validate(spec, { imports }) → { ok, faults: [{ code, at, why }] }. imports(path) returns the real paths a file imports. */
export function validate(spec, opts) {
  try {
    const s = plain(spec);
    if (s === undefined) return { ok: false, faults: [{ code: 'not-plain-data', at: '', why: 'a spec is plain data: no getters, no holes, nothing JSON cannot carry' }] };
    const faults = check(s, opts);
    return { ok: faults.length === 0, faults };
  } catch { return { ok: false, faults: [{ code: 'unreadable', at: '', why: 'the spec could not be read' }] }; }
}

/** guard(spec, changed) → { ok, changed, refused: [{ path, why }] }: the rail, for one proposed change, by name. */
export function guard(spec, changed) {
  try {
    const list = plain(changed);
    if (!Array.isArray(list)) return { ok: false, changed: 0, refused: [{ path: '', why: 'a change is a list of file paths' }] };
    if (list.length > MAX_CHANGED) return { ok: false, changed: list.length, refused: [{ path: '', why: 'too many changes in one round' }] };
    const s = plain(spec);
    if (s === undefined || check(s).length > 0) return { ok: false, changed: list.length, refused: list.map((c) => ({ path: show(c), why: 'the spec is not valid' })) };
    const prot = guarded(s).map((g) => ({ ...g, key: norm(g.path).key })), surface = s.mutable_surface.map((m) => norm(m).key), refused = [];
    for (const c of list) {
      if (!file(c)) { refused.push({ path: show(c), why: 'not a plain file path' }); continue; }
      const k = norm(c).key, hit = prot.find((g) => keyCovers(g.key, k) || keyCovers(k, g.key)), d = deep(k), like = alwaysLike(k);
      if (hit) refused.push({ path: c, why: 'protected: ' + hit.what });
      else if (d) refused.push({ path: c, why: 'protected: decides what runs (' + d + ')' });
      else if (like) refused.push({ path: c, why: 'protected: decides what runs (' + like + ')' });
      else if (!surface.some((m) => keyCovers(m, k))) refused.push({ path: c, why: 'outside what the loop may change' });
    }
    return { ok: refused.length === 0, changed: list.length, refused };
  } catch { return { ok: false, changed: 0, refused: [{ path: '', why: 'the change could not be read' }] }; }
}

async function sha256(text) {
  const bytes = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** pinnable(spec) → the keys a seal must pin: each judge, the spec, each part of the constitution (a folder too), every
 *  ALWAYS name ('.git' as .git/config and .git/hooks), and "." for the top of the repository. A hand reads each one:
 *  a file is the SHA-256 of its bytes, a folder or "." is treeHash() of what it holds, and nothing there is ABSENT. */
export function pinnable(spec) {
  try {
    const s = plain(spec);
    if (!isObj(s)) return [];
    const keys = new Set(['.', '.git/config', '.git/hooks']);
    for (const g of guarded(s)) if (g.path !== '.git') keys.add(norm(g.path).key);
    return [...keys].sort();
  } catch { return []; }
}
// what must be there to be sealed: each judge, the spec itself, and the top of the repository
const mustExist = (s) => new Set(['.', ...guarded(s).filter((g) => g.kind === JUDGE || g.kind === 'self').map((g) => norm(g.path).key)]);

/** topLevel(spec, entries) → the top-level entries [{ name, kind }] the "." pin covers: those the surface does not hold,
 *  sorted. A new file at the top of the repository (a .env, a config the test runner loads) changes that pin. */
export function topLevel(spec, entries) {
  try {
    const s = plain(spec), list = plain(entries);
    if (check(s).length > 0) return null;   // only a valid contract says what the surface is
    const surface = s.mutable_surface.map((m) => norm(m).key), kinds = new Map();
    for (const e of list) {   // anything but a list of entries throws here, or fails the line below
      if (norm(e.name) === null || e.name.includes('/') || !isText(e.kind)) return null;
      const k = norm(e.name).key;
      if (kinds.has(k)) return null;   // two names that fold to one (Package.json and package.json): no one pin
      kinds.set(k, e.kind);
    }
    return [...kinds.keys()].filter((k) => !surface.includes(k)).sort().map((name) => ({ name, kind: kinds.get(name) }));
  } catch { return null; }
}

/** treeHash(entries) → the pin of a folder: the SHA-256 of its entries [{ path, kind, sha }] sorted by path, one per
 *  line. null when an entry is not whole or a path comes twice. */
export async function treeHash(entries) {
  try {
    const list = plain(entries);
    if (!Array.isArray(list)) return null;
    const seen = new Set(), lines = [];
    for (const e of list) {
      if (norm(e.path) === null || !isText(e.kind) || typeof e.sha !== 'string' || !(HEX.test(e.sha) || e.sha === ABSENT)) return null;
      const k = norm(e.path).key;
      if (seen.has(k)) return null;
      seen.add(k); lines.push(e.kind + '\u0000' + k + '\u0000' + e.sha);
    }
    return sha256(lines.sort().join('\n'));
  } catch { return null; }
}

const pinFaults = (s, pins) => {
  if (!isObj(pins)) return [{ code: 'no-pins', at: 'pins', why: 'a seal carries the hash of each protected file' }];
  const faults = [], need = pinnable(s), judges = mustExist(s);
  for (const k of need) {
    const v = Object.hasOwn(pins, k) ? pins[k] : undefined;
    if (typeof v === 'string' && (HEX.test(v) || (v === ABSENT && !judges.has(k)))) continue;
    faults.push({ code: 'no-pin', at: k, why: judges.has(k) ? 'no SHA-256 for this: it must be there to be sealed' : 'no SHA-256 (or "absent") for this protected name' });
  }
  for (const k of Object.keys(pins)) if (!need.includes(k)) faults.push({ code: 'stray-pin', at: k, why: 'a pin for a name the spec does not protect' });
  return faults;
};

/** seal(spec, pins) → { ok, sealed: { spec, pins, hash } } or { ok: false, faults }. */
export async function seal(spec, pins) {
  try {
    const s = plain(spec), p = plain(pins);
    if (s === undefined) return { ok: false, faults: [{ code: 'not-plain-data', at: '', why: 'a spec is plain data: no getters, no holes, nothing JSON cannot carry' }] };
    const v = check(s);
    const faults = v.length > 0 ? v : p === undefined ? [{ code: 'no-pins', at: 'pins', why: 'a seal carries the hash of each protected file' }] : pinFaults(s, p);
    if (faults.length > 0) return { ok: false, faults };
    return { ok: true, sealed: { spec: s, pins: p, hash: await sha256(canon({ spec: s, pins: p })) } };
  } catch { return { ok: false, faults: [{ code: 'unreadable', at: '', why: 'the spec or the pins could not be read' }] }; }
}

/** whole(sealed) → true when the seal agrees with itself: a valid spec, a pin for each protected name, and the hash of
 *  both. It does not say the seal is the one that was made: verify() does that. */
export async function whole(sealed) {
  try {
    const x = plain(sealed);   // not an object: reading its spec throws, and the answer is no
    if (check(x.spec).length > 0 || pinFaults(x.spec, x.pins).length > 0) return false;
    return x.hash === (await sha256(canon({ spec: x.spec, pins: x.pins })));
  } catch { return false; }
}

/** verify(sealed, held) → true only when the seal is whole AND its hash is the one held outside the loop's reach. */
export async function verify(sealed, held) {
  const x = plain(sealed);
  return typeof held === 'string' && HEX.test(held) && isObj(x) && x.hash === held && whole(x);
}

/** pinned(sealed, now) → { ok, moved }: now maps each name to its pin as it is. A pin missing from `now`, or different,
 *  has moved. */
export function pinned(sealed, now) {
  try {
    const x = plain(sealed), n = plain(now);   // a seal that is not an object throws on its pins, and the answer is no
    if (!isObj(x.pins) || !isObj(n)) return { ok: false, moved: [] };
    const moved = Object.keys(x.pins).filter((k) => !(typeof x.pins[k] === 'string' && Object.hasOwn(n, k) && n[k] === x.pins[k])).sort();
    return { ok: moved.length === 0 && Object.keys(x.pins).length > 0, moved };
  } catch { return { ok: false, moved: [] }; }
}

/** waits(spec, act) → false only for a plain edit the spec does not hold back; every other act waits for a person. */
export function waits(spec, act) {
  if (typeof act !== 'string' || !FREE.includes(act)) return true;
  const s = plain(spec);
  if (!validate(s).ok) return true;   // a contract that cannot be read, or is not valid, holds every act back
  return Array.isArray(s.stop.person) && s.stop.person.includes(act);
}

export default freeze({ CONTROLS, PERSON, FREE, ALWAYS, ANY_DEPTH, ABSENT, MAX_ROUNDS, MAX_LIST, norm, covers, overlap, canon, plain, protectedOf, validate, guard, pinnable, topLevel, treeHash, seal, whole, verify, pinned, waits });
