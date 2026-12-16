# Discharge module + required `age_years` (Step 2, #1): decisions

Status: decided by Pranshu, around 2026-10-08 (file dates; the exact date is TBD, ask owner); committed 2026-12-17 on branch `feat/1-discharge-grounding`.
Written after the fact on 2026-12-17 from `changelog.md`, `project-status.md` and the code. Delete this note or fold it into
`project-status.md` once it's confirmed and merged.

The spec's Discharge module "generates patient discharge instructions, follow-up schedules, and medication regimens".
Generating these freely would let the model invent doses or appointments, so the module restates and flags instead.
Pediatric vital ranges also made an "unknown age" path unsafe.

## Decisions
| # | Question | Decision | Why |
|---|---|---|---|
| 1 | Generate or extract the discharge content? | **Extractive only:** restate the medications and follow-up written in the clinician's notes; never invent or fill in. (Pranshu) | Grounding mandate; an invented dose is a patient-safety failure. This narrows the spec's "generates". |
| 2 | How is each item grounded? | Every item needs a verbatim `source_quote`; every value (name, dose, frequency, route, duration, appointment with/when/reason) must appear **as whole tokens** inside its own quote. | Review finding: a substring match let "5 mg" pass inside "0.5 mg" (`CODING_RULES.md` #2). |
| 3 | Could a "stop" instruction come back as "take"? | The medication `action` (start/continue/stop/change/unspecified) is checked against its whole sentence and fails closed. "Do not stop", conditional holds and "avoid" are **rejected for clinician review**; a replaced drug must be "stop". | Reversing an action is the worst-case error. |
| 4 | Who writes the gap warnings? | The server, with fixed wording (`GAP_MESSAGES` in `types/discharge.ts`): missing dose/frequency, missing follow-up timeframe, no follow-up, a possibly missed med or follow-up, allergy status not documented, `COMPLEX_SCHEDULE`. | The model can't weaken or omit a warning. |
| 5 | Notes not in English? | When the request **declares** a non-English `language`, every action shows as "unspecified" and each medication is flagged. `language` defaults to English; since 2026-12-17 the notes are also checked for non-English markers (`fix-intake-discharge-grounding-decisions.md`). | The action-verb checks are English-only. |
| 6 | Is `age_years` optional? | **Required on every module request** (0–120, decimal years). A missing value gets 400 and no model is called. The "unknown age → adult ranges" path is removed. (Pranshu) | Pediatric ranges depend on it. **Breaking API change** for all callers. |

## Assumptions
- No callers exist yet (there's no client), so the breaking `age_years` change needs no migration. To confirm with the owner.
- `age_years` is supplied by the caller; it isn't extracted from the text (`project-status.md` Open question 6).

## Mismatches found
- Decision 3 as built is sentence-level, not per drug. A stop instruction can't come back as "take", but a drug
  to start that shares a sentence with another drug's stop instruction can be labelled "stop" with no gap warning
  (found 2026-12-17 in the healthcare review). **Fixed** 2026-12-17: see `fix-intake-discharge-grounding-decisions.md`.
- A request without `age_years` now gets a 400 with no red-flag screen at all (previously it fell back to adult ranges).
  Any future client must make sure a missing age can never silently drop the screen.
- The spec says "generates … instructions"; the build only restates them (decision 1). Not settled: confirm that the spec wording should change.
- The `changelog.md` entry "Triage ESI 1 floor and age-aware vitals" still describes an optional `age_years`; it's superseded by decision 6.

## Tests / verified
- Automated: `tests/discharge.test.ts` (40 cases) and `tests/dischargeRoute.test.ts` (5 cases); route tests updated for the required `age_years`.
  Re-run on 2026-12-17: 205/205 pass, `tsc --noEmit` clean.
- By hand: TBD (ask owner). There's no `.env` in the repo, so no live OpenRouter call is evident.
- Not done: the healthcare **re-review** after the critical fixes.

## Not done here (follow-ups)
- ~~Apply the same whole-token matching to Intake~~ Done 2026-12-17 (`fix-intake-discharge-grounding-decisions.md`).
- Add a `.changelog/` entry when this goes to a PR. Its current entry is in the frozen `changelog.md`.
- ~~Open a GitHub issue and move this work to a feature branch~~ Done 2026-12-17: #1, branch `feat/1-discharge-grounding`.

## Open questions
- Who does the healthcare re-review, and when? (owner)
