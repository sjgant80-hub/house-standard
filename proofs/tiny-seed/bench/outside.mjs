// outside.mjs — the check from outside: the same count, worked out another way (each sum as BigInt, compared as text),
// so a fault shared by the solver and score.mjs's arithmetic would show as a disagreement.
export const outside = (add, cases) => cases.filter(([a, b]) => { const got = add(a, b); return got !== null && String(got) === String(BigInt(a) + BigInt(b)); }).length;
