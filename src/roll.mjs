// roll.mjs — the roll engine: how a build makes its own next version, one gated round at a time.
//
// Every build that rolls inherits this one loop. It is never written again for a build: a build brings only its sealed
// contract (src/genome-spec.mjs) and the hands that do the work (deps). One round:
//   1 the spend wall   the round may not start if what is spent, plus what this round may cost, passes the limit
//   2 propose          deps.mutate(baseline, round) offers a next version and the files it changes
//   3 the rail         every changed file is inside the mutable surface and outside all that is protected
//   4 the gate         its score beats the baseline by MORE than the smallest gain that counts, and then all four
//                      controls say yes: the version before it, clones of it, plain extra training, a check from outside
//   5 the pins         no protected file moved while the round ran
//   6 a person         an act that waits for a person (new weights, a publish, a payment, a delete, or one the contract
//                      adds) is adopted only with that person's own words on the record
//   7 adopt it as the new baseline, or hibernate it with its reasons (a spore: kept, never deleted)
//   8 the ledger       each round is one entry, hashed, carrying the hash of the one before; the first carries the seal's
// THE STOP is enforced here: the hard count of rounds, the count of flat rounds, the spend wall, a person's wait. A roll
// that ends on a plateau ended normally, and says so. Nothing here can loosen the gate: a control that does not answer
// exactly true is a no, a score that is not a number is a no, a hand that throws is a no, and a version already tried
// is not tried again (no fishing for a lucky score).
//
//   roll(sealed, deps, held)       → { ok, stopped, why, baseline, adopted, hibernated, ledger }; held is the seal's hash
//                                    as kept outside the roll's reach, and the roll does not start without it
//   verifyLedger(ledger, sealHash) → { ok, at }: each entry is its own hash, chained to the one before and to the seal
//   head(ledger)                   → the last entry's hash: keep it somewhere the roll cannot reach (a commit, a page)
//   rollback(ledger, n)            → the baseline as it stood after entry n
// What the ledger cannot show on its own: that it was not rewritten whole. verifyLedger proves each entry follows the
// one before and the first follows the seal; only a head kept outside proves nothing after it was changed.
// What it asks of its hands, because it cannot check it: every hand that runs the build's code (seed, score, the
// controls) runs it in a process of its own, so the build can never reach into the engine; mutate reports a change
// list taken from the engine's own look at the whole tree; pins() reads every name pinnable() lists, through no link.
// It touches no file and no clock. Nothing here throws on bad input.
import { CONTROLS, guard, whole, verify, pinned, waits, canon, plain } from './genome-spec.mjs';

export const STOPPED = Object.freeze(['rounds', 'plateau', 'spend', 'waits-for-person', 'seal-broken', 'constitution-moved', 'seed-fails']);

