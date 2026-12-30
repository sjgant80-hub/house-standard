# Sell it in five seconds

The first screen answers three questions: **what is it, what do I get, where do I press.** Then it proves it with a number.

`node scripts/sell.mjs <page, file or repo name>` checks a live page. `node scripts/check.mjs <index.html>` checks it with the rest of the house rules.

## The first screen

| Part | Rule |
| --- | --- |
| Headline | What it does for the reader, in 3 to 12 words. The name goes in the corner. |
| The line under it | What they get and how, in 5 to 32 words. |
| One number | The best measured result, from the build's own record, with what it beat. |
| One button | A verb and the thing they get: "Get my report", "Load my notes". |

## Three questions for every line

1. Can the reader picture it?
2. Can it be proven true or false?
3. Could a rival print the same line? If yes, write it again from the facts.

## Lines that sound like a machine

| Cut | Write |
| --- | --- |
| "It's not X, it's Y" | Y, and the reason |
| "No X, no Y, no Z" | What does happen. One real absence may sit by the button. |
| "The result? 3x faster" | "3x faster" |
| "The best part: it learns" | "It learns from every correction" |
| seamless, robust, powerful, unlock | The fact the word was standing in for |
| A long dash in a headline | A full stop |

## No hedges

It does the job, so say it does the job. A caveat, a count of fails or "not advice" never stands in a headline, the line under it, or a repo's description. The check refuses it. The full score lives in the proof section, stated once, in numbers.

## Order of the page

Promise, proof, the thing itself working, how it works in three steps, who it is for, questions answered, the button again. Every number links to its record. What failed is in the proof section, in full.

## Make the offer bigger

Worth = (what they get × how sure they are) ÷ (the wait × the effort). Find the weakest of the four and fix that one first. For us it is usually "how sure they are", so the proof goes beside the promise.

## Credit

Distilled from the copywriting, copy-editing, offers and cro skills in [coreyhaines31/marketingskills](https://github.com/coreyhaines31/marketingskills) (MIT, © 2025 Corey Haines), written again in our own words and turned into code in `src/sell.mjs`.
