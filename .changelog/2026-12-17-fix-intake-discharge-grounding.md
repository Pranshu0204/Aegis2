---
type: fix
audience: user
area: intake, discharge
text: Intake/Discharge reject partial values; Discharge ties each action to its own drug and detects non-English notes.
---

## Changes
See `docs/decisions/fix-intake-discharge-grounding-decisions.md`.
- **Intake:** before, a value only had to be a substring of its quote ("1 mg" passed inside "81 mg", "daily" inside "twice daily").
  After, it must match as whole tokens, and medication frequency keeps its qualifier. Uses the shared `valueInQuote` (`services/textUtils.ts`).
- **Values (Intake and Discharge):** a dose can no longer come from a fraction (`½`), a decimal comma (`2,5 mg`) or the top of a range
  (`2.5 to 5 mg`, `1 or 2 tablets`), and a frequency can no longer be half of a split schedule (`mane` from `mane and nocte`).
- **Discharge actions:** before, a stop word anywhere in a sentence let any drug in it be labelled "stop" ("Stop ibuprofen and start
  paracetamol" → paracetamol "stop", with no dose warning). After, a cue counts only for the drug it's attached to (no comma, semicolon,
  and/or/then/but between them), each drug needs exactly one matching cue, and a stop attached to no extracted drug rejects the sentence.
  More stop forms are recognised ("stopping", "withheld", "holding", "omitted", "suspended", "do not start/give"). "d/c" and "on hold"
  are treated as ambiguous.
- **Discharge language:** before, non-English notes sent without `language` took the English path. After, notes with non-English markers
  (non-Latin script, accents, common es/pt/fr/de/it words) take the non-English path: actions are shown as "unspecified" and flagged per medication.

## Who is affected
Callers of `POST /api/v1/intake`, `/triage` (it runs Intake) and `/discharge`. Some model outputs that were accepted before are now
rejected (502 `OUTPUT_REJECTED`, reason `VALUE_NOT_IN_QUOTE` or `ACTION_MISMATCH`). That includes "Aspirin 75 mg daily, stop after
3 days", "Stop aspirin and clopidogrel" and sentences containing "d/c". The decision note lists the known false rejections. More notes now get
`ACTION_UNVERIFIED_NON_ENGLISH` gaps. Response shapes are unchanged.

## Migration
None.

## Testing
`npm run test`: 223/223, including 18 new cases, each of which failed before the fix. `npx tsc --noEmit` is clean. An adversarial
healthcare review of the first version found 9 issues; the 10 cases I ran all reproduced and are now fixed and tested (see the decision note). Not tested: real model output (no live OpenRouter call; no `.env`).
