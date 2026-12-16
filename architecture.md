# AEGIS: context and architecture

> Status as of 2026-12-17: Express API gateway with Intake, Triage and Discharge modules built (Discharge
> on branch `feat/1-discharge-grounding`, #1, not yet merged). Caregiver, Chatbot and Voice return 501. No client app, retrieval (Node 2),
> database or Cloudflare Worker yet. Status and priorities: `project-status.md`. Rules: `AGENTS.md`.

This doc holds orientation and structure, and changes rarely. §1–7 describe what is **built**. §8 is the **target design** from the spec, mostly unbuilt.

## 1. System boundary
- **We own:** the AEGIS API gateway (`src/server`): auth, rate limiting, input validation, model routing,
  calls to OpenRouter with fallback, output verification (grounding, schema and clinical checks), the
  deterministic red-flag screen, and the clinical module logic.
- **We don't own:** the LLMs and their hosting (OpenRouter and model vendors); the legacy Google AI Studio
  prototype (not in this repo; its React client is still to be imported); clinical guideline and ontology sources
  (UMLS/SNOMED, planned for Node 2).
- **How we reach the rest:** outbound HTTPS to `https://openrouter.ai/api/v1` through the `openai` SDK
  (`services/openrouter.ts`). Callers reach us over HTTP with a shared Bearer token. There's no inbound
  integration with any other system.

## 2. Main request flow (`POST /api/v1/:module`)
1. `src/server/index.ts` loads the env (`config/env.ts`), builds the OpenRouter client if
   `OPENROUTER_API_KEY` is set, and listens on `HOST:PORT` (default `127.0.0.1:8787`).
2. `app.ts` (global): `helmet` → `requestLogger` (metadata only) → per-IP rate limit (100/min, in memory).
3. `app.ts` (`/api`): `Cache-Control: no-store` → auth-failure limiter (10 failed attempts per 15 min) →
   `middleware/auth.ts` Bearer check (SHA-256 + `timingSafeEqual`, fails closed if the token is empty).
4. `knownModule` → 404 `UNKNOWN_MODULE`; `express.json` with a 100kb cap → 413 `PAYLOAD_TOO_LARGE`.
5. `controllers/moduleController.ts`: validates the body against `moduleRequestSchema` (`types/modules.ts`)
   → 400 `INVALID_REQUEST`. `caregiver`/`chatbot`/`voice` → 501 `NOT_IMPLEMENTED`. No client →
   503 `PROVIDER_NOT_CONFIGURED`. In-flight cap (16) reached → 503 `BUSY` + `Retry-After: 5`. Per-request budget: 70s, aborted if the client disconnects.
6. Module service:
   - **Intake** (`services/intake.ts`): `selectOptimalModel` → `callWithFallback` → `parseIntakeOutput`
     (JSON extraction, strict zod schema, quote grounding, value-in-quote, assertion/experiencer cross-check,
     vital checks in `services/clinicalChecks.ts`) → adds `possible_omissions`.
   - **Triage** (`services/triage.ts`): runs Intake → `collectRedFlags` (keywords + vitals from the text and
     from the AI + the model's mentions, `services/redFlags.ts`) → `esiFloor` → model call →
     `parseTriageOutput` (quotes, no diagnosis-confirming wording) → the server applies the ESI floor over the model's level.
   - **Discharge** (`services/discharge.ts`): model call → `parseDischargeOutput` (whole-token value-in-quote,
     the medication action must be the one cue attached to that drug, and a stop cue attached to no extracted drug
     rejects the sentence; only for English notes (declared language English and no non-English markers in the text), single-item quotes) → `detectGaps` (fixed wording, from `types/discharge.ts`).
7. Response: `{ ...result, model, disclaimer }`. The disclaimer is a fixed server string (`config/disclaimer.ts`).
   Failures: 502 `OUTPUT_REJECTED` (reason code logged, the output itself never returned or logged),
   503 `AI_UNAVAILABLE` (all models failed). Triage failures raised in the module handler (503/502/500) carry a
   `degraded` block with the deterministic red-flag screen and alert. Earlier rejections (400 invalid or missing
   `age_years`, 401, 404, 413, 429) carry no screen.

**Model routing** (`services/modelRouter.ts`): non-English → `qwen/qwen-2.5-medical-72b`; images →
`google/gemini-3-flash`; emergency or complexity above 0.7 → `deepseek/deepseek-r1`; otherwise
`meta-llama/llama-3-70b-medical`. Fallback order (`services/openrouter.ts`): the chosen model, then
R1 → Llama → Gemini, de-duplicated. Each attempt times out after 5s, or 60s for R1. SDK retries are off.
Model IDs come from the EDD and haven't been checked against OpenRouter's live catalogue (see Open questions in `project-status.md`).

## 3. Contract boundary
No shared or mirrored contracts. The governing docs are all in this repo: `project-spec.md` (PRD + EDD),
`docs/features/hallucination-mitigation.md`, `docs/features/explainable-ai.md` and
`docs/features/security-and-compliance.md`. The API request contract is `moduleRequestSchema` in
`types/modules.ts`. The output contracts are the zod schemas in `types/intake.ts`, `types/triage.ts` and `types/discharge.ts`.

## 4. Runtime and storage
- **Process:** one Node ≥20 process (`tsx`, ESM, no build step; `tsconfig` has `noEmit`). Timeouts: 10s for
  headers, 30s for the request body, 90s idle socket.
- **Env vars** (`.env.example`, validated in `config/env.ts`; an empty value counts as unset):
  `GATEWAY_AUTH_TOKEN` (required, 32+ chars), `OPENROUTER_API_KEY` (optional: without it the module routes
  return 503), `PORT` (8787), `HOST` (127.0.0.1), `SITE_URL` (optional http(s) URL, sent as `HTTP-Referer`).
- **Persisted:** nothing. No database, no files. In-memory only: rate-limit counters and the in-flight counter
  (per instance, lost on restart). Logs go to stdout as JSON metadata (`ts, module, model, latency_ms, status`)
  plus failure names/status. No request bodies or PHI.
- **Deploy:** none configured (no Dockerfile, CI, IaC or Worker).

## 5. Repository map
| Path | Purpose |
|---|---|
| `src/server/index.ts` | Process entry: env, client, listen, socket timeouts |
| `src/server/app.ts` | Express app: middleware chain, routes, error handler |
| `src/server/config/` | `env.ts` (zod env), `disclaimer.ts` (fixed disclaimer) |
| `src/server/middleware/` | `auth.ts` (Bearer), `requestLogger.ts` (metadata log) |
| `src/server/controllers/moduleController.ts` | Module dispatch, status codes, degraded handling, in-flight cap, budget |
| `src/server/services/` | `openrouter.ts` (client + fallback), `modelRouter.ts`, `intake.ts`, `triage.ts`, `discharge.ts`, `redFlags.ts`, `clinicalChecks.ts`, `textUtils.ts` |
| `src/server/types/` | zod schemas and types: `modules.ts`, `intake.ts`, `triage.ts`, `discharge.ts` |
| `tests/` | Vitest unit tests (`<service>.test.ts`) and route tests via supertest (`<module>Route.test.ts`, `gateway.test.ts`) |
| `docs/features/` | Subsystem target specs (hallucination mitigation, XAI, edge security) |
| `docs/decisions/` | Per-issue decision notes |
| `.changelog/` | One changelog entry per PR (`changelog.md` is the frozen history) |
| `security/` | Empty. The Cloudflare Worker (`cloudflare_audit.ts`) is planned here |

`src/client/` exists but is empty and untracked. There's no `src/server/nodes` yet. No migrations.

## 6. Exposed interfaces
| Route | Auth | Notes |
|---|---|---|
| `GET /health` | none | `{ status: "ok" }` |
| `POST /api/v1/intake` | Bearer | → `{ record, model, disclaimer }` |
| `POST /api/v1/triage` | Bearer | → ESI suggestion, floor, red flags, rationale, differential, `guideline_grounding: "unavailable"`; failures include `degraded` |
| `POST /api/v1/discharge` | Bearer | → `{ discharge (medications, follow_up, gaps, age_years), model, disclaimer }` |
| `POST /api/v1/{caregiver,chatbot,voice}` | Bearer | 501 `NOT_IMPLEMENTED` |

Request body (strict; unknown keys are rejected): `{ input: string (1–20000), language?: string (1–40), age_years: number (0–120) }`.
`age_years` is **required** on branch `feat/1-discharge-grounding` (#1). Until that merges, `main` still has it optional (adult ranges when it's missing). See `docs/decisions/step-2-discharge-decisions.md`. The Discharge route is also only on that branch. No CLI or events.

## 7. Development
`npm install`, then `cp .env.example .env` and set `GATEWAY_AUTH_TOKEN` (`openssl rand -hex 32`) and optionally
`OPENROUTER_API_KEY`. Run with `npm run dev:server`. Test with `npm run test`. Type-check with `npm run lint` (= `tsc --noEmit`).

---

## 8. Target design (from the spec, mostly not built)

### 8.1 Target topology
Client → Cloudflare Worker edge (rate limit, WAF, PHI pre-flight) → API gateway → node pipeline → session log store.
Today, Nodes 1, 3 and 4 exist in part inside the module services (input normalisation, reasoning call, verification).
None of the separate `nodes/` files below exist.

```
┌────────────────────────────────────────────────────────┐
│               Client Interface (React)                 │  not built
└───────────────────────────┬────────────────────────────┘
                            │ HTTPS (Bearer Auth)
┌───────────────────────────▼────────────────────────────┐
│         Cloudflare Worker Edge Security                │  not built
└───────────────────────────┬────────────────────────────┘
┌───────────────────────────▼────────────────────────────┐
│                  AEGIS API Gateway                     │  built (src/server)
└───────────────────────────┬────────────────────────────┘
  Node 1: Input Processing   Node 2: Retrieval        Node 3: Reasoning
  Node 4: Verification       Node 5: Explanation      Node 6: Feedback Loop
                            ▼
              TimescaleDB / Postgres (session logs)      not built; blocked on the PHI policy
```

Planned folders: `src/client/{components/{triage,explanation,ui},services}`, `src/server/nodes/{Input,Retrieval,Reasoning,Verification,Explanation,Feedback}Node.ts`, `security/cloudflare_audit.ts`.

### 8.2 Node-level session log schema (planned; storing it waits on the PHI/BAA decision)
```typescript
export interface NodeSessionLog {
  nodeId: string;
  nodeName: string;
  sessionId: string;
  timestamp: Date;
  input: { raw: unknown; processed: unknown };
  processing: {
    steps: Array<{ step_number: number; action: string; reasoning?: string; intermediate_result: unknown; confidence_delta?: number }>;
    duration_ms: number;
  };
  output: { result: unknown; confidence: number; sources: Array<{ type: string; id: string; citation: string }> };
  errors?: Error[];
  metadata: { model_used?: string; prompt_tokens?: number; completion_tokens?: number; cost_usd?: number };
}
```
Note: `input.raw` would be PHI. See the PHI rule in `AGENTS.md`.

### 8.3 Degraded-mode protocols
1. **Model fallback (built):** the chosen model, then the fallback chain. 5s per standard model, 60s for R1, 70s overall budget.
2. **Deterministic fallback (partly built):** Triage returns the red-flag screen plus the alert *"AI unavailable.
   Automated red-flag screening only; assess the patient directly."* The spec also calls for cached emergency
   guidelines (*"AI Copilot offline. Displaying local clinical protocols."*): **not built**.
3. **Deterministic red-flag screen (built):** the keyword and text-vitals screen runs before any model call. The
   final floor also uses the vitals Intake extracted and the model's flag mentions. The model can't override the floor.
   Immediate → ESI 1 (loss of consciousness/unresponsive, not breathing/cardiac arrest, low SpO2 with
   decreased responsiveness). Critical → ESI 2 or more urgent. High (including the adult vital bands HR over 100,
   RR over 20, SBP of 180 or more) → ESI 3 or more urgent. These bands aren't the ESI handbook's "danger-zone vitals"
   (which suggest considering ESI 2). The clinician sign-off must confirm this mapping. The keyword screen is English-only. Under age 12, age-adjusted vital ranges come from the required `age_years`. Vitals are also parsed from the text.
4. **No partial state (partly):** nothing is persisted yet, so there's nothing to corrupt. Error telemetry to a session DB is planned.
