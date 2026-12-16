# Phase 1 baseline

Updated 2026-12-16. Baseline commit: `79351e7dcfaa2a8108a9107bcad95afcfdd0adec`. Foundation work is on `feat/phase-1-foundation`.

## Planning scope

Use the reviewed project brief's revised Option A roadmap: hosted models plus retrieval and prompting, with backend ownership first. The brief describes a separate Aegis reference app; that source, its prompts and schemas are not present here. Its reported six-module functionality is a target for parity, not a capability established by this repository.

Phase 1 requires six modules through the gateway, source grounding, confidence behavior, clinical rules, a usable client with degraded-mode UX, source/rationale displays, audience formats, consent disclosures, structured feedback, automated checks, edge controls, monitoring, accessibility and staging. Priority 1 establishes the development and model-configuration foundation; it does not complete Phase 1.

The original four-week plan is a scheduling assumption. Reference-app access, staffing, provider access, voice integration and clinician review must be established before treating it as a delivery commitment. No overall completion percentage is assigned without an agreed and measured acceptance checklist.

## Provisional reference-app parity matrix

Every row needs reference source and review before parity can be accepted. API contracts below describe this checkout only.

| Module | Current API | Reference evidence still needed | Remaining parity work |
| --- | --- | --- | --- |
| Intake | Structured text extraction with quoted evidence and server-side validation | Original prompt, schema, field expectations and accepted examples | Frontend, input/upload behavior, source display, omissions/error UX and language evaluation |
| Triage | Intake plus model suggestions, quoted rationale/differential and deterministic red-flag floor | Original prompt/schema, urgency display, clinical acceptance cases | Guideline retrieval, confidence behavior, clinician rule review, frontend and degraded-mode UX |
| Discharge | `501 NOT_IMPLEMENTED` | Prompt/schema, medication/instruction formats and follow-up behavior | Implementation, source/rule checks, frontend and error UX |
| Caregiver | `501 NOT_IMPLEMENTED` | Prompt/schema, plain-language guidance and audience expectations | Implementation, source/rule checks, frontend and error UX |
| Chatbot | `501 NOT_IMPLEMENTED` | Prompt/schema, turn history, reset/context behavior | Conversation contract, grounded responses, frontend and error UX |
| Live Voice | `501 NOT_IMPLEMENTED` | Audio transport, interruption behavior, language support, prompt/schema | Provider/transport decision, consent, voice implementation, frontend and failure UX |

Cross-module reference evidence must cover the frontend, prompt/schema versions, empty/loading/rejected/offline states, supported languages, file/image handling and live-audio behavior. The current API accepts text, optional `language` and optional request-supplied `age_years`; role names in the model router do not implement image upload or voice. Neither nine-language parity nor multimodal parity has been validated.

The reviewed brief requests clinician/patient/caregiver output formats; the repository's earlier PRD requests clinician/patient/technical. Resolve the audience set before defining its acceptance tests. No audience formatter currently exists.

## Priority 1 foundation

