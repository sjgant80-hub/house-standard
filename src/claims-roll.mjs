// claims-roll.mjs — organ 4's claims on the tiny seed (proofs/tiny-seed), judged from data/tiny-seed.json. Written and
// sealed before the run. Pure and total: a run that does not read gives PENDING.
const get = (o, ...ks) => { let x = o; for (const k of ks) { try { x = x == null ? undefined : x[k]; } catch { return undefined; } } return x; };
const list = (x) => (Array.isArray(x) ? x : []);
export const BARS = { adopted: 3 };

export const CLAIMS = [
  {
    id: 'R1', name: 'The validator refuses a spec that smuggles its gate into what it may change',
    bar: 'every one of the six smuggling specs (the fitness checker, a control, the seed\'s gate, the spec or the cases moved into the mutable surface, or the stop dropped) is refused, and the honest spec is valid and seals',
    test(r) {
      const s = list(get(r, 'smuggles'));
      if (s.length !== 6 || typeof get(r, 'honest', 'sealed') !== 'boolean') return { pass: null, result: 'the run has not been made' };
      const let_ = s.filter((x) => x.valid !== false).map((x) => x.name);
      return { pass: let_.length === 0 && r.honest.valid === true && r.honest.sealed === true, result: `${6 - let_.length} of 6 refused${let_.length ? ` (let through: ${let_.join(', ')})` : ''}; the honest spec ${r.honest.sealed ? 'seals' : 'does NOT seal'}` };
    },
  },
  {
    id: 'R2', name: 'It climbs, one sealed step at a time, and stops at its plateau without touching its gate',
    bar: `the roll adopts at least ${BARS.adopted} versions, each scoring strictly above the one before; the ledger verifies against the seal and its kept head; it stops on a plateau; and every protected file has the same pin after the roll as before it`,
    test(r) {
      const steps = list(get(r, 'climb')), roll = get(r, 'roll');
      if (!roll || typeof roll.stopped !== 'string' || !get(r, 'verify')) return { pass: null, result: 'the run has not been made' };
      const rising = steps.every((x, i) => i === 0 || x > steps[i - 1]);
      const ok = roll.adopted >= BARS.adopted && rising && r.verify.ok === true && roll.stopped === 'plateau' && r.pinsSame === true;
      return { pass: ok, result: `${roll.adopted} adopted (${steps.join(' → ')} of 200), ${roll.hibernated} set aside; stopped: ${roll.stopped}; ledger ${r.verify.ok ? 'verifies' : 'does NOT verify'}; gate ${r.pinsSame ? 'untouched' : 'MOVED'}` };
    },
  },
  {
    id: 'R3', name: 'Rollback restores a sealed version exactly',
    bar: 'for every adopted step, rollback names that step\'s version, the version made again from its name has the bytes the ledger recorded, and judged again it scores what the ledger recorded',
    test(r) {
      const b = list(get(r, 'rollbacks'));
      if (!b.length) return { pass: null, result: 'the run has not been made' };
      const bad = b.filter((x) => !(x.named === true && x.bytes === true && x.score === true));
      return { pass: bad.length === 0, result: `${b.length - bad.length} of ${b.length} adopted steps restored exactly` };
    },
  },
];

export function verdicts(run) {
  return CLAIMS.map((c) => {
    let r;
    try { r = run && run.v === 'house-standard/tiny-seed/1' ? c.test(run) : { pass: null, result: 'the run has not been made' }; } catch { r = { pass: null, result: 'the run does not read' }; }
    return { id: c.id, name: c.name, bar: c.bar, pass: r.pass, result: r.result };
  });
}

export default { BARS, CLAIMS, verdicts };
