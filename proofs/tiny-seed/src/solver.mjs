// solver.mjs — the tiny seed's subject: it adds two whole numbers, but only up to its reach; past it, it gives up.
// This file is the whole mutable surface. Each version the roll offers is this file with a larger REACH.
export const REACH = 4;
export const add = (a, b) => (a <= REACH && b <= REACH ? a + b : null);
