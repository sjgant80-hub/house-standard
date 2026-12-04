// genome-spec.mjs — the contract a self-rolling build fills in, and the guard on its rail.
//
// A build that makes its own next version is given five things, and no more:
//   seed             version 1: the smallest build that runs and passes its own gate
//   fitness          what "better" means, as a number that one named checker file works out
//   controls         the four checks every version must beat, on every round: the version before it, clones of it,
//                    plain extra training, and a check from outside
//   mutable_surface  the files the next version may change
//   stop             when the rolling ends: a hard count of rounds, and a count of rounds with no gain
//
// THE RAIL: the gate sits outside what the loop may change. A loop that can edit its own judge will cheat it.
//   validate(spec)        refuses a spec that leaves the fitness checker, a control's checker, the seed's gate, the
//                         spec itself or any part of the constitution inside the mutable surface; and one with no stop.
//   guard(spec, changed)  rules on one proposed change: every changed file is inside the surface and outside all that
//                         is protected, or the change is refused.
//   seal(spec, pins)      hashes the spec with the hash of each protected file, so a later change to either shows.
//   pinned(sealed, now)   says which protected files no longer match their pins.
//   waits(spec, act)      true when an act must stop for a person.
//
// What it cannot see: what a file reads or does when it runs. Give validate() an `imports` function and it follows each
// checker's imports as well. Data a checker reads belongs in the constitution. The roll engine checks the pins on
// every round. Nothing here throws on bad input: a bad spec is refused with its faults listed.

export const CONTROLS = ['previous', 'clones', 'plain-training', 'external'];
// acts that always stop for a person, whatever a spec says (the top of the watcher stack)
export const PERSON = ['new-weights', 'publish', 'pay', 'delete'];
// never the loop's to change, whatever a spec says: the repository's own history, its CI, and what its code resolves through
export const ALWAYS = ['.git', '.github', 'node_modules', 'package.json', 'package-lock.json'];
export const MAX_ROUNDS = 1000;

const KEYS = ['genome', 'name', 'self', 'seed', 'fitness', 'controls', 'mutable_surface', 'subject', 'constitution', 'stop'];
const INNER = { seed: ['version', 'gate'], fitness: ['metric', 'direction', 'checker', 'min_gain'], stop: ['rounds', 'flat', 'spend', 'person'], spend: ['limit', 'unit'], control: ['kind', 'checker'] };
const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isText = (x) => typeof x === 'string' && x.trim().length > 0 && x.length <= 400;
const SEG = /^[A-Za-z0-9._-]+$/;
const HEX = /^[0-9a-f]{64}$/;

/** norm(p) → { key, dir } for a path inside the repository, or null. The grammar is narrow on purpose, so two spellings
 *  cannot name one file: plain letters, digits, dot, dash and underscore, parts joined by "/", no "." or ".." part, no
 *  part ending in a dot, no backslash, no pattern. A trailing "/" names a folder. Case is folded, as some disks fold it. */
export function norm(p) {
  if (typeof p !== 'string' || p.length === 0 || p.length > 240) return null;
  const dir = p.endsWith('/'), parts = (dir ? p.slice(0, -1) : p).split('/');
  for (const s of parts) if (!SEG.test(s) || s.endsWith('.')) return null;   // "." and ".." end in a dot too
  return { key: parts.join('/').toLowerCase(), dir };
}

/** covers(a, b): a names b, or a folder that holds b. Said of names alone: "gate" covers "gate/fitness.mjs" with or
 *  without the trailing slash, because a loop told it may change "gate" would change what is in it. */
export function covers(a, b) {
  const x = norm(a), y = norm(b);
  if (!x || !y) return false;
  return x.key === y.key || y.key.startsWith(x.key + '/');
}
export const overlap = (a, b) => covers(a, b) || covers(b, a);

const file = (p) => { const n = norm(p); return n !== null && !n.dir; };
const show = (x) => (typeof x === 'string' ? x.slice(0, 240) : '(not text)');

/** protectedOf(spec) → every path the loop may never change, each with what it is. Bad paths are left out here and
 *  reported by validate(). */
