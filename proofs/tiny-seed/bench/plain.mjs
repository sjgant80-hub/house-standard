// plain.mjs — the control against plain training: the baseline asked again and again (it cannot get better by being
// asked twice) must stay behind the offered version on the held sums.
export const plain = (add, baseAdd, held) => { const again = [...held, ...held]; return again.filter(([a, b]) => baseAdd(a, b) === a + b).length / 2 < held.filter(([a, b]) => add(a, b) === a + b).length; };
