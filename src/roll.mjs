// roll.mjs — the roll engine: how a build makes its own next version, one gated round at a time.
//
// Every build that rolls inherits this one loop. It is never written again for a build: a build brings only its sealed
// contract (src/genome-spec.mjs) and the hands that do the work (deps). One round:
//   1 the spend wall   the round may not start if what is spent, plus the most this round may cost, passes the limit
//   2 propose          deps.mutate(baseline, round) offers a next version: its id, the bytes of the surface it leaves
//                      (sha), the files it changes, and the act it is
//   3 the rail         every changed file is inside the mutable surface and outside all that is protected
//   4 the gate         its score beats the baseline by MORE than the smallest gain that counts, and then all four
//                      controls say yes: the version before it, clones of it, plain extra training, a check from outside
//   5 the pins         read before and after every judge, and at the end of the round: nothing protected moved
//   6 the wall again   what was spent is read after the round: a round that passed the wall is thrown out
//   7 a person         every act but a plain edit is adopted only with a person's own yes, given for this exact ask
//   8 adopt it as the new baseline, or hibernate it with its reasons (a spore: kept, never deleted)
//   9 the ledger       each round is one entry, hashed, carrying the hash of the one before; the first carries the seal's
// THE STOP is enforced here: the hard count of rounds, the count of flat rounds, the spend wall, a person's wait. A roll
// that ends on a plateau ended normally, and says so. Nothing here can loosen the gate: a control that does not answer
// exactly true is a no, a score that is not a number is a no, a hand that throws is a no, and a version already tried,
// by its id or by its bytes, is not tried again (no fishing for a lucky score).
//
//   roll(sealed, deps, held)              → { ok, stopped, why, baseline, adopted, hibernated, ledger }; held is the
//                                           seal's hash as kept outside the build's reach: the roll does not start
//                                           without it
//   verifyLedger(ledger, sealHash, head)  → { ok, at }: each entry is its own hash, chained to the one before and to
//                                           the seal; it follows the engine's own rules (one round per entry, a seed
//                                           first, each parent the baseline before it, an adopted entry with no reason
//                                           against it and four controls yes, a held or void entry only last); and its
//                                           last hash is the head kept outside
//   head(ledger)                          → the last entry's hash: keep it somewhere the build cannot reach
//   rollback(ledger, n)                   → the baseline as it stood after entry n
// What the ledger cannot show on its own: that each verdict was earned. Anyone with the seal's hash can write a chain
// that verifies; only judging the versions again shows a score was real. A roll is one run: roll() called again on the
// same seal starts again from the seed, with a new ledger chained to the same seal, so keep every ledger's head.
// What it asks of its hands, because it cannot check it: every hand that runs the build's code (seed, score, the
// controls) runs it in a process of its own, and no process of the build runs while a judge does; mutate reports the
// change list and the bytes (sha) from the engine's own look at the whole tree, and names the act by what changed; pins()
// reads every name pinnable() lists, through no link; grant() returns a person's own yes, echoing the ask it answers.
// It touches no file and no clock. Every input is read once, as plain data. Nothing here throws on bad input.
import { CONTROLS, guard, whole, verify, pinned, waits, canon, plain } from './genome-spec.mjs';

