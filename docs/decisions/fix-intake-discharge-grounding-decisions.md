# Intake and Discharge grounding fixes (#1): decisions

Status: requested by Pranshu on 2026-12-17 ("fix the Intake and Discharge bugs"); implementation choices by the
coding agent, to be confirmed by Pranshu. Committed 2026-12-17 on branch `feat/1-discharge-grounding` (#1); PR not opened yet. Delete this note or fold it into
`project-status.md` once it's confirmed and merged.

Fixes `project-status.md` Known bugs 1–3, found on 2026-12-17 while reading the code and in the healthcare review of the docs.
Each one lets a wrong clinical value or action through to the clinician without a warning.

## Decisions
| # | Question | Decision | Why |
|---|---|---|---|
| 1 | How should Intake check values against quotes? | Reuse Discharge's whole-token `valueInQuote`, moved to `services/textUtils.ts`. Medication frequency also gets the qualifier check. **Behaviour change:** Intake now rejects `"1 mg"` from `"81 mg"`, `"5 mg"` from `"0.5 mg"`, `"2 days"` from `"12 days"` and `"daily"` from `"twice daily"` (`VALUE_NOT_IN_QUOTE`). | One rule in one place (`CODING_RULES.md` #2). |
| 2 | How should an action cue be attributed to a drug? | **Attachment, not clause splitting** (revised after the adversarial review). A cue counts for a drug only if no separator (`,` `;` and/or/then/but/plus/while) sits between them. A label holds only if exactly one action type is attached to the drug and it matches. `unspecified` is allowed only when the sentence has no stop cue. **Behaviour change:** "Stop ibuprofen and start paracetamol" accepts ibuprofen=`stop` and paracetamol=`start`, and rejects paracetamol=`stop`. "Continue metformin, start gliclazide" rejects gliclazide=`continue`. | The first version (split the sentence into clauses) let a later stop clause vanish ("Continue warfarin 5 mg daily, stop 5 days before surgery" passed as `continue`). The reviewer found this, and it reproduced. |
| 3 | What about a stop cue attached to no extracted drug? | **Reject every label in that sentence.** Covers "Continue warfarin …, stop 5 days before surgery", "Aspirin 75 mg daily, stop after 3 days" and a stopped drug the model omitted. | The stop might belong to the drug being labelled. Never guess. |
| 4 | Which words count as stop cues? | Added "do not/don't start, restart, resume, begin, give, use" and the missing forms: stopping, stops, holding, holds, withheld, withholding, avoided/avoiding, omitted, suspend\*, pause\*. **"d/c" and "on hold" are ambiguous:** any label in such a sentence is rejected. | "Stopping ramipril …, starting amlodipine" passed ramipril as `start`; "Do not start aspirin" passed as `start`; "d/c" also means discharge. |
| 5 | How to tell when notes aren't in English? | English only if the request's `language` is English **and** the notes show no non-English markers: non-Latin script, accented Latin letters, or common Spanish/Portuguese/French/German/Italian function words and medication verbs. Otherwise the existing non-English path applies (actions → `unspecified`, `ACTION_UNVERIFIED_NON_ENGLISH` per medication). **Behaviour change** for undeclared non-English notes. | Fails closed. The response never shows a model's action label it couldn't verify. |
| 6 | How strict should value matching be? | Also block a value that comes from a fraction (`½` → NFKC `1⁄2`), a decimal comma (`2,5 mg`), the top of a range (`2.5 to 5 mg`, `1 or 2 tablets`, Unicode dashes), or the first half of a split frequency (`mane` from `mane and nocte`). This applies to Intake and Discharge. | Found by the adversarial review; each was a 2x to 4x dose error or a halved frequency. |

## Assumptions
- The marker list catches most real non-English discharge notes. A non-English note with no marker is still treated as
  English (`ponytail:` ceiling in `discharge.ts`; upgrade path: a language-ID library). Confirm with Pranshu.
- Accented letters in otherwise English notes (e.g. a patient name like "Zoë") flip the notes to the non-English path.
  That's acceptable because it only adds flags and hides unverified labels. Confirm with Pranshu.

## Mismatches found
- None between docs and code beyond the known bugs being fixed.

## Known false rejections (fail closed, the clinician reads the notes; checked 2026-12-17)
- "Stop aspirin and clopidogrel": the cue isn't next to the second drug.
- "Simvastatin 20 mg nocte, avoid grapefruit juice" and "Paracetamol 1 g qds, do not take more than 4 g in 24 h": the stop-like cue makes `unspecified` unsafe. These were already rejected before this fix.
- English notes containing accented eponyms or names (Ménière, Sjögren, Guillain-Barré, Zoë), or "G2 para 1", go down the non-English path: actions are shown as `unspecified` and flagged.

## Tests / verified
- Tests were written first and failed before each fix: 10 for bugs 1–3, then 8 more from the adversarial review, with 1 reworked (18 new in total). `npm run test`: 223/223; `tsc` clean (2026-12-17).
- Adversarial healthcare review (`ecc:healthcare-reviewer`, 2026-12-17) of the first version found 9 issues. All 6 action cases and all 4 value cases were reproduced with a script and are now covered by tests.
- Accepted correctly (script, 2026-12-17): "Stop X; start Y", "Discontinue X, commence Y", "Cease X and add Y", "No longer taking X, continue Y", "X stopped, Y started", "Ibuprofen - stop", "Increase ramipril to 5 mg".
- Not tested: real model output (no `.env`, so no live OpenRouter call).

## Not done here (follow-ups)
- Open a PR from branch `feat/1-discharge-grounding` into `main` and get the healthcare re-review before merging.
- The Triage keyword screen is still English-only (`project-status.md` Open question 10).

## Open questions
- Should the known false rejections be reduced (for example, by distributing a leading stop over a list "Stop A and B"), or by showing such drugs as `unspecified` with a new "action not verified" gap instead of rejecting the whole output? (Pranshu)
