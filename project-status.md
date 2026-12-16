# AEGIS: status and roadmap

State and priorities; this changes often. Structure is in `architecture.md`, rules in `AGENTS.md`, the "why" in `docs/decisions/`.

**Objective:** turn the Google AI Studio prototype (six clinical modules: Triage, Discharge, Intake, Caregiver,
Chatbot, Voice) into a clinician-supervised copilot. Every clinical claim is grounded and explainable, outputs
are verified by layered hallucination checks, and secrets stay server-side. Phase 1 = Option A (hosted models via OpenRouter + RAG). See `project-spec.md`.

## Status (newest first)
- **2026-12-17 (#1, branch `feat/1-discharge-grounding`, PR not opened):** fixed Known bugs 1–3 and 9 more issues from an adversarial healthcare review (whole-token values including fractions, decimal commas and ranges; Discharge actions must be attached to their own drug; more stop forms; non-English notes detected even when `language` isn't declared). 223 tests pass. Some phrasings are now rejected (fail closed). See `docs/decisions/fix-intake-discharge-grounding-decisions.md`.
- **2026-12-17 (no issue):** rewrote the initial commit (`79351e7` → `3a24ea5`) to drop a co-author trailer, and moved the rules file to `AGENTS.md`; set up the docs: `AGENTS.md` rewritten as rules only, `architecture.md` reshaped
  into the context doc, this status doc, `CODING_RULES.md`, `docs/decisions/`, and per-PR `.changelog/`.
  205 tests and `tsc` pass. See `.changelog/2026-12-17-docs-bootstrap.md`.
- **2026-10-08 (Step 2, #1; committed 2026-12-17 on branch `feat/1-discharge-grounding`):** Discharge module built (extractive only)
  and `age_years` made required on every module request (**breaking change**). The healthcare review's critical findings are fixed,
  but the re-review hasn't happened. See `docs/decisions/step-2-discharge-decisions.md`.
- **2026-10-08 (commit `3a24ea5`, no issue):** Steps 0, 8, 7, 3 and 1 landed in one commit: the gateway, the
  OpenRouter fallback wrapper, the model router, Intake and Triage. Security and healthcare reviews applied. No decision notes (this predates the doc setup).

## Features

### Step 0: API gateway ✅ Done (2026-10-08, `3a24ea5`)
Bearer auth (fails closed), per-IP rate limit (100/min), auth-failure limiter, 100kb body cap, strict zod input,
helmet, `no-store`, metadata-only logging, localhost bind, socket timeouts.

### Step 8: OpenRouter fallback wrapper ✅ Done (2026-10-08, `3a24ea5`)
`callWithFallback`: ordered and de-duplicated fallback; 5s per attempt, 60s for R1; 70s request budget; logs carry the name/status only.

### Step 7: Model router ✅ Done (2026-10-08, `3a24ea5`)
`selectOptimalModel` per the EDD, with integer-point scoring. The model IDs haven't been checked against OpenRouter (Open question 2).

### Step 3: Intake ✅ Done (2026-10-08, `3a24ea5`); whole-token fix on branch `feat/1-discharge-grounding` (#1)
Evidence-linked extraction: verbatim quotes, values checked against their quotes as whole tokens,
assertion/experiencer cross-check, unit-bearing vitals, `possible_omissions`.

### Step 1: Triage ✅ Done (2026-10-08, `3a24ea5`); clinician sign-off pending
ESI suggestion with a deterministic red-flag screen and an urgency floor (ESI 1/2/3), pediatric vitals, vitals
parsed from the text, and a `degraded` block on failure. The keyword list, the ESI 1 criteria and the vital thresholds in
`services/redFlags.ts` **need clinician sign-off before any real use**. `guideline_grounding: "unavailable"` until Node 2 exists.

### Step 2: Discharge (Built, on branch `feat/1-discharge-grounding`, #1)
Restates only the medications and follow-up that are in the notes, and flags gaps with fixed wording. Waiting on the healthcare re-review and a PR into `main`.

### Steps 4–6: Caregiver, Chatbot, Voice (Not started)
The routes return 501. Mapping these to Steps 4–6 is an assumption (it follows the spec's module order).
Voice needs Gemini real-time audio and a consent disclosure.

### Hallucination mitigation layers (`docs/features/hallucination-mitigation.md`)
- **Layer 1, grounding (Built in part):** all three modules check that each quote exists. Intake and Discharge also check
  each value against its own quote as whole tokens (the Intake fix is on the #1 branch). Triage's
  rationale statements and differential condition names are free text from the model, checked only for diagnosis-confirming wording.
  **Blocked:** grounding against guidelines and ontologies needs retrieval (Node 2), which isn't designed yet.
- **Layer 2, confidence/uncertainty (Not started):** no logprob-based scoring.
- **Layer 3, clinical rule engine (Built in part):** red-flag and vital-sign rules, plausible ranges, and discharge action checks.
  Not built: the drug–allergy and drug–drug contraindication checks.
- **Layers 4–5 (Deferred to Phase 2).**

### Client app and key migration (Blocked)
There's no React client in this repo. Removing `VITE_GEMINI_API_KEY` is blocked on importing the legacy
prototype (TBD, ask owner: where is its source?). The UI work (CoT viewer, multi-audience output, degraded UI, feedback capture, accessibility pass) waits on it.

### Edge security, Cloudflare Worker (Not started)
`security/` is empty; `wrangler` isn't installed. The spec is in `docs/features/security-and-compliance.md`.

### Phase 2/3 (Deferred)
PHI persistence policy and BAAs; the Neo4j PCKG; TimescaleDB session logs; Layers 4–5; the CITI training and PhysioNet DUA for MIMIC-III; IRB review; fine-tuning loops.

## Pending backlog
| Priority | Item | Owner/repo | Status | Blocked on |
|---|---|---|---|---|
| P0 | Open a PR for #1 (branch `feat/1-discharge-grounding`: Discharge + grounding fixes) into `main` | Pranshu / Aegis2 | Committed, not pushed | Healthcare re-review |
| P1 | Caregiver module (Step 4) | Pranshu / Aegis2 | Not started | — |
| P1 | Chatbot module (Step 5) | Pranshu / Aegis2 | Not started | Grounding design (Node 2) for multi-turn |
| P1 | Voice module (Step 6) | Pranshu / Aegis2 | Not started | Audio consent disclosure; Gemini live model choice |
| P1 | Retrieval, Node 2 (guidelines and UMLS/SNOMED) for Layer 1 | Pranshu / Aegis2 | Not designed | Choosing a guideline source and licensing |
| P1 | Layer 3 drug–allergy/interaction checks | Pranshu / Aegis2 | Not started | Choosing a drug data source |
| P1 | Clinician sign-off on the `redFlags.ts` thresholds | TBD (ask owner) | Waiting | Finding a clinician reviewer |
| P2 | Layer 2 confidence scoring | Pranshu / Aegis2 | Not started | Whether OpenRouter returns logprobs for the chosen models |
| P2 | Import the React client and remove `VITE_GEMINI_API_KEY` | Pranshu / Aegis2 | Blocked | Where the legacy prototype source is |
| P2 | Cloudflare Worker edge audit | Pranshu / Aegis2 | Not started | — |
| P2 | Shared rate-limit store and `trust proxy` behind the Worker (`ponytail:` note in `app.ts`) | Pranshu / Aegis2 | Not started | The Worker |
| P3 | Staging deploy, Sentry, CI (tests, `tsc`, a changelog check) | Pranshu / Aegis2 | Not started | — |

## Acceptance criteria: Phase 1 (from `project-spec.md`)
- [ ] All six modules at feature parity, through the gateway (3 of 6 built).
- [ ] Hallucination Layers 1–3 in place (each is partial; see above).
- [ ] Edge security enforced (the Worker isn't built; gateway-level controls are).
- [x] No secrets in a client bundle: model keys are server-side only (there's no client yet to check).
- [ ] Average response under 3.0s (not measured; see Open question 3).
- [ ] Uptime over 99% (not deployed).
- [ ] Hallucination rate under 5% in Phase 1 (no evaluation harness yet; see Open question 7).
- [ ] 0 critical or high security issues (the gateway was reviewed; no formal scan yet).

## Open questions
1. Who gives the clinician sign-off on the red-flag keywords, the ESI 1 criteria and the vital thresholds? (TBD, ask owner)
2. Do the EDD model IDs exist on OpenRouter (`meta-llama/llama-3-70b-medical`, `qwen/qwen-2.5-medical-72b`, `google/gemini-3-flash`)? Not verified; none has been called live.
3. Latency: the NFR says under 3s on average, but Triage makes two model calls and R1 may take up to 60s per attempt. Is the target per module, and does it exclude R1?
4. The fixed disclaimer says AEGIS "does not diagnose, triage", yet the Triage module suggests an ESI level. Should the wording change, or is "suggestion for clinician review" enough?
5. Are Steps 4–6 = Caregiver, Chatbot, Voice? (assumed from the module order in the spec)
6. Should `age_years` be extracted from the text as well as supplied in the request? (today it comes only from the request)
7. How will the hallucination rate be measured? No eval set or harness exists.
8. All patient text is sent to OpenRouter and the model vendors with no BAA. The "no PHI persistence" rule doesn't cover sending PHI out. Is that acceptable for Phase 1 (synthetic data only?), or does it need a policy now? (owner)
9. Triage's "no treatment or dose recommendations" is enforced only by the prompt. The `OVERREACH` check catches diagnosis-confirming wording only. Should a server-side check be added?
10. The keyword red-flag screen is English-only. For non-English input, the floor relies on parsed vitals and the model's flags. Is that acceptable?
11. ~~Per-module model timeout (5s default vs. R1 latency)?~~ **Decided:** 5s for standard models, 60s for R1 (`services/openrouter.ts`; see `changelog.md`).

## Known bugs (found, not fixed)
None open.

**Fixed 2026-12-17 on branch `feat/1-discharge-grounding` (#1)** (`docs/decisions/fix-intake-discharge-grounding-decisions.md`):
1. ~~Intake value-in-quote used a substring match ("1 mg" inside "81 mg")~~ **Fixed:** shared whole-token `valueInQuote` in `services/textUtils.ts`.
2. ~~Discharge action check was sentence-level, so a drug to start could show as "stop"~~ **Fixed:** an action cue must be attached to its own drug; orphan stops and "d/c" are rejected; more stop forms are recognised.
3. ~~Discharge trusted the default `language: 'English'` for non-English notes~~ **Fixed:** the notes are checked for non-English markers (a heuristic with a known ceiling).

## Doc/code mismatches (reported, not settled)
- Commit `3a24ea5` went straight to `main` (the branch was renamed from `pranshu-gupta` to `main` on GitHub), but `AGENTS.md` says never to commit directly to `main`. Still open: should solo docs/infra work keep going to `main`, or through `feat/` branches and PRs?
- The previous status doc named the active branch `feat/0-gateway-scaffolding`. No such branch exists; the base branch is `main`.
- The previous `AGENTS.md` listed `npm run dev`, `npm run test:medical-reasoning` and a `wrangler deploy` that don't
  exist. `AGENTS.md` now lists only the real scripts and names the planned ones as not yet available.
- The `changelog.md` entry "Triage ESI 1 floor and age-aware vitals" describes `age_years` as optional (`age_years: null`).
  A later entry (#1) supersedes it: the field is now required.
- The previous status doc's Week 3 item "Build automated test suite for clinical modules" was unchecked, but 205 Vitest tests already exist.
