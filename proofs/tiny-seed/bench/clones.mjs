// clones.mjs — the control against clones: two copies of the offered version, built apart, must give the same answers
// to every sum (no luck in it), and the version must beat the baseline built the same way.
export const clones = (addA, addB, baseAdd, cases) => cases.every(([a, b]) => addA(a, b) === addB(a, b)) && cases.filter(([a, b]) => addA(a, b) === a + b).length > cases.filter(([a, b]) => baseAdd(a, b) === a + b).length;
