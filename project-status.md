# AEGIS project status

Updated 2026-12-16. This describes implemented behavior and recorded checks; [the Phase 1 baseline](docs/phase-1-baseline.md) defines outstanding acceptance work.

## Current milestone

- Phase 1, Priority 1: development baseline and model configuration.
- Baseline commit: `79351e7dcfaa2a8108a9107bcad95afcfdd0adec`.
- Working branch: `feat/phase-1-foundation`.
- No measured overall completion percentage is available. The earlier four-week roadmap is a planning assumption, not a validated delivery estimate.

## Implemented

- Express gateway with server-side provider key handling, Bearer auth, rate/body limits, strict request validation, metadata request logging and concurrency/deadline controls.
- Intake: evidence-linked text extraction, schema/value/quote checks, assertion/experiencer labels, unit-bearing vitals and possible-omission warnings.
- Triage: Intake plus model suggestions and a deterministic keyword/vital red-flag screen with a server-enforced urgency floor; degraded responses retain the screen.
- Shared configurable model roles and fallback wrapper. The four server-side overrides are `OPENROUTER_MODEL_REASONING`, `OPENROUTER_MODEL_FALLBACK`, `OPENROUTER_MODEL_MULTILINGUAL` and `OPENROUTER_MODEL_MULTIMODAL`.
- Node.js 22 baseline, offline provider-mocked tests, GitHub Actions definition, public catalog checker and guarded live-smoke command.

Discharge, Caregiver, Chatbot and Voice return `501 NOT_IMPLEMENTED`. There is no frontend, guideline retrieval, calibrated confidence layer, feedback UI, persistent database, Cloudflare worker or staging deployment in this checkout. The current client uses text chat completions; image/audio and voice behavior are not implemented by assigning a model role.

## Verification

| Check | Recorded result on 2026-12-16 | Meaning |
| --- | --- | --- |
| `npm run lint` | Passed | TypeScript check (`tsc --noEmit`) |
| `npm test` | 247 passed across 13 files | Unit/API checks with mocked providers; baseline was 159 |
| `npm run check:models` | Passed | Public catalog metadata only; no key or inference |
| `npm run test:live` | Not executed | Provider key and explicit permission for paid requests pending |
| GitHub Actions | [Per-commit workflow results](https://github.com/Pranshu0204/Aegis2/actions) | Hosted execution is recorded for each pushed commit |
| Clinical evaluation, latency/uptime and staging | Pending | No accuracy, hallucination, compliance or readiness claim |

The smoke flow was exercised with a fake provider in unit tests; this is separate from authenticated external inference.

Provisional model defaults: reasoning `deepseek/deepseek-r1-0528`; fallback, multilingual and multimodal `google/gemini-3-flash-preview`. Catalog listing does not validate account access, successful inference, clinical suitability or multilingual/media quality.

The live smoke requires `AEGIS_RUN_LIVE_TESTS=1`, `OPENROUTER_API_KEY` and an `AEGIS_LIVE_MAX_REQUESTS` value from 1 to 12. An allowance of 8 covers the five-attempt default path if none fails, plus some fallbacks. It caps SDK attempts, not dollars, and uses English software-test text only. See [README](README.md) before running it.

## Pending Phase 1 work

- Obtain the separate reference-app source, prompts and schemas; confirm the provisional [six-module parity matrix](docs/phase-1-baseline.md#provisional-reference-app-parity-matrix). Resolve clinician/patient/caregiver versus clinician/patient/technical output expectations.
- Complete separately authorized provider inference smoke checks. Do not infer paid authorization from a catalog check.
- Address clinical parsing/rule limitations, obtain clinician review of red-flag criteria and vital thresholds, and add guideline retrieval plus evaluated confidence behavior. Current Triage declares `guideline_grounding: "unavailable"`; age is request-supplied rather than extracted.
- Build the frontend, four remaining modules, source/rationale displays, consent and feedback flows, and degraded-mode UX.
- Complete relevant clinical/end-to-end evaluation, accessibility, edge controls, monitoring and staging acceptance.

The existing keyword screen is implemented; it is not a future missing feature. Clinical limitations remain open Priority 2 work and have not been fixed by the foundation changes.

## Deferred tracks

MIMIC data access/CITI/DUA, hospital IRB partnerships, patient knowledge graphs/persistence, fine-tuning/continuous learning and verification layers 4–5 are outside the revised Phase 1 delivery dependency chain. Persisting patient data requires a separate explicit data-handling decision. Phase 1 feedback collection does not imply permission to train on it.

## Local operation

Follow [README setup](README.md#local-setup): copy `.env.example` to ignored `.env`, set a local `GATEWAY_AUTH_TOKEN` of at least 32 characters, and retain valid model IDs or omit overrides for defaults. A blank provider key is permitted for failure-path checks. Start with `npm run dev:server`.

`GET /health` reports process liveness only. Without a provider key, valid Intake/Triage requests return `503 PROVIDER_NOT_CONFIGURED`; Triage retains its deterministic screen. This is not a working-inference or clinical-readiness check.