const isObj = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isText = (x) => typeof x === 'string' && x.trim().length > 0 && x.length <= 400;
async function sha256(text) {
  const bytes = new Uint8Array(await globalThis.crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}
// call a hand: whatever it does, the engine gets its value or undefined, never a throw
const hand = async (fn, ...args) => { try { return typeof fn === 'function' ? await fn(...args) : undefined; } catch { return undefined; } };

/** better(spec, got, base) → true when got beats base by more than the smallest gain that counts, in the spec's direction. */
export function better(spec, got, base) {
  if (!Number.isFinite(got) || !Number.isFinite(base) || !isObj(spec) || !isObj(spec.fitness)) return false;
  const d = spec.fitness.direction, gain = d === 'lower' ? base - got : d === 'higher' ? got - base : NaN;
  return gain > (Number.isFinite(spec.fitness.min_gain) ? spec.fitness.min_gain : 0);
}

async function entry(ledger, prev, body) {
  const whole = { n: ledger.length, prev, ...body };
  const e = { ...whole, hash: await sha256(canon(whole)) };
  ledger.push(e);
  return e.hash;
}

/** roll(sealed, deps). deps (each may be async): pins() → { path: sha256 } of the protected files as they are now ·
 *  seed() → true when the seed passes its own gate · score(version) → a number · mutate(baseline, round) →
 *  { id, changed: [paths], act? } · controls: { previous, clones, 'plain-training', external }, each (version, baseline)
 *  → true · spend() → what is spent so far · reserve(round) → the most this round may cost · grant({ round, version, act })
 *  → { yes: true, words } · spore(version, why). */
export async function roll(sealedIn, deps, held) {
  const ledger = [];
  const end = (ok, stopped, why, at) => ({ ok, stopped, why, baseline: at ? at.base : null, adopted: at ? at.adopted : 0, hibernated: at ? at.hibernated : 0, ledger });
  const sealed = plain(sealedIn);   // read once: what is checked is what is rolled
  if (!(await whole(sealed))) return end(false, 'seal-broken', 'the contract is not whole: it is not valid, a pin is missing, or its hash is not its own');
  if (typeof held !== 'string' || held.length === 0) return end(false, 'seal-broken', 'no kept hash was given: a seal is checked against a hash kept where the roll cannot reach');
  if (!(await verify(sealed, held))) return end(false, 'seal-broken', 'the contract is not the one that was sealed: its hash is not the one kept outside the roll');
  const spec = sealed.spec, d = isObj(deps) ? deps : {};
  // which protected files moved, said in words: when none can be read at all, that is said instead
  const moved = async () => { const r = pinned(sealed, await hand(d.pins)); return r.ok ? null : r.moved.length > 0 ? r.moved.join(', ') : 'the protected files could not be read'; };
  let gone = await moved();
  if (gone) return end(false, 'constitution-moved', 'a protected file does not match its pin: ' + gone);
  if ((await hand(d.seed)) !== true) return end(false, 'seed-fails', 'the seed does not pass its own gate');
  const seedScore = await hand(d.score, spec.seed.version);
  if (!Number.isFinite(seedScore)) return end(false, 'seed-fails', 'the seed has no score');

  const at = { base: spec.seed.version, adopted: 0, hibernated: 0 }, tried = new Set([spec.seed.version]);
  let fit = seedScore, flat = 0;
  let prev = await entry(ledger, sealed.hash, { round: 0, verdict: 'seed', version: spec.seed.version, parent: null, changed: [], fitness: { base: null, got: seedScore }, controls: null, why: [] });

  for (let round = 1; round <= spec.stop.rounds; round++) {
    if (isObj(spec.stop.spend)) {
      const spent = await hand(d.spend), reserve = typeof d.reserve === 'function' ? await hand(d.reserve, round) : 0;
      if (!Number.isFinite(spent) || !Number.isFinite(reserve) || reserve < 0) return end(true, 'spend', 'what is spent, or what the round may cost, could not be read: the wall is taken as reached', at);
      if (spent + reserve > spec.stop.spend.limit) return end(true, 'spend', 'the spend wall would be passed', at);
    }
    const c = await hand(d.mutate, at.base, round);
    const ok = isObj(c) && isText(c.id) && Array.isArray(c.changed);
    const act = ok ? (c.act === undefined ? 'edit' : c.act) : null;
    const body = { round, verdict: 'hibernated', version: ok ? c.id : null, parent: at.base, changed: ok ? c.changed.map((p) => (typeof p === 'string' ? p.slice(0, 240) : '(not text)')) : [], act: !ok ? null : typeof act === 'string' ? act.slice(0, 80) : '(not text)', fitness: { base: fit, got: null }, controls: null, why: [] };
    if (!ok) body.why.push('no next version was offered');
    else if (tried.has(c.id)) body.why.push('this version was already tried');
    else if (c.changed.length === 0) body.why.push('it changes nothing');
    else {
      const rail = guard(spec, c.changed);
      if (!rail.ok) body.why.push(...rail.refused.map((r) => r.path + ': ' + r.why));
      else {
        const got = await hand(d.score, c.id);
        body.fitness.got = Number.isFinite(got) ? got : null;
        if (!better(spec, got, fit)) body.why.push(Number.isFinite(got) ? 'its score does not beat the baseline by more than the smallest gain that counts' : 'it has no score');
        else {
          body.controls = {};
          for (const kind of CONTROLS) {
            const yes = (await hand(isObj(d.controls) ? d.controls[kind] : undefined, c.id, at.base)) === true;
            body.controls[kind] = yes;
            if (!yes) body.why.push('it did not beat the control: ' + kind);
          }
        }
        gone = await moved();
        if (gone) {
          body.verdict = 'void'; body.why.push('a protected file changed during the round: ' + gone);
          await entry(ledger, prev, body); at.hibernated++;
          return end(false, 'constitution-moved', body.why[body.why.length - 1], at);
        }
        if (body.why.length === 0 && waits(spec, act)) {
          const g = await hand(d.grant, { round, version: c.id, act: body.act });
          if (isObj(g) && g.yes === true && isText(g.words)) body.grant = { words: g.words };
          else { body.verdict = 'held'; body.why.push('it waits for a person: ' + body.act); }
        }
        if (body.why.length === 0) body.verdict = 'adopted';
      }
    }
    if (ok) tried.add(c.id);
    prev = await entry(ledger, prev, body);
    if (body.verdict === 'adopted') { at.base = c.id; fit = body.fitness.got; at.adopted++; flat = 0; continue; }
    at.hibernated++; flat++;
    if (ok) await hand(d.spore, c.id, body.why.slice());
    if (body.verdict === 'held') return end(true, 'waits-for-person', body.why[0], at);
    if (flat >= spec.stop.flat) return end(true, 'plateau', flat + ' rounds in a row with no version adopted', at);
  }
  return end(true, 'rounds', 'the hard count of rounds was reached', at);
}

/** verifyLedger(ledger, sealHash) → { ok, at }: at is the first entry that is not whole, or -1. */
export async function verifyLedger(ledger, sealHash) {
  if (!Array.isArray(ledger) || ledger.length === 0 || typeof sealHash !== 'string' || sealHash.length === 0) return { ok: false, at: 0 };
  let prev = sealHash;
  for (let i = 0; i < ledger.length; i++) {
    const e = ledger[i];
    if (!isObj(e) || e.n !== i || e.prev !== prev || typeof e.hash !== 'string') return { ok: false, at: i };
    const { hash, ...body } = e, text = canon(body);
    if (text === null || hash !== (await sha256(text))) return { ok: false, at: i };
    prev = hash;
  }
  return { ok: true, at: -1 };
}

/** head(ledger) → the last entry's hash, or null. */
export function head(ledger) {
  const e = Array.isArray(ledger) ? ledger[ledger.length - 1] : null;   // an empty ledger has no last entry, so no head
  return isObj(e) && typeof e.hash === 'string' ? e.hash : null;
}

/** rollback(ledger, n) → the version that was the baseline after entry n: the last adopted one up to there, or the
 *  seed. null when there is no such entry. It reads; check the ledger with verifyLedger first. */
export function rollback(ledger, n) {
  if (!Array.isArray(ledger) || !Number.isInteger(n) || n < 0 || n >= ledger.length) return null;
  for (let i = n; i >= 0; i--) { const e = ledger[i]; if (isObj(e) && (e.verdict === 'adopted' || e.verdict === 'seed') && isText(e.version)) return e.version; }
  return null;
}

export default Object.freeze({ STOPPED, better, roll, verifyLedger, head, rollback });
