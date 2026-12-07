// score.mjs — the fitness checker, and the check against the version before: how many of the sums the solver gets right.
export const score = (add, cases) => cases.filter(([a, b]) => add(a, b) === a + b).length;