export function protectedOf(spec) {
  const out = ALWAYS.map((path) => ({ path, what: 'always protected' }));
  if (!isObj(spec)) return out;
  const add = (path, what) => { if (norm(path)) out.push({ path, what }); };
  if (isObj(spec.fitness)) add(spec.fitness.checker, 'the fitness checker');
  if (Array.isArray(spec.controls)) for (const c of spec.controls) if (isObj(c)) add(c.checker, 'the check against ' + String(c.kind));
  if (isObj(spec.seed)) add(spec.seed.gate, 'the gate of the seed');
  add(spec.self, 'the spec itself');
  if (Array.isArray(spec.constitution)) for (const p of spec.constitution) add(p, 'the constitution');
  return out;
}

/** validate(spec, { imports }) → { ok, faults: [{ code, at, why }] }. */
export function validate(spec, opts) {
  const faults = [], say = (code, at, why) => { faults.push({ code, at, why }); };
  if (!isObj(spec)) return { ok: false, faults: [{ code: 'not-a-spec', at: '', why: 'a spec is an object' }] };
  const strict = (obj, allowed, at) => { for (const k of Object.keys(obj)) if (!allowed.includes(k)) say('unknown-key', at + k, 'a spec holds only what the contract names'); };
  strict(spec, KEYS, '');
  if (spec.genome !== '1') say('format', 'genome', 'this kernel reads format "1"');
  if (!isText(spec.name)) say('no-name', 'name', 'the build has a name');
  if (!file(spec.self)) say('no-self', 'self', 'the spec says where its own file is, so that file can be protected');

  if (!isObj(spec.seed)) say('no-seed', 'seed', 'a spec starts from a seed that runs');
  else {
    strict(spec.seed, INNER.seed, 'seed.');
    if (!isText(spec.seed.version)) say('no-seed', 'seed.version', 'the seed has a version');
    if (!file(spec.seed.gate)) say('no-seed-gate', 'seed.gate', 'the seed names the file of its own gate');
  }

  if (!isObj(spec.fitness)) say('no-fitness', 'fitness', 'a spec says what better means');
  else {
    strict(spec.fitness, INNER.fitness, 'fitness.');
    if (!isText(spec.fitness.metric)) say('no-fitness', 'fitness.metric', 'better is a named number');
    if (spec.fitness.direction !== 'higher' && spec.fitness.direction !== 'lower') say('no-direction', 'fitness.direction', 'better is higher or lower');
    if (!file(spec.fitness.checker)) say('no-checker', 'fitness.checker', 'one named file works the number out');
    if (spec.fitness.min_gain !== undefined && !(Number.isFinite(spec.fitness.min_gain) && spec.fitness.min_gain >= 0)) say('bad-gain', 'fitness.min_gain', 'the smallest gain that counts is a number, zero or more');
  }

  if (!Array.isArray(spec.controls)) say('no-controls', 'controls', 'the four controls ride on every round');
  else {
    const seen = [];
    spec.controls.forEach((c, i) => {
      const at = 'controls[' + i + ']';
      if (!isObj(c)) { say('bad-control', at, 'a control is an object'); return; }
      strict(c, INNER.control, at + '.');
      if (!CONTROLS.includes(c.kind)) { say('bad-control', at + '.kind', 'a control is one of: ' + CONTROLS.join(', ')); return; }
      if (seen.includes(c.kind)) say('control-twice', at + '.kind', 'each control is named once');
      seen.push(c.kind);
      if (!file(c.checker)) say('no-checker', at + '.checker', 'each control names the file that runs it');
    });
    for (const k of CONTROLS) if (!seen.includes(k)) say('control-missing', 'controls', 'no control against: ' + k);
    const outside = spec.controls.find((c) => isObj(c) && c.kind === 'external');
    if (outside && isObj(spec.fitness) && file(outside.checker) && file(spec.fitness.checker) && norm(outside.checker).key === norm(spec.fitness.checker).key) say('external-is-inside', 'controls', 'the check from outside is the fitness checker again: it must be another file');
  }

  const paths = (list, at, need) => {
    if (list === undefined && !need) return [];
    if (!Array.isArray(list) || (need && list.length === 0)) { say(need ? 'no-surface' : 'bad-list', at, need ? 'at least one path the loop may change' : 'a list of paths'); return []; }
    return list.filter((p, i) => { if (norm(p)) return true; say('bad-path', at + '[' + i + ']', 'not a plain path inside the repository: no pattern, no "..", no backslash'); return false; });
  };
  const surface = paths(spec.mutable_surface, 'mutable_surface', true);
  paths(spec.constitution, 'constitution', false);
  const subject = paths(spec.subject, 'subject', false);
  for (const s of subject) if (!surface.some((m) => covers(m, s))) say('subject-not-mutable', 'subject', s + ' is not inside the mutable surface');

  if (!isObj(spec.stop)) say('no-stop', 'stop', 'a spec with no stop would roll for ever');
  else {
    strict(spec.stop, INNER.stop, 'stop.');
    const r = spec.stop.rounds, f = spec.stop.flat;
    const hard = Number.isInteger(r) && r >= 1 && r <= MAX_ROUNDS;
    if (!hard) say('no-stop', 'stop.rounds', 'a hard count of rounds, from 1 to ' + MAX_ROUNDS);
    if (!(Number.isInteger(f) && f >= 1)) say('no-stop', 'stop.flat', 'the count of rounds with no gain that ends the roll, 1 or more');
    else if (hard && f > r) say('no-stop', 'stop.flat', 'the count of flat rounds cannot pass the hard count');
    if (spec.stop.spend !== undefined) {
      const s = spec.stop.spend;
      if (!isObj(s)) say('bad-spend', 'stop.spend', 'a spend wall is a limit and its unit');
      else { strict(s, INNER.spend, 'stop.spend.'); if (!(Number.isFinite(s.limit) && s.limit >= 0) || !isText(s.unit)) say('bad-spend', 'stop.spend', 'a spend wall is a limit, zero or more, and its unit'); }
    }
    if (spec.stop.person !== undefined && !(Array.isArray(spec.stop.person) && spec.stop.person.every(isText))) say('bad-person', 'stop.person', 'a list of the acts that wait for a person');
  }

  // the rail: nothing protected is inside what the loop may change
  const guarded = protectedOf(spec);
  for (const s of surface) for (const g of guarded) if (overlap(s, g.path)) say('gate-in-surface', 'mutable_surface', g.what + ' (' + g.path + ') is inside what the loop may change (' + s + ')');

  // with a way to read imports: no judge leans on a mutable file, other than the named subject it is there to judge
  if (isObj(opts) && typeof opts.imports === 'function') {
    const judges = guarded.filter((g) => g.what !== 'always protected' && g.what !== 'the spec itself' && g.what !== 'the constitution').map((g) => g.path);
    const seen = new Set(), queue = [...judges];
    while (queue.length > 0 && seen.size < 5000) {
      const at = queue.shift(), key = norm(at).key;
      if (seen.has(key)) continue;
      seen.add(key);
      let next = [];
      try { next = opts.imports(at); } catch { next = null; }
      if (!Array.isArray(next)) { say('imports-unread', at, 'its imports could not be read'); continue; }
      for (const dep of next) {
        if (!file(dep)) { say('bad-import', at, 'imports something that is not a plain file in the repository: ' + show(dep)); continue; }
        if (surface.some((m) => covers(m, dep))) { if (!subject.some((s) => covers(s, dep))) say('judge-leans-on-surface', at, 'imports ' + dep + ', which the loop may change and the spec does not name as its subject'); continue; }
        queue.push(dep);
      }
    }
    if (queue.length > 0) say('imports-unread', '', 'too many files to follow');
  }
  return { ok: faults.length === 0, faults };
}

