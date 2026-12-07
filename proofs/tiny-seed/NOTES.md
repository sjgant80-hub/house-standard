# Notes after the seal (no claim or bar changed by any of them)

- **7 Dec 2026 · run 2.** Run 1 (house-standard commit c6e8dd6, sealed at 303c6c7) was made against
  `src/genome-spec.mjs` as it stood then. The next commit fixed the CI mutation job that GitHub's runner had been
  killing since 5 Dec: one mutant made `validate()` list about two million faults on a test's wide spec and exhausted
  the runner's memory. `validate()` now lists at most 1,000 faults and then one saying there were too many. That
  changes `src/genome-spec.mjs`, a file run 1's seal covers, so run 1's seal no longer holds on the current tree. Run 1
  is not remade: its seal and record stay as they were. **Run 2** seals the same claims (`CLAIMS.md`, byte for byte)
  against the current code (`CLAIMS-SEAL-2.json`, `scripts/tiny-seed-2.mjs`) and is checked by CI. It must give run 1's
  verdicts; whether it does is written in `data/tiny-seed-2.json` beside run 1's.
