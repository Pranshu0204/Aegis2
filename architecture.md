# AEGIS Technical Architecture & System Design

## 1. High-Level System Architecture
The application runs as a secure client-server platform. Client browsers communicate with an API Gateway protected by Cloudflare Workers edge security. The Gateway orchestrates execution across a 6-node clinical pipeline.

\`\`\`
┌────────────────────────────────────────────────────────┐
│               Client Interface (React)                 │
└───────────────────────────┬────────────────────────────┘
                            │ HTTPS (Bearer Auth)
┌───────────────────────────▼────────────────────────────┐
│         Cloudflare Worker Edge Security                │
│    (Rate Limiting, WAF, Input Sanitization, HIPAA)     │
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
\`\`\`

## 2. Directory Structure Taxonomy
\`\`\`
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
\`\`\`

## 3. Node-Level Session Logging Schema
Granular debugging logs every step of inference to TimescaleDB/PostgreSQL:

\`\`\`typescript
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
\`\`\`

## 4. Degraded-Mode UX Protocols
When external LLM providers fail or time out (> 5000ms), the system falls back gracefully:
1. **Fallback Model Trigger:** OpenRouter automatically attempts secondary and tertiary model tiers. A model attempt is abandoned after 5000ms for standard models and 60000ms for the reasoning model (DeepSeek-R1), which needs time to think before answering.
2. **Deterministic Fallback:** If all external providers fail, the gateway responds with cached emergency guidelines and a high-visibility alert: *"AI Copilot offline. Displaying local clinical protocols."*
3. **Deterministic Red-Flag Screen:** Triage runs a keyword and vital-sign red-flag screen before any model call. Its findings set a minimum urgency that the model cannot override (immediate flag: ESI 1, for loss of consciousness or unresponsiveness, not breathing or cardiac arrest, or low SpO2 with decreased responsiveness; critical flag: ESI 2 or more urgent; high flag: ESI 3 or more urgent). Vital-sign ranges are age-adjusted below age 12 using the request's `age_years`, and vitals are also parsed straight from the text, so the screen and its floor are returned even when the AI path fails.
4. **No Partial State Corruptions:** Failed node executions abort pipeline transactions and append error telemetry to the session database.