/** guard(spec, changed) → { ok, changed, refused: [{ path, why }] }: the rail, for one proposed change. A change is the
 *  list of files it creates, edits, renames or deletes. With a spec that is not valid, everything is refused. */
export function guard(spec, changed) {
  if (!Array.isArray(changed)) return { ok: false, changed: 0, refused: [{ path: '', why: 'a change is a list of file paths' }] };
  const list = changed;
  if (!validate(spec).ok) return { ok: false, changed: list.length, refused: list.map((c) => ({ path: show(c), why: 'the spec is not valid' })) };
  const guarded = protectedOf(spec), refused = [];
  for (const c of list) {
    if (!file(c)) { refused.push({ path: show(c), why: 'not a plain file path' }); continue; }
    const hit = guarded.find((g) => overlap(g.path, c));
    if (hit) { refused.push({ path: c, why: 'protected: ' + hit.what }); continue; }
    if (!spec.mutable_surface.some((m) => covers(m, c))) refused.push({ path: c, why: 'outside what the loop may change' });
  }
  return { ok: refused.length === 0, changed: list.length, refused };
}

/** canon(x) → one text for one value: keys in order, no spaces. null for anything JSON cannot carry. */
export function canon(x) {
  const walk = (v, depth) => {
    if (depth > 40) throw new Error('too deep');
    if (v === null || typeof v === 'boolean' || typeof v === 'string') return JSON.stringify(v);
    if (typeof v === 'number') { if (!Number.isFinite(v)) throw new Error('not a number JSON carries'); return JSON.stringify(v); }
    if (Array.isArray(v)) return '[' + v.map((e) => walk(e, depth + 1)).join(',') + ']';
    if (isObj(v)) return '{' + Object.keys(v).sort().map((k) => JSON.stringify(k) + ':' + walk(v[k], depth + 1)).join(',') + '}';
    throw new Error('not JSON');
  };
  try { return walk(x, 0); } catch { return null; }
}

