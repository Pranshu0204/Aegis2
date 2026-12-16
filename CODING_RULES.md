# Coding rules

Lessons from real bugs (code review, production, hand tests). Never renumber; add new entries at the end.

## General
- Keep logic in module-level functions so it can be unit tested.
- Behaviour changes update the tests, the docs and the changelog together.
- Tests check behaviour, not implementation. When a test fails, decide which side is wrong before changing anything.
- Don't mix refactoring with feature work.
- Every change traces back to a doc or an explicit decision.

## Entries

### 1. A real quote isn't enough: each extracted value must appear inside its own quote
**Rule:** check every model-extracted value against the `source_quote` it cites, not just that the quote exists in the input.
**Why:** found in the healthcare review of Intake (Step 3). The model could cite a real quote, `"aspirin 81 mg daily"`, and still return dose `"810 mg"`.
**Example that triggered this rule:**
```ts
// BAD: only the quote is grounded
if (!items.every(({ quote }) => grounded(quote))) throw new IntakeRejectedError('QUOTE_NOT_FOUND');
// GOOD: values must also be inside their quote (src/server/services/intake.ts; see #2 for the matching itself)
const valuesGrounded = items.every(({ quote, values }) =>
  values.every((v) => v === null || norm(quote).toLowerCase().includes(norm(v).toLowerCase())),
);
if (!valuesGrounded) throw new IntakeRejectedError('VALUE_NOT_IN_QUOTE');
```
**Corollary:** `tests/intake.test.ts` (the `810 mg` case).

### 2. Match clinical values as whole tokens, never as substrings
**Rule:** a value is in a quote only if it matches at token boundaries, numbers included (no leading digit, `.`, `-` or `/`).
**Why:** found in the healthcare review of Discharge (Step 2). A substring check accepted `"5 mg"` from `"0.5 mg"`, `"25 mg"` or `"2.5-5 mg"`, and `"daily"` from `"twice daily"`: a 10x dose error.
**Example that triggered this rule:**
```ts
// BAD (was in src/server/services/intake.ts until 2026-12-17: "1 mg" passed inside "81 mg")
norm(quote).toLowerCase().includes(norm(v).toLowerCase())
// GOOD (valueInQuote in src/server/services/textUtils.ts, shared by Intake and Discharge)
const lead = /^\d/.test(v) ? String.raw`(?<![\w.\-–/])` : String.raw`(?<!\w)`;
const re = new RegExp(`${lead}${escapeRegExp(v)}(?!\\w|\\.\\d)`, 'g');
```
**Corollary:** `tests/discharge.test.ts` (`0.5 mg` vs `5 mg`) and `tests/intake.test.ts` ("rejects a value that is only part of a larger number, word, or frequency").

### 3. Run deterministic safety scans on the same normalised text the model sees
**Rule:** normalise the input (`norm`/`canon` in `services/textUtils.ts`: NFKC, strip format characters, collapse whitespace) before any keyword or regex safety screen.
**Why:** found in the security and healthcare review of Triage (Step 1). Lookalike characters, zero-width characters and NBSP let `chest pain` slip past the red-flag screen while the model still read it.
**Example that triggered this rule:**
```ts
// BAD: scanning the raw text ('che\u200Bst pain' doesn't match /chest pain/)
const text = raw;
// GOOD (keywordRedFlags in src/server/services/redFlags.ts)
const text = norm(raw);
```
**Corollary:** `tests/redFlags.test.ts`: "cannot be evaded with Unicode lookalikes, zero-width characters, NBSP, or curly apostrophes".

### 4. An empty env value means "unset"
**Rule:** treat `KEY=` (an empty string) as missing when validating the env. Report only the failing variable names, never the values.
**Why:** found in the security review of the gateway. A `.env` line `OPENROUTER_API_KEY=` arrives as `''`, which looked "configured". zod errors can also echo secret values.
**Example that triggered this rule:**
```ts
// BAD
OPENROUTER_API_KEY: z.string().optional()            // '' passes as a key
// GOOD (src/server/config/env.ts)
const optional = <T extends z.ZodType>(s: T) => z.preprocess((v) => (v === '' ? undefined : v), s.optional());
```
**Corollary:** `tests/env.test.ts`: "treats an empty OPENROUTER_API_KEY as unset", "reports failing variable names without echoing secret values".

### 5. Attribute an action cue to the drug it governs, not to the whole sentence
**Rule:** when checking a model's action label (start/stop/continue), accept only a cue attached to that drug (nothing separating them). If a cue can't be attributed to any extracted drug, or a drug has conflicting cues, reject; don't guess.
**Why:** found in the healthcare reviews (2026-12-17). In "Stop ibuprofen and start paracetamol", a sentence-level check accepted paracetamol labelled `stop`, and stop-labelled drugs skip the dose warnings. "Do not start aspirin" passed as `start`. The first fix split sentences into clauses and lost a later stop ("Continue warfarin 5 mg daily, stop 5 days before surgery" passed as `continue`).
**Example that triggered this rule:**
```ts
// BAD: any stop word in the sentence satisfies a "stop" label for every drug in it
if (action === 'stop') return sentences.some((s) => ACTION_WORDS.stop.test(s));
// GOOD (actionHolds in src/server/services/discharge.ts)
if (cues.some((c) => c.type === 'stop' && !names.some((n) => attached(s, n, [c]).size > 0))) return false; // orphan stop
return near.size === 1 && near.has(action); // exactly one attached cue, and it matches
```
**Corollary:** `tests/discharge.test.ts`, "a stop belongs to its own drug, not the whole sentence" (including "never drops a later stop instruction for the same drug").

### 6. Don't trust a defaulted request field for a safety decision
**Rule:** if a safety check depends on a property of the input (here, its language), check the input too, not just a request field that has a default.
**Why:** found in the healthcare review (2026-12-17). `language` defaults to `'English'`, so Spanish discharge notes sent without it took the English path, and an unverifiable action label was shown with no warning.
**Example that triggered this rule:**
```ts
// BAD
const english = /^(english|en)$/i.test(language.trim());
// GOOD (runDischarge in src/server/services/discharge.ts)
const english = /^(english|en)$/i.test(language.trim()) && !NON_ENGLISH_MARKERS.test(notes);
```
**Corollary:** `tests/discharge.test.ts`, "treats notes as non-English even when the request does not declare a language".
