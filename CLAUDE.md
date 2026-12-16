# AEGIS project context and guardrails

## Current scope

AEGIS is a backend prototype for a clinician-supervised copilot, rebuilding a separate Google AI Studio reference app. Phase 1 uses hosted models plus planned retrieval. Intake and Triage are implemented API paths; Discharge, Caregiver, Chatbot and Voice return `501`. The reference frontend is not present. Clinical validation, HIPAA compliance and production readiness have not been established.

Read [README](README.md) for setup, [project-status.md](project-status.md) for recorded evidence and pending checks, and [docs/phase-1-baseline.md](docs/phase-1-baseline.md) for the provisional parity matrix and acceptance scope. [project-spec.md](project-spec.md), [architecture.md](architecture.md) and `docs/features/` distinguish intended systems from current behavior.

## Stack and model configuration

- Implemented runtime: Node.js/Express, TypeScript, OpenAI SDK against OpenRouter, Zod, Vitest/Supertest. `.nvmrc` selects Node.js 22.
- Frontend, Cloudflare edge infrastructure, retrieval and database systems are planned rather than installed capabilities.
- Model roles are loaded from `OPENROUTER_MODEL_REASONING`, `OPENROUTER_MODEL_FALLBACK`, `OPENROUTER_MODEL_MULTILINGUAL` and `OPENROUTER_MODEL_MULTIMODAL` in `src/server/config/models.ts`.
- Provisional defaults: `deepseek/deepseek-r1-0528` for reasoning; `google/gemini-3-flash-preview` for the other three roles. Blank overrides are invalid; omit a variable to use the default. Roles may share an ID.
- Public catalog checks verify text-client metadata only. The live smoke is English text only; neither establishes clinical or voice/multimodal suitability.

## Guardrails

- Keep provider keys and the gateway token server-side. Never commit `.env`, log secrets, or embed the shared server token/key in client bundles. The reference client must be reviewed when imported; no client-secret migration is claimed yet.
- Work on an isolated branch rather than committing directly to `main`. Current foundation branch: `feat/phase-1-foundation`.
- Do not describe input-quote evidence as guideline grounding. Triage reports `guideline_grounding: "unavailable"` until retrieval exists. Its deterministic red-flag criteria and thresholds need clinician review; clinical parsing limitations remain open.
- Describe source-linked rationales and measured behavior accurately. Do not present SHAP values or generated reasoning as proof of a model's causal decision process.
- Do not persist identifiable patient information in logs, databases, feedback stores or test fixtures without an explicit data-handling decision and the required consent/vendor arrangements. Feedback collection is not permission to fine-tune.
- Do not run paid inference without explicit authorization. `test:live` requires an opt-in flag, key and SDK-attempt limit; this is not a dollar cap. Do not put patient data in the fixed software smoke test.
- Keep future client accessibility requirements: keyboard navigation, screen-reader labels, color-plus-icon severity indicators and 44px touch targets.
- Keep MIMIC/IRB work, knowledge graphs, fine-tuning and verification layers 4–5 out of Phase 1 prerequisites. Resolve the audience-format conflict recorded in the baseline before implementing that contract.

## Available commands

| Command | Purpose |
| --- | --- |
| `npm ci` | Install locked dependencies |
| `npm run dev:server` | Gateway with watch mode |
| `npm run start:server` | Gateway without watch mode |
| `npm run lint` | Type-check via `tsc --noEmit`; not a style linter |
| `npm test` | Provider-mocked unit and API tests |
| `npm run check:models` | Public metadata GET; no inference/key needed |
| `npm run test:live` | Guarded, potentially paid inference smoke; currently pending authorization/key |

There is no frontend `npm run dev`, `test:medical-reasoning` script or deployable Cloudflare worker command yet. `GET /health` is liveness only.

## Documentation maintenance

After a change, update the Unreleased changelog, current status and any affected architecture/contracts. Record checks actually performed and distinguish local tests, public catalog checks, paid inference, hosted CI and clinical evaluation. Do not replace pending evidence with completion percentages or aspirational performance/compliance claims.