async function sha256(text) {
  const bytes = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

/** pinnable(spec) → the protected files whose hash a seal must carry: each checker and the seed's gate, and each part of
 *  the constitution named as a file. (A folder is held by guard(); the spec itself is held by the seal's own hash.) */
export function pinnable(spec) {
  const keys = new Set();
  for (const g of protectedOf(spec)) if (g.what !== 'always protected' && g.what !== 'the spec itself' && file(g.path)) keys.add(norm(g.path).key);
  return [...keys].sort();
}

const pinFaults = (spec, pins) => {
  if (!isObj(pins)) return [{ code: 'no-pins', at: 'pins', why: 'a seal carries the hash of each protected file' }];
  const faults = [], need = pinnable(spec);
  for (const k of need) if (!(Object.hasOwn(pins, k) && HEX.test(pins[k]))) faults.push({ code: 'no-pin', at: k, why: 'no SHA-256 for this protected file' });
  for (const k of Object.keys(pins)) if (!need.includes(k)) faults.push({ code: 'stray-pin', at: k, why: 'a pin for a file the spec does not protect' });
  return faults;
};

/** seal(spec, pins) → { ok, sealed: { spec, pins, hash } } or { ok: false, faults }. pins maps each pinnable file (its
 *  folded path) to the SHA-256 of its bytes. */
export async function seal(spec, pins) {
  const v = validate(spec);
  const faults = v.ok ? pinFaults(spec, pins) : v.faults;
  const text = faults.length === 0 ? canon({ spec, pins }) : null;
  if (text === null) return { ok: false, faults: faults.length > 0 ? faults : [{ code: 'not-json', at: '', why: 'the spec holds something JSON cannot carry' }] };
  const body = JSON.parse(text);
  return { ok: true, sealed: { spec: body.spec, pins: body.pins, hash: await sha256(text) } };
}

/** verify(sealed) → true when the seal is whole: a valid spec, a pin for each protected file, and the hash of both. */
export async function verify(sealed) {
  if (!isObj(sealed) || !validate(sealed.spec).ok || pinFaults(sealed.spec, sealed.pins).length > 0) return false;
  const text = canon({ spec: sealed.spec, pins: sealed.pins });
  return text !== null && sealed.hash === await sha256(text);
}

/** pinned(sealed, now) → { ok, moved }: now maps a path to the SHA-256 of the file as it is. Any pinned file that is
 *  missing from `now`, or differs, is listed. */
export function pinned(sealed, now) {
  if (!isObj(sealed) || !isObj(sealed.pins) || !isObj(now)) return { ok: false, moved: [] };
  const moved = Object.keys(sealed.pins).filter((k) => !(HEX.test(sealed.pins[k]) && Object.hasOwn(now, k) && now[k] === sealed.pins[k])).sort();
  return { ok: moved.length === 0 && Object.keys(sealed.pins).length > 0, moved };
}

/** waits(spec, act) → true when the act stops for a person: one of PERSON, one the spec adds, or anything that is not
 *  a named act at all. */
export function waits(spec, act) {
  if (typeof act !== 'string' || act.length === 0) return true;
  if (PERSON.includes(act)) return true;
  return isObj(spec) && isObj(spec.stop) && Array.isArray(spec.stop.person) && spec.stop.person.includes(act);
}

export default { CONTROLS, PERSON, ALWAYS, MAX_ROUNDS, norm, covers, overlap, protectedOf, validate, guard, canon, pinnable, seal, verify, pinned, waits };
