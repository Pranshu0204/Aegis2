# AEGIS Project Specification Document (PRD & EDD)

## Part 1: Product Requirements Document (PRD)

### 1. Executive Summary & Problem Statement
AEGIS aims to rebuild a separate clinical-copilot reference app with backend ownership, source-linked explanations and evaluated verification layers. This document states product requirements and planned systems, not achieved clinical performance. Current implementation and evidence are recorded in [project status](project-status.md) and [the Phase 1 baseline](docs/phase-1-baseline.md).

### 2. User Personas
- **Emergency Clinician:** Requires rapid triage priority categorization (ESI 1–5), red-flag alerts, and verifiable differential diagnoses with reasoning traces.
- **Attending Physician:** Needs comprehensive intake synthesis, discharge plan generation, contraindication detection, and full evidence attribution.
- **Patient & Caregiver:** Requires simplified, non-jargonized explanations, transparent care plans, and emergency instructions.

### 3. Functional Scope & Feature Modules

#### Target modules (parity pending reference-app source)

The separate reference app, original prompts and schemas have not been supplied. The following scope is provisional until compared with that source. Only Intake and Triage have implementations here; four other module routes return `501`.

1. **Triage Module:** Computes triage priority, urgency scoring, differential diagnosis, and red flags.
2. **Discharge Module:** Generates patient discharge instructions, follow-up schedules, and medication regimens.
3. **Intake Module:** Structured EHR extraction, chief complaint parsing, and clinical history synthesis.
4. **Caregiver Module:** Patient-facing guidance, plain-language summaries, and home monitoring instructions.
5. **Clinical Chatbot:** Multi-turn conversational consultation grounded in clinical guidelines.
6. **Live Voice Assistant:** Low-latency conversational audio streaming for hands-free clinical use.

#### Multi-Audience Output Delivery
The earlier PRD proposes the following formats. The reviewed project brief instead names clinician/patient/caregiver. Resolve that audience conflict before implementing a formatter; none exists yet:

- `clinician`: Full differential, reasoning steps, confidence intervals, and ontology references.
- `patient`: Plain-language summaries, action items, and next steps.
- `technical`: Execution metadata and source-linked explanations, if this audience is retained.

### 4. Implementation Phasing
- **Phase 1 (MVP — Option A):** Backend ownership, six-module/client parity, verification Layers 1–3, degraded UX, source/rationale displays, audience formatting, consent, structured feedback, automated checks, edge security, monitoring, accessibility and staging. The foundation does not complete these requirements.
- **Later trust/persistence track:** Verification Layers 4–5 and a patient knowledge graph, gated on an explicit persistence/consent decision. These are outside Phase 1 prerequisites.
- **Later training track (Option B):** MIMIC/CITI/DUA and hospital IRB work as applicable, plus evaluated fine-tuning/continuous learning. Phase 1 feedback collection is a prerequisite for later learning, not permission to train on feedback.

---

## Part 2: Engineering Design Document (EDD)

### 1. Current model configuration

The shared role map in `src/server/config/models.ts` replaces the earlier illustrative model IDs and price claims:

| Role | Environment variable | Provisional default |
| --- | --- | --- |
| Reasoning | `OPENROUTER_MODEL_REASONING` | `deepseek/deepseek-r1-0528` |
| Fallback | `OPENROUTER_MODEL_FALLBACK` | `google/gemini-3-flash-preview` |
| Multilingual | `OPENROUTER_MODEL_MULTILINGUAL` | `google/gemini-3-flash-preview` |
| Multimodal | `OPENROUTER_MODEL_MULTIMODAL` | `google/gemini-3-flash-preview` |

Roles may share an ID. Omit an override to use its default; explicitly blank IDs fail configuration validation. All router and fallback paths use this map. Model choice remains provisional pending account/inference checks and task-specific evaluation. A model role does not implement image/audio input or real-time voice.

### 2. Implemented routing and resilience

`services/modelRouter.ts` selects the multilingual role for a non-English/non-`en` task, the multimodal role for an image-marked task, and the reasoning role for emergency/high-complexity tasks; otherwise it selects fallback. Complexity uses integer points for the strict greater-than-0.7 boundary. Current HTTP module inputs are text; wider modalities need separate contracts.

`services/openrouter.ts` uses the OpenAI SDK with retries disabled, a deduplicated fallback sequence and role-dependent deadlines. Its 5-second standard and 60-second reasoning attempt limits share a 70-second API-request budget. The operator-only `check:models` command makes an unauthenticated public metadata GET; it does not gate startup or requests. The opt-in `test:live` script requires a key, explicit paid-request authorization and a 1–12 SDK-attempt limit. See [README](README.md) for setup and limitations. Paid inference has not been run.

### 3. Phase 1 acceptance targets

These are unverified targets from the revised brief, not results of software tests or a catalog lookup. Define evaluation sets, denominators and observation windows before claiming them:

- Six-module parity on infrastructure the team controls, reviewed against the missing reference source.
- Zero secrets in client-shipped bundles, checked after a frontend exists.
- Average response time below 3.0 seconds under a defined workload.
- Uptime above 99.0% over a defined observation window.
- Hallucination rate below 5% on a clinician-reviewed evaluation set.
- No critical or high security findings after scoped review.

The under-2% hallucination aspiration belongs to later verification work. MIMIC diagnostic accuracy is not a revised Phase 1 gate. Current input-quote checks are not guideline retrieval, red-flag rules need clinician review, and no clinical accuracy or HIPAA-compliance claim is made.
