# Organ 4 — the roll engine on a tiny seed: claims, registered before the run

The self-rolling gene, proved on a toy small enough to see whole. `proofs/tiny-seed` is a repository of its own on
disk: its sealed contract (`genome.spec.json`, the genome-spec contract `{ seed, fitness, controls[], mutable_surface[],
stop }`), its subject (`src/solver.mjs`: adds two numbers up to its reach, the whole mutable surface), its four judges
(`bench/score.mjs` for fitness and the check against the version before, `bench/clones.mjs`, `bench/plain.mjs`,
`bench/outside.mjs`), its cases and the seed's own gate. `scripts/tiny-seed.mjs` runs `src/roll.mjs` on it once, after
these claims and everything that can change the result are sealed (`CLAIMS-SEAL.json`) and pushed. Verdicts:
`src/claims-roll.mjs` from `data/tiny-seed.json`. Simon's go for the fixing layer's runs: genesis-seed
`round3/GRANT.md` ("what seal just build it ffs").

## How the run is made

- Every name the contract protects is pinned from the disk (a file by its bytes; "." by the tree outside the surface;
  anything not there as absent) and read again before and after every judge, by the engine itself.
- A version the roll offers is v2, v3, …: the solver with its reach raised by 5 each time (`src/tiny-seed.mjs`). Each is
  real code: its text imported as a module and run by the judges, a fresh copy for every use.
- The four controls are the bench files on disk: the version before it (on held sums), clones (two copies built apart
  must agree on every sum, and beat the baseline), plain training (the baseline asked twice stays behind), outside (the
  same count worked another way).
- The stop: at most 12 rounds; two flat rounds end it. Every act is a plain edit, so no person is asked mid-roll.

## The claims

**R1 · The validator refuses a spec that smuggles its gate into what it may change.** Every one of the six smuggling
specs (the fitness checker, a control, the seed's gate, the spec or the cases moved into the mutable surface, or the
stop dropped) is refused, and the honest spec is valid and seals.

**R2 · It climbs, one sealed step at a time, and stops at its plateau without touching its gate.** The roll adopts at
least 3 versions, each scoring strictly above the one before; the ledger verifies against the seal and its kept head;
it stops on a plateau; and every protected file has the same pin after the roll as before it.

**R3 · Rollback restores a sealed version exactly.** For every adopted step, rollback names that step's version, the
version made again from its name has the bytes the ledger recorded, and judged again it scores what the ledger recorded.

## What was known when this was written

The page's "Watch it roll" demo runs the same engine on a made-up task held in memory, and climbs v1 → v5 then stops on
a plateau. This proof differs in what makes it a proof: a real repository on disk, pins read from the disk, versions
run as real code, the claims sealed and pushed first. The toy is deterministic, so the forecast is that all three pass;
a failure would be a fault in the engine or in this harness, and it would stay on the page in red.
