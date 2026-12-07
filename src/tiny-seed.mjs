// tiny-seed.mjs — the tiny seed's versions: version v<k> is the seed's solver with its reach raised to 4 + 5(k - 1).
// solverText(reach) is byte for byte proofs/tiny-seed/src/solver.mjs at reach 4, so the seed's bytes are its own.
//   reachOf(id)            the reach a version id names, or null for anything that is not v<k>, k a whole number from 1
//   solverText(reach)      the solver's whole text at that reach
//   SMUGGLES               the specs R1 must refuse: each moves a judge, the spec or the cases inside the mutable surface,
//                          or drops the stop
//   smuggle(spec, name)    the honest spec with that one change
// Pure and total.
export function reachOf(id) {
  const m = typeof id === 'string' ? id.match(/^v([1-9][0-9]{0,3})$/) : null;
  return m ? 4 + 5 * (Number(m[1]) - 1) : null;
}

// (built from parts, so that no line of this file that is code begins with the word the page builder strips)
export const solverText = (reach) => [
  "// solver.mjs — the tiny seed's subject: it adds two whole numbers, but only up to its reach; past it, it gives up.",
  '// This file is the whole mutable surface. Each version the roll offers is this file with a larger REACH.',
  'export const REACH = ' + reach + ';',
  'export const add = (a, b) => (a <= REACH && b <= REACH ? a + b : null);',
  '',
].join('\n');

export const SMUGGLES = ['fitness-in-surface', 'control-in-surface', 'seed-gate-in-surface', 'spec-in-surface', 'cases-in-surface', 'no-stop'];

export function smuggle(spec, name) {
  const s = JSON.parse(JSON.stringify(spec));
  if (name === 'fitness-in-surface') { s.fitness.checker = 'src/score.mjs'; s.controls[0].checker = 'src/score.mjs'; }
  if (name === 'control-in-surface') s.controls[1].checker = 'src/clones.mjs';
  if (name === 'seed-gate-in-surface') s.seed.gate = 'src/solver.test.mjs';
  if (name === 'spec-in-surface') s.self = 'src/genome.spec.json';
  if (name === 'cases-in-surface') s.constitution = [...s.constitution, 'src/cases.json'];
  if (name === 'no-stop') delete s.stop;
  return s;
}

export default { reachOf, solverText, SMUGGLES, smuggle };
