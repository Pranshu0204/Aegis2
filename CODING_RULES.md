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
// BAD (still in src/server/services/intake.ts:52-53, see project-status.md Known bug 1)
norm(quote).toLowerCase().includes(norm(v).toLowerCase())
// GOOD (valueInQuote in src/server/services/discharge.ts)
const lead = /^\d/.test(v) ? String.raw`(?<![\w.\-–/])` : String.raw`(?<!\w)`;
const re = new RegExp(`${lead}${escapeRegExp(v)}(?!\\w|\\.\\d)`, 'g');
```
**Corollary:** `tests/discharge.test.ts` (`0.5 mg` vs `5 mg`). **Required follow-up:** apply the same check to Intake, with a test.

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
