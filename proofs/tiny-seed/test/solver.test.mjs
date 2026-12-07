// solver.test.mjs — the seed's own gate: the seed adds 2 and 2, and gives up past its reach instead of guessing.
export const seedPasses = (add, reach) => add(2, 2) === 4 && add(reach + 1, 0) === null;
