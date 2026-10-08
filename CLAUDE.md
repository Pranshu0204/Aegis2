# AEGIS Project Memory & Operating Directives

## 1. Project Overview & Identity
- **Project Name:** AEGIS (Advanced Medical AI System with Explainable Decision-Making)
- **Classification:** Healthcare Clinical AI System — HIPAA Compliant Architecture
- **Core Mission:** Rebuild the client-side Google AI Studio prototype into a secure, production-grade clinical copilot with transparent chain-of-thought reasoning, multi-layer hallucination verification, and server-side secret isolation.
- **Active Phase:** Phase 1 (Foundation & Backend Ownership via Option A: Hosted Models + RAG)
- **Authoritative Docs:** Consult \`project-spec.md\` for functional requirements, \`architecture.md\` for node topology, and \`docs/features/\` for deep subsystem specifications.

## 2. Tech Stack & Dependencies
- **Frontend:** React, TypeScript, Tailwind CSS, shadcn/ui
- **Backend / API Gateway:** Node.js / Express (or Next.js App Router API handlers), TypeScript
- **Inference & Orchestration:** OpenRouter API (\`openrouter.ai/api/v1\`), DeepSeek-R1 (primary reasoning workhorse), Gemini 3 Flash / MedGemini-2.5 (multimodal & voice), Meta Llama-3-70B-Medical (cost-optimized fallback)
- **Edge Security & Routing:** Cloudflare Workers, KV Namespaces, Analytics Engine
- **Persistence & Auditing:** TimescaleDB / PostgreSQL (node-level session logs and audit trails), Neo4j (Patient-Centric Knowledge Graph — Phase 2+ deferred)
- **Agent Extensions:** \`skills.sh\` (\`vercel/medical-terminology\`, \`healthcare/hipaa-compliance\`, \`security/input-validation\`)

## 3. Strict Operating Rules & Guardrails
- **Zero Client-Side Secrets:** NEVER expose API keys in client-side bundles (remediates legacy \`VITE_GEMINI_API_KEY\`). All model requests must route through the server-side API Gateway.
- **Branch Protection:** NEVER commit directly to \`main\`. Create isolated branches following \`feat/<issue-id>-<name>\` or \`fix/<issue-id>-<name>\`.
- **Grounding Mandate:** All clinical claims produced by reasoning nodes must be grounded against retrieved medical guidelines or medical ontologies (UMLS/SNOMED).
- **No Hallucinated Feature Attribution:** Do NOT apply SHAP feature perturbation to free-text LLM reasoning; use native DeepSeek-R1/Gemini Chain-of-Thought (CoT) traces and explicit citation mapping.
- **PHI Persistence Restriction:** Do NOT write Patient Identifiable Information (PHI) to disk or database until explicit Business Associate Agreements (BAAs) and user consent workflows are deployed.
- **Accessibility Floor:** Clinical interfaces must feature full keyboard navigation, screen-reader labels, 44px minimum touch targets, and color-plus-icon severity indicators.

## 4. Key CLI Commands
- **Development Server:** \`npm run dev\`
- **Gateway Server:** \`npm run dev:server\`
- **Lint & Code Style:** \`npm run lint\`
- **Type Checking:** \`npx tsc --noEmit\`
- **Unit & Integration Tests:** \`npm run test\`
- **Medical Reasoning Tests:** \`npm run test:medical-reasoning\`
- **Cloudflare Worker Deploy:** \`npx wrangler deploy security/cloudflare_audit.ts\`

## 5. Documentation Maintenance Protocol
- Use \`#\` in Claude Code to immediately register recurring reasoning errors or policy updates into this file.
- After completing any feature or milestone:
  1. Add an entry to \`changelog.md\` under \`[Unreleased]\`.
  2. Update session state in \`project-status.md\` ("Where We Left Off").
  3. Keep \`architecture.md\` synchronized if service boundaries or schemas change.
