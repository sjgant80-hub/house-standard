**Live: https://sjgant80-hub.github.io/house-standard/**

# The house standard

The one starting point for every repository here. A page leads with numbers it can prove, keeps its limits one click
away, and is never a wall of text.

| | |
| --- | --- |
| **7** | rules a built page is held to, by code (`src/standard.mjs`) |
| **5** | parts every page is built from: crystal hero, receipts, stack, glass, honest expander |
| **0** | numbers typed by hand on the front door: each is read from the page that proves it |
| **752 / 752** | planted bugs caught in this repository's own kernels ([the record](data/gates.json)) |
| **6.96x** | smaller than plain JSON at the median, on 52 real growing stores, every one back byte for byte ([the record](data/light-store-run.json)) |

## Use it

```
node scripts/new.mjs <name>          # a new build, opening like the showcase and carrying the organ
node scripts/check.mjs <index.html>  # hold any built page to the standard
node scripts/sell.mjs <url or repo>  # does the first screen sell?
node scripts/read.mjs <index.html>   # can a twelve-year-old read it? school year, long words, trade words
```

## What is in here

| Where | What |
| --- | --- |
| `vendor/light/` | LIGHT, the estate's own lossless codec (Konomi architecture, created by Thomas Frumkin), vendored and pinned, with `light-store.mjs`: every repository born here keeps its stores in LIGHT, reads old JSON too, and never throws on a damaged file |
| `kit/house.css` | the token sheet and the five components |
| `kit/crystal.js` | the hero: a 32-faced crystal ray-traced in one shader, each face bound to a receipt |
| `kit/house.js` | the motion: rising in, numbers running up, light under the pointer |
| `src/standard.mjs` | the ship gate: seven rules, one verdict |
| `src/sell.mjs`, `SELL.md` | does the first screen sell? What it is, what you get, where to press, one number, and it sounds like a person |
| `scripts/wrap-page.mjs`, `scripts/wrap.mjs` | lift an old plain page into the crystal house, with every working part kept |
| `src/plain.mjs` | the reading-age check: the school year a page needs, its long words, its trade words |
| `src/receipts.mjs`, `src/flagship.mjs` | read each flagship's sealed numbers from its own page |
| `src/genome-spec.mjs` | the contract a self-improving build fills in, and the guard that keeps its judge out of its reach |
| `src/roll.mjs` | the roll engine: each next version is checked against its judge and four controls, kept or set aside, and written to a chained record |
| `scaffold/` | what a new build starts from: page, kit, genome cell, seal, gate, CI, page test |
| `scripts/retrofit.mjs`, `retrofit/` | bring an older build's page up to the standard in place, keeping everything it proves |

<details><summary>The seven rules</summary>

| | Rule | A page passes when |
| --- | --- | --- |
| H1 | The kit | it has the crystal hero, receipts, a stack, a glass with something to press, an honest expander |
| H2 | The law of the page | no paragraph over 45 words greets a visitor, and the default view is at most 1,250 words |
| H3 | Receipts | every receipt carries its source one click away, or says it is still sealing |
| H4 | Nothing unfinished | no placeholder is on the page, and no id is on two elements |
| H5 | The fail-wall | at least three limits sit behind a click, and a failure or unfinished part is shown as one |
| H6 | One identity | the committed-dark tokens and the three faces |
| H7 | House rules | the credit line (or the page's own written reason for leaving it off, which the gate shows), no price, no private shorthand |

The gate cannot tell whether a number is true. That is what each build's own seal, mutation gate and records are for.
It tells whether the page is built the way the standard requires.

</details>

<details><summary>The organ every repository carries</summary>

A birth check in CI (the estate genome), and a quantum gate that re-scans every build for a lock a quantum computer
breaks. Claims registered before any run. A hash seal over everything that can change
a result. A clean mutation gate on every kernel. Every published number re-derived in the browser, with no model.
Failures kept on the page, in red. Inputs verified and recorded; a hash that does not match is stopped and written down.

</details>

<details><summary>Where each flagship stands</summary>

The live page holds each flagship's page to the standard in your browser, and shows the result. A page that fails stays
on that wall, in red, until it is rebuilt. The rest of the estate is brought over in order of what is public-facing.

</details>

MIT licence (holder Simon Gant). Built by Kar. Supplied by [AI Native Solutions](https://www.ai-nativesolutions.com).

Powered by the Konomi architecture, created by Thomas Frumkin.