export const STOPPED = Object.freeze(['rounds', 'plateau', 'spend', 'waits-for-person', 'seal-broken', 'constitution-moved', 'seed-fails']);
const VERDICTS = ['seed', 'adopted', 'hibernated', 'held', 'void'];
const HANDS = ['pins', 'seed', 'score', 'mutate', 'spend', 'reserve', 'grant', 'spore', 'controls'];
const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/;
const HEX = /^[0-9a-f]{64}$/;

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isText = (x) => typeof x === 'string' && x.trim().length > 0 && x.length <= 400;
async function sha256(text) {
  const bytes = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
// read one field of something that may be a Proxy or carry a getter: its value, or undefined, never a throw
const take = (o, k) => { try { return o[k]; } catch { return undefined; } };
// call a hand: whatever it does, the engine gets its answer as plain data (read once), or undefined, never a throw
const hand = async (fn, ...args) => { try { return typeof fn === 'function' ? plain(await fn(...args)) : undefined; } catch { return undefined; } };

/** better(spec, got, base) → true when got beats base by more than the smallest gain that counts, in the spec's
 *  direction. A gain within a billionth of the smallest one (the noise of adding decimals) is not more than it. */
export function better(spec, got, base) {
  const s = plain(spec);
  if (!Number.isFinite(got) || !Number.isFinite(base) || !isObj(s) || !isObj(s.fitness)) return false;
  const d = s.fitness.direction, gain = d === 'lower' ? base - got : d === 'higher' ? got - base : NaN;
  const least = Number.isFinite(s.fitness.min_gain) ? s.fitness.min_gain : 0;
  return gain - least > 1e-9 * Math.max(1, Math.abs(got), Math.abs(base));
}

async function entry(ledger, prev, body) {
  const all = { n: ledger.length, prev, ...body };
  const e = { ...all, hash: await sha256(canon(all)) };
  ledger.push(e);
  return e.hash;
}

/** roll(sealed, deps, held). deps (each may be async): pins() → { name: pin } of what pinnable() lists, as it is now ·
 *  seed() → true when the seed passes its own gate · score(version) → a number · mutate(baseline, round) → { id, sha,
 *  changed: [paths], act } · controls: { previous, clones, 'plain-training', external }, each (version, baseline) → true
 *  · spend() → what is spent so far · reserve(round) → the most this round may cost · grant(ask) → { yes: true, words,
 *  round, version, act, after } echoing the ask · spore(version, why). */
export async function roll(sealedIn, deps, held) {
  const ledger = [];
  const end = (ok, stopped, why, at) => ({ ok, stopped, why, baseline: at ? at.base : null, adopted: at ? at.adopted : 0, hibernated: at ? at.hibernated : 0, ledger });
  const sealed = plain(sealedIn);   // read once: what is checked is what is rolled
  if (!(await whole(sealed))) return end(false, 'seal-broken', 'the contract is not whole: it is not valid, a pin is missing, or its hash is not its own');
  if (typeof held !== 'string' || held.length === 0) return end(false, 'seal-broken', 'no kept hash was given: a seal is checked against a hash kept where the roll cannot reach');
  if (!(await verify(sealed, held))) return end(false, 'seal-broken', 'the contract is not the one that was sealed: its hash is not the one kept outside the roll');
  const spec = sealed.spec, h = Object.fromEntries(HANDS.map((k) => [k, take(deps, k)])), control = (k) => take(h.controls, k);
  // which protected names moved, said in words: when none can be read at all, that is said instead
  const moved = async () => { const r = pinned(sealed, await hand(h.pins)); return r.ok ? null : r.moved.length > 0 ? r.moved.join(', ') : 'the protected files could not be read'; };
  // a judge, with the pins read just before it starts and just after it ends
  const judged = async (fn, ...args) => { let gone = await moved(); if (gone) return { gone }; const value = await hand(fn, ...args); gone = await moved(); return gone ? { gone } : { value }; };
  const first = await moved();
  if (first) return end(false, 'constitution-moved', 'a protected file does not match its pin: ' + first);
  const seedOk = await judged(h.seed);
  if (seedOk.gone) return end(false, 'constitution-moved', 'a protected file changed while the seed was judged: ' + seedOk.gone);
  if (seedOk.value !== true) return end(false, 'seed-fails', 'the seed does not pass its own gate');
  const seedScore = await judged(h.score, spec.seed.version);
  if (seedScore.gone) return end(false, 'constitution-moved', 'a protected file changed while the seed was judged: ' + seedScore.gone);
  if (!Number.isFinite(seedScore.value)) return end(false, 'seed-fails', 'the seed has no score');

  const at = { base: spec.seed.version, adopted: 0, hibernated: 0 }, tried = new Set([spec.seed.version]), wall = spec.stop.spend;
  let fit = seedScore.value, flat = 0;
  let prev = await entry(ledger, sealed.hash, { round: 0, verdict: 'seed', version: spec.seed.version, sha: null, parent: null, changed: [], act: null, fitness: { base: null, got: fit }, controls: null, why: [] });
  // what is spent, read as a number of zero or more, or null
  const spentNow = async () => { const v = await hand(h.spend); return Number.isFinite(v) && v >= 0 ? v : null; };

  for (let round = 1; round <= spec.stop.rounds; round++) {
    if (isObj(wall)) {
      const spent = await spentNow(), reserve = await hand(h.reserve, round);
      if (spent === null || !(Number.isFinite(reserve) && reserve >= 0)) return end(true, 'spend', 'what is spent, or the most this round may cost, could not be read: the wall is taken as reached', at);
      if (spent + reserve > wall.limit) return end(true, 'spend', 'the spend wall would be passed', at);
    }
    const c = await hand(h.mutate, at.base, round);
    const ok = isObj(c) && typeof c.id === 'string' && ID.test(c.id) && typeof c.sha === 'string' && HEX.test(c.sha) && Array.isArray(c.changed);
    const id = ok ? c.id : null, act = ok ? c.act : null;
    const body = { round, verdict: 'hibernated', version: id, sha: ok ? c.sha : null, parent: at.base, changed: ok ? c.changed.map((p) => (typeof p === 'string' ? p.slice(0, 240) : '(not text)')) : [], act: !ok ? null : typeof act === 'string' ? act.slice(0, 80) : act === undefined ? '(none named)' : '(not text)', fitness: { base: fit, got: null }, controls: null, why: [] };
    const stopWith = async (why, stopped) => { body.verdict = 'void'; body.why.push(why); await entry(ledger, prev, body); at.hibernated++; return end(false, stopped, why, at); };
    if (!ok) body.why.push('no next version was offered: an id, the sha of its bytes and the files it changes');
    else if (tried.has(id) || tried.has(c.sha)) body.why.push('this version was already tried');
    else if (c.changed.length === 0) body.why.push('it changes nothing');
    else {
      const rail = guard(spec, c.changed);
      if (!rail.ok) body.why.push(...rail.refused.map((r) => r.path + ': ' + r.why));
      else {
        const got = await judged(h.score, id);
        if (got.gone) return stopWith('a protected file changed during the round: ' + got.gone, 'constitution-moved');
        body.fitness.got = Number.isFinite(got.value) ? got.value : null;
        if (!better(spec, got.value, fit)) body.why.push(Number.isFinite(got.value) ? 'its score does not beat the baseline by more than the smallest gain that counts' : 'it has no score');
        else {
          body.controls = {};
          for (const kind of CONTROLS) {
            const yes = await judged(control(kind), id, at.base);
            if (yes.gone) return stopWith('a protected file changed during the round: ' + yes.gone, 'constitution-moved');
            body.controls[kind] = yes.value === true;
            if (yes.value !== true) body.why.push('it did not beat the control: ' + kind);
          }
        }
      }
    }
    if (ok) { tried.add(id); tried.add(c.sha); }
    const gone = await moved();
    if (gone) return stopWith('a protected file changed during the round: ' + gone, 'constitution-moved');
    if (isObj(wall)) {
      const after = await spentNow();
      if (after === null || after > wall.limit) return stopWith(after === null ? 'what was spent could not be read after the round' : 'the spend wall was passed during the round', 'spend');
    }
    if (body.why.length === 0 && waits(spec, act)) {
      const ask = { round, version: id, act: body.act, after: prev }, g = await hand(h.grant, ask);
      if (isObj(g) && g.yes === true && isText(g.words) && ['round', 'version', 'act', 'after'].every((k) => g[k] === ask[k])) body.grant = { words: g.words, ...ask };
      else { body.verdict = 'held'; body.why.push('it waits for a person: ' + body.act); }
    }
    if (body.why.length === 0) body.verdict = 'adopted';
    prev = await entry(ledger, prev, body);
    if (body.verdict === 'adopted') { at.base = id; fit = body.fitness.got; at.adopted++; flat = 0; continue; }
    at.hibernated++; flat++;
    if (ok) await hand(h.spore, id, body.why.slice());
    if (body.verdict === 'held') return end(true, 'waits-for-person', body.why[0], at);
    if (flat >= spec.stop.flat) return end(true, 'plateau', flat + ' rounds in a row with no version adopted', at);
  }
  return end(true, 'rounds', 'the hard count of rounds was reached', at);
}

/** verifyLedger(ledger, sealHash, head) → { ok, at }: at is the first entry that is not whole, or -1. */
export async function verifyLedger(ledger, sealHash, keptHead) {
  const list = plain(ledger);
  if (!Array.isArray(list) || list.length === 0 || typeof sealHash !== 'string' || sealHash.length === 0) return { ok: false, at: 0 };
  let prev = sealHash, base = null;
  for (let i = 0; i < list.length; i++) {
    const e = list[i], no = { ok: false, at: i };
    if (!isObj(e) || e.n !== i || e.round !== i || e.prev !== prev || typeof e.hash !== 'string' || !VERDICTS.includes(e.verdict)) return no;
    if ((i === 0) !== (e.verdict === 'seed') || e.parent !== base) return no;   // the seed has no parent; each other entry, the baseline before it
    if ((e.verdict === 'held' || e.verdict === 'void') && i !== list.length - 1) return no;
    if (e.verdict === 'adopted' && !(Array.isArray(e.why) && e.why.length === 0 && isObj(e.controls) && CONTROLS.every((k) => e.controls[k] === true))) return no;
    const { hash, ...body } = e;
    if (hash !== (await sha256(canon(body)))) return no;
    if (e.verdict === 'seed' || e.verdict === 'adopted') base = e.version;
    prev = hash;
  }
  return prev === keptHead ? { ok: true, at: -1 } : { ok: false, at: list.length - 1 };
}

/** head(ledger) → the last entry's hash, or null. */
export function head(ledger) {
  const list = plain(ledger);
  const e = Array.isArray(list) ? list[list.length - 1] : null;   // an empty ledger has no last entry, so no head
  return isObj(e) && typeof e.hash === 'string' ? e.hash : null;
}

/** rollback(ledger, n) → the version that was the baseline after entry n: the last adopted one up to there, or the
 *  seed. null when there is no such entry. It reads; check the ledger with verifyLedger(ledger, seal, head) first. */
export function rollback(ledger, n) {
  const list = plain(ledger);
  if (!Array.isArray(list) || !Number.isInteger(n) || n < 0 || n >= list.length) return null;
  for (let i = n; i >= 0; i--) { const e = list[i]; if (isObj(e) && (e.verdict === 'adopted' || e.verdict === 'seed') && isText(e.version)) return e.version; }
  return null;
}

export default Object.freeze({ STOPPED, better, roll, verifyLedger, head, rollback });