| Deliverable | Implementation/evidence | Limit |
| --- | --- | --- |
| Reproducible local checks | `.nvmrc` selects Node.js 22; `npm ci`, `npm run lint` and `npm test` are the baseline commands | Dependency installation may need registry access; mocked tests do not establish model behavior |
| CI definition | GitHub Actions runs install, type-check and tests with `contents: read` and no paid inference | [Hosted results are recorded per commit](https://github.com/Pranshu0204/Aegis2/actions) |
| Model role configuration | Four `OPENROUTER_MODEL_*` overrides feed routing, fallback and role-dependent timeouts | IDs are provisional choices, not clinical endorsements |
| Catalog verification | `npm run check:models` passed on 2026-12-16 using public OpenRouter metadata | No authenticated inference or account entitlement was checked |
| Live smoke preparation | `npm run test:live` has explicit opt-in, key and 1–12 SDK-attempt guards | Not executed; provider key and authorization for paid requests are pending |
| Reference parity baseline | Matrix above records current behavior and missing evidence | Exact parity is blocked on reference-app source |

The provisional defaults are `deepseek/deepseek-r1-0528` for reasoning and `google/gemini-3-flash-preview` for fallback, multilingual and multimodal roles. Catalog checks cover text-client metadata, not image/audio or language quality. See [README setup and commands](../README.md) for overrides and live-smoke prerequisites.

The live smoke uses fixed software fixtures. With defaults and no failed attempt it needs five SDK chat-completion attempts: two distinct model probes, one Intake call and two calls for Triage. An eight-attempt allowance leaves some fallback room. This allowance limits SDK attempts, not spend in dollars. Passing the smoke would establish basic software contracts for English text only.

## Verification record

- Original baseline: 159 tests, as recorded by the baseline commit and project notes.
- Current local foundation checks: `npm run lint` passed; `npm test` passed with 247 tests across 13 files on 2026-12-16. The smoke flow was exercised with a fake provider in unit tests, not authenticated external inference.
- Public catalog check: passed on 2026-12-16; no API key or inference request used.
- Paid live smoke: pending credentials and explicit authorization; no live result claimed.
- Hosted CI: [per-commit workflow results](https://github.com/Pranshu0204/Aegis2/actions). Deployed staging, clinical evaluation and operational performance remain pending.

## Next dependency order

1. Obtain the reference source/prompts/schemas, settle the audience contract and complete the separately authorized live provider smoke. Keep missing evidence visible.
2. Address the clinical parsing/rule limitations and implement guideline retrieval, grounded claims and confidence evaluation. Define clinician-reviewed cases and measurement methods before accepting clinical targets.
3. Build the client for Intake/Triage, including gateway authentication and failure/degraded states. Implement the remaining four modules against reviewed contracts; investigate voice transport early.
4. Complete source/rationale display, audience formats, consent disclosures and structured feedback. Maintain the current no-persistence scope until a separate data-handling decision authorizes otherwise.
5. Validate end to end, then complete edge configuration, monitoring, accessibility and staging. Repeat relevant checks for each feature rather than postponing testing until deployment.

Existing clinical parsing and deterministic rule limitations remain Priority 2 work. Model configuration and additional software tests do not resolve them. Triage still reports `guideline_grounding: "unavailable"`; its keyword/vital rules need clinician review. Evidence quotes link to input text, not to retrieved medical guidelines.

## Phase 1 acceptance targets

| Target from the revised brief | Evidence required before claiming completion |
| --- | --- |
| Six-module parity on infrastructure the team controls | Reviewed reference contracts and passing end-to-end acceptance cases |
| Zero secrets in client-shipped bundles | Frontend build inspection plus server-side credential handling |
| Hallucination rate below 5% | Defined error taxonomy, clinician-reviewed evaluation set and measured results |
| Average response below 3 seconds | Defined workload, measurement boundaries and measured timings |
| Uptime above 99% | Defined observation window and operational monitoring |
| No high/critical security findings | Scoped review and remediation evidence |

None of these clinical or operational targets is established by passing unit tests or a catalog lookup. The existing 5-second standard, 60-second reasoning and 70-second request budgets are failure bounds, not evidence of a 3-second response average. No HIPAA-compliance or clinical-readiness claim follows from this baseline.

## Deferred scope

MIMIC acquisition/CITI/DUA, hospital IRB partnerships, patient knowledge graphs and persistent patient histories are separate later tracks. Knowledge graphs require an explicit persistence/consent decision. Fine-tuning and continuous learning require a feedback program and held-out evaluation; they are not Phase 1 dependencies. Verification layers 4–5 (self-critique and a formal human review queue) are also deferred. Phase 1 collects structured feedback but does not train a model automatically.

The original MIMIC diagnostic-accuracy gate and early PostgreSQL/Neo4j/fine-tuning tasks do not apply to the revised Phase 1 roadmap. The under-2% hallucination figure is a later aspiration, not the Phase 1 acceptance target or a measured result.
