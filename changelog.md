# Changelog

All notable changes to the AEGIS Medical AI system will be documented in this file.
The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.0.0/).

## [Unreleased]
### Phase 1 foundation — 2026-12-16
- Added Node.js 22 selection (`.nvmrc`) and a GitHub Actions workflow running locked dependency installation, type-checking and provider-mocked tests with read-only repository permissions. Hosted results are recorded per commit in GitHub Actions.
- Added shared, validated model-role configuration through `OPENROUTER_MODEL_REASONING`, `OPENROUTER_MODEL_FALLBACK`, `OPENROUTER_MODEL_MULTILINGUAL` and `OPENROUTER_MODEL_MULTIMODAL`; routing, fallback and reasoning timeouts use the same role map. Provisional defaults are `deepseek/deepseek-r1-0528` and `google/gemini-3-flash-preview`, replacing the earlier illustrative IDs.
- Added `npm run check:models`, an operator-only public catalog check for listed IDs and current text-client metadata. It passed on 2026-12-16 without credentials or inference; account access and clinical/media suitability remain unverified.
- Prepared `npm run test:live` with an explicit opt-in, provider-key requirement, 1–12 SDK-attempt cap, fixed software fixtures and metadata-only summaries. Unit tests exercise the flow with a fake provider; authenticated paid inference remains pending credentials and authorization. The attempt cap is not a dollar cap.
- Recorded local verification: `npm run lint` passed and `npm test` passed with 247 tests across 13 files, compared with the 159-test baseline.
- Added README setup instructions and the provisional Phase 1 reference-parity matrix. Replaced stale completion percentages and session state with implemented behavior and pending evidence. The reference frontend/prompts/schemas, audience contract, four missing modules, retrieval and deployment remain open.
- Clarified that model configuration and software checks do not resolve the existing clinical parsing/rule limitations or establish HIPAA compliance, clinical accuracy or production readiness.

The earlier entries below record design and implementation history. References to reviews are engineering history, not evidence of clinical validation; architecture/feature specifications remain targets unless current status identifies their implementation.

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
