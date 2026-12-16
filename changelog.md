# Changelog

> **Frozen as of 2026-12-17.** New entries go in `.changelog/YYYY-MM-DD-<slug>.md`, one per PR (see `.changelog/template.md`). This file is history.

All notable changes to the AEGIS Medical AI system up to 2026-12-17 are documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).

## [Unreleased]
### Added
- Modular architecture blueprint decomposing legacy prototype into specialized modules.
- Model router specifications integrating DeepSeek-R1, Gemini 3 Flash, and Llama-3-70B-Medical.
- Multi-layer hallucination verification specification (Grounding, Confidence, Clinical Rules).
- Edge security specification via Cloudflare Workers.
- Step 0: Express API gateway (`src/server`) with Bearer auth (fail-closed), per-IP rate limiting (100/min), 100kb body cap, zod input validation, helmet headers, and metadata-only `[module, model, latency, status]` request logging. Module routes return 501 until module logic is wired to the wrapper.
- Step 8: `callWithFallback` OpenRouter wrapper (`services/openrouter.ts`): ordered, de-duplicated model fallback, 5s per-call timeout, `AllProvidersFailedError`, and failure logs that carry model/name/status only (never provider messages, which can echo PHI).
- Step 3: Intake module (`POST /api/v1/intake`): evidence-linked `IntakeRecord` (every item carries a verbatim `source_quote`), strict extraction-only system prompt with delimited input, gateway rejects (502) any model output that is invalid JSON, off-schema, or cites a quote not present in the input, and a fixed server-side non-diagnostic disclaimer on all module and error responses. Hardened after healthcare and security review: each extracted value must appear in its own quote (blocks "81 mg" becoming "810 mg"), quotes must be 3+ chars, all angle brackets in input are escaped (delimiter-breakout proof), model output is size-capped (`max_tokens`, 50k chars), SDK retries disabled, `language` is set by the server, and env validation rejects bad `SITE_URL` and treats empty keys as unset. Clinical-safety additions (approved after healthcare review): every symptom, medication, allergy, comorbidity, and red flag carries `assertion` (present/absent/uncertain) and `experiencer` (patient/other) labels that the server cross-checks against the source text (negation, family history); vitals are `{value, unit, source_quote}` with value-in-quote, unit, and plausible-range checks and no model unit conversion; `missing_information` is a fixed vocabulary; the response adds a server-computed `possible_omissions` warning.
- Step 1: Triage module (`POST /api/v1/triage`): runs Intake first, then suggests an ESI level with verbatim-quoted rationale and a differential for clinician review. A deterministic keyword + vital-sign red-flag screen runs before any model call and sets an urgency floor (critical flag: ESI 2 or more urgent, high: ESI 3) that the server enforces over the model; the screen is returned even when the AI path fails (`degraded` block on 502/503). Response states `guideline_grounding: "unavailable"` until retrieval (Node 2) exists.
- Triage hardening after healthcare and security review: the red-flag scan runs on the same Unicode-normalised text the model sees (lookalike, zero-width, and NBSP evasion closed), covers plurals/misspellings and more presentations (cardiac, stroke, sepsis, meningism, obstetric, pediatric, overdose, bleeding), adds ESI danger-zone vital bands (HR over 100, RR over 20, SBP of 180 or more: floor ESI 3), keeps vital-sign/model flags in 502 responses and on unexpected 500s, and rejects diagnosis-confirming wording in model output. Per-request budget (70s deadline, abort on client disconnect), in-flight cap (default 16, 503 `BUSY` with `Retry-After`), and a 90s idle-socket cap bound upstream spend.
- Triage ESI 1 floor and age-aware vitals: loss of consciousness/unresponsive, not breathing/cardiac arrest, and low SpO2 with decreased responsiveness (combined rule) now floor the level at ESI 1; transient syncope stays at ESI 2. New optional request field `age_years` selects pediatric heart-rate, respiratory-rate and blood-pressure ranges below age 12 and flags fever under 3 months; unknown age uses adult ranges and the response reports `age_years: null`. Vitals are also parsed directly from the text (BP, HR, RR, SpO2, temperature with unit), so the red-flag screen includes them when the AI is down or missed them.
- `age_years` is now a required field on every clinical module request (0 to 120, decimal years): 400 without it, and no model is called. Pediatric ranges depend on it, so there is no "unknown age" path any more.
- Step 2: Discharge module (`POST /api/v1/discharge`), strictly extractive: restates only the medications and follow-up written in the clinician's own notes and flags gaps. Every item needs a verbatim `source_quote` from the notes and every value (name, dose, frequency, route, duration, appointment with/when/reason) must appear inside its own quote, so nothing can be invented or filled in. A medication's `action` (start/continue/stop/change/unspecified) is checked against the surrounding clause, so a stop/hold/avoid instruction can never be restated as one to take. Gaps (missing dose or frequency, missing follow-up timeframe, no follow-up documented, possible missed medication or follow-up, undocumented allergy status) are computed by the server with fixed wording. Hardened after healthcare review: values must match as whole tokens inside their quote ("5 mg" cannot come from "0.5 mg", "25 mg" or "2.5-5 mg"; "daily" cannot come from "twice daily"); the action check reads the whole sentence (a trailing "discontinued" counts), searches both plain and escaped notes, and fails closed; "do not stop", conditional holds ("hold if SBP<100") and "avoid" are rejected for clinician review rather than forced to "stop"; a drug being replaced ("instead of", "switch from", "replace") must be "stop"; quotes must cover one item (one sentence, no unrelated doses); tapers, dose changes, PRN and maximum doses raise a `COMPLEX_SCHEDULE` gap; non-English notes show every action as "unspecified" and flag each medication; gap checks require a real quantity and frequency, flag any uncovered dose or follow-up cue, and need an explicit allergy statement.
- Per-model timeouts: 5s for standard models, 60s for the reasoning model (DeepSeek-R1). Shared text utilities extracted to `services/textUtils.ts`.
- Step 7: `selectOptimalModel` router (`services/modelRouter.ts`) per the EDD, with integer-point complexity scoring so the strict `> 0.7` threshold is exact.

### Changed
- Resequenced Phase 1 around Option A (Hosted models + RAG) rather than blocking on MIMIC-III data agreements.
- Replaced SHAP feature importance with native Chain-of-Thought reasoning traces and citation links.
- Deferred Neo4j Knowledge Graph persistence until formal HIPAA/PHI consent frameworks are established.

### Security
- Mandated relocation of all API keys from client frontend bundles to the server-side API Gateway.

---

## [2.1.0] - 2026-09-16
### Changed
- Comprehensive architecture review incorporating production clinical guardrails.
- Realignment of data ingestion strategies and phased roadmap definitions.

---

## [1.0.0] - 2025-01-15
### Added
- Initial Google AI Studio reference application supporting 6 clinical modules and real-time voice via Gemini Live API.
