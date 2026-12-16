# AEGIS technical architecture and system design

## Implemented architecture

The current checkout is an Express text API: request → Bearer auth/rate and input controls → Intake or Triage → shared model router/fallback wrapper → OpenRouter. Triage also runs a deterministic red-flag screen and applies its urgency floor. Discharge, Caregiver, Chatbot and Voice remain `501` paths.

Model roles come from `src/server/config/models.ts` and four server-side `OPENROUTER_MODEL_*` overrides. The provisional reasoning default is `deepseek/deepseek-r1-0528`; fallback, multilingual and multimodal default to `google/gemini-3-flash-preview`. Public catalog verification is an operator command, not a startup/request dependency. It verifies text-client metadata, not account access, inference or clinical/media suitability.

There is no React client, retrieval node, six-node orchestrator, database, edge worker or feedback system in this checkout. Logs contain request metadata rather than the proposed raw clinical session records. Triage explicitly returns `guideline_grounding: "unavailable"`. See [the Phase 1 baseline](docs/phase-1-baseline.md) for acceptance gaps.

## 1. Target high-level architecture

The following diagram is a design proposal. Cloudflare edge protection, the six-node pipeline and database are not implemented. Any persistence of patient data requires a separate data-handling/consent decision; the database shown is not a Phase 1 prerequisite.

```
┌────────────────────────────────────────────────────────┐
│               Client Interface (React)                 │
└───────────────────────────┬────────────────────────────┘
                            │ HTTPS (Bearer Auth)
┌───────────────────────────▼────────────────────────────┐
│         Cloudflare Worker Edge Security                │
│    (Rate Limiting, WAF, Input Validation — planned)     │
└───────────────────────────┬────────────────────────────┘
                            │ Cleaned Request
┌───────────────────────────▼────────────────────────────┐
│                  AEGIS API Gateway                     │
│            (Auth, Router, Model Dispatch)              │
└───────────────────────────┬────────────────────────────┘
                            │
              ┌─────────────▼─────────────┐
              │    Node Pipeline Manager  │
              └─────────────┬─────────────┘
                            │
  ┌─────────────────────────┼─────────────────────────┐
  ▼                         ▼                         ▼
Node 1: Input Processing  Node 2: Retrieval         Node 3: Reasoning
(Normalization, Entities) (Guidelines, Ontology)    (DeepSeek-R1 CoT)
  │                         │                         │
  ▼                         ▼                         ▼
Node 4: Verification      Node 5: Explanation       Node 6: Feedback Loop
(Grounding, Rules, Conf)  (Multi-Audience, Trees)   (Clinician Captures)
  │                         │                         │
  └─────────────────────────┼─────────────────────────┘
                            ▼
              ┌───────────────────────────┐
              │ TimescaleDB / Postgres    │
              │ (Node Session Log Store)  │
              └───────────────────────────┘
```

## 2. Target directory structure

This taxonomy includes proposed files and directories, not a listing of the current checkout. In particular, `src/client`, `src/server/nodes` and `security/cloudflare_audit.ts` do not exist yet.
```
aegis/
├── CLAUDE.md
├── project-spec.md
├── architecture.md
├── project-status.md
├── changelog.md
├── docs/
│   └── features/
│       ├── hallucination-mitigation.md
│       ├── explainable-ai.md
│       └── security-and-compliance.md
├── security/
│   └── cloudflare_audit.ts         # Cloudflare Worker Edge filter
├── src/
│   ├── client/                     # React Frontend Application
│   │   ├── components/
│   │   │   ├── triage/             # Triage module components
│   │   │   ├── explanation/        # XAI viewer & decision graphs
│   │   │   └── ui/                 # Accessible UI components (44px touch targets)
│   │   └── services/               # API clients (NO SECRET KEYS)
│   └── server/                     # API Gateway & Backend Services
│       ├── config/                 # OpenRouter & provider configs
│       ├── controllers/            # Route handlers
│       ├── middleware/             # Rate limiters & token verifiers
│       ├── nodes/                  # Execution Node Pipeline
│       │   ├── InputNode.ts
│       │   ├── RetrievalNode.ts
│       │   ├── ReasoningNode.ts
│       │   ├── VerificationNode.ts
│       │   ├── ExplanationNode.ts
│       │   └── FeedbackNode.ts
│       ├── services/               # Clinical rule engine, RAG search
│       └── types/                  # Shared data schemas & session types
```

## 3. Proposed node-level session logging schema

This interface is a design sketch, not a persisted runtime record. Current logging is metadata-only. Do not introduce raw-input/output persistence from this sketch without an explicit approved data-handling scope:

```typescript
export interface NodeSessionLog {
  nodeId: string;
  nodeName: string;
  sessionId: string;
  timestamp: Date;
  input: {
    raw: unknown;
    processed: unknown;
  };
  processing: {
    steps: Array<{
      step_number: number;
      action: string;
      reasoning?: string;
      intermediate_result: unknown;
      confidence_delta?: number;
    }>;
    duration_ms: number;
  };
  output: {
    result: unknown;
    confidence: number;
    sources: Array<{ type: string; id: string; citation: string }>;
  };
  errors?: Error[];
  metadata: {
    model_used?: string;
    prompt_tokens?: number;
    completion_tokens?: number;
    cost_usd?: number;
  };
}
```

## 4. Implemented failure behavior and remaining UX

1. **Bounded fallback:** The application's wrapper tries the selected model followed by configured reasoning/fallback/multimodal roles, deduplicating IDs. The SDK has retries disabled. Attempts use 5 seconds for standard models and 60 seconds for the configured reasoning role, bounded by the shared 70-second request budget and client-disconnect signal.
2. **Structured failures:** Valid Intake/Triage requests without a configured provider return `503 PROVIDER_NOT_CONFIGURED`. Exhausted model attempts return `503 AI_UNAVAILABLE`; rejected output returns `502 OUTPUT_REJECTED`. The gateway includes a fixed non-diagnostic disclaimer. It does not return cached medical guidelines.
3. **Deterministic screen:** Triage includes its keyword/vital red-flag screen on AI failure and enforces its urgency floor on successful model output. Request-supplied `age_years` selects age-aware vital rules; text-parsed vitals can contribute before inference. These rules and parsing still require clinical review and further work; this foundation change does not validate them.
4. **Pending UI:** A client must display loading, offline, rejection and degraded states, including the deterministic screen. No high-visibility UI alert, session-database telemetry or transactional node pipeline exists yet.

`GET /health` only establishes process liveness. Public catalog checks, mocked tests and the prepared English-text live smoke have distinct scopes; see [README](README.md) and [recorded verification](project-status.md#verification).
