# AEGIS Project Specification Document (PRD & EDD)

## Part 1: Product Requirements Document (PRD)

### 1. Executive Summary & Problem Statement
Current medical AI tools operate largely as black-box systems with high hallucination rates (10–30%) and static knowledge bases. AEGIS delivers an explainable, auditable clinical copilot targeting a hallucination rate under 2% through multi-layer verification, chain-of-thought transparency, and clinical rule checks.

### 2. User Personas
- **Emergency Clinician:** Requires rapid triage priority categorization (ESI 1–5), red-flag alerts, and verifiable differential diagnoses with reasoning traces.
- **Attending Physician:** Needs comprehensive intake synthesis, discharge plan generation, contraindication detection, and full evidence attribution.
- **Patient & Caregiver:** Requires simplified, non-jargonized explanations, transparent care plans, and emergency instructions.

### 3. Functional Scope & Feature Modules

#### Baseline Modules (Feature Parity with Legacy Prototype)
1. **Triage Module:** Computes triage priority, urgency scoring, differential diagnosis, and red flags.
2. **Discharge Module:** Generates patient discharge instructions, follow-up schedules, and medication regimens.
3. **Intake Module:** Structured EHR extraction, chief complaint parsing, and clinical history synthesis.
4. **Caregiver Module:** Patient-facing guidance, plain-language summaries, and home monitoring instructions.
5. **Clinical Chatbot:** Multi-turn conversational consultation grounded in clinical guidelines.
6. **Live Voice Assistant:** Low-latency conversational audio streaming for hands-free clinical use.

#### Multi-Audience Output Delivery
Every explanation must be adaptable into three formats:
- \`clinician\`: Full differential, reasoning steps, confidence intervals, and ontology references.
- \`patient\`: Plain-language summaries, action items, and next steps.
- \`technical\`: Full CoT trace, decision graphs, and execution metadata.

### 4. Implementation Phasing
- **Phase 1 (MVP — Option A):** Build backend API Gateway, route models via OpenRouter, maintain feature parity across all 6 modules, implement Hallucination Mitigation Layers 1–3, and enforce edge security.
- **Phase 2 (Trust & Persistence):** Formulate PHI persistence policies, stand up Neo4j Patient-Centric Knowledge Graph (PCKG), and integrate Layers 4–5 (Self-Critique & HITL review queue).
- **Phase 3 (Continuous Learning — Option B Track):** PhysioNet DUA / MIMIC-III database acquisition, structured clinician feedback aggregation, and auto-regressive fine-tuning loops.

---

## Part 2: Engineering Design Document (EDD)

### 1. Model Strategy & Selection
- **Primary Reasoning Model:** \`deepseek/deepseek-r1\` via OpenRouter (\$0.14/1M tokens, 671B MoE with 37B active parameters, native clinical chain-of-thought).
- **Multimodal & Voice Model:** \`google/gemini-3-flash\` or \`medgemini-2.5\` for imaging, real-time audio in/out, and low-latency interaction.
- **Cost-Optimized Fallback:** \`meta-llama/llama-3-70b-medical\` (\$0.30/1M tokens) for non-critical tasks.
- **Multilingual Model:** \`qwen/qwen-2.5-medical-72b\` for non-English clinical QA (9 supported languages).

### 2. Model Router Architecture
\`\`\`typescript
interface MedicalTask {
  symptoms: string[];
  hasImages: boolean;
  hasLabResults: boolean;
  urgencyLevel: 'routine' | 'urgent' | 'emergency';
  comorbidities: string[];
  hasRedFlags: boolean;
  language: string;
}

function selectOptimalModel(task: MedicalTask): string {
  if (task.language !== 'English') return 'qwen/qwen-2.5-medical-72b';
  if (task.hasImages) return 'google/gemini-3-flash';
  
  const complexityScore = 
    Math.min(task.symptoms.length * 0.1, 0.3) +
    (task.hasLabResults ? 0.2 : 0) +
    (task.comorbidities.length > 2 ? 0.2 : 0) +
    (task.hasRedFlags ? 0.3 : 0);

  const isCritical = task.urgencyLevel === 'emergency' || complexityScore > 0.7;
  return isCritical ? 'deepseek/deepseek-r1' : 'meta-llama/llama-3-70b-medical';
}
\`\`\`

### 3. OpenRouter Resilience Wrapper
\`\`\`typescript
import OpenAI from 'openai';

const openrouter = new OpenAI({
  baseURL: "https://openrouter.ai/api/v1",
  apiKey: process.env.OPENROUTER_API_KEY,
  defaultHeaders: {
    "HTTP-Referer": process.env.SITE_URL,
    "X-Title": "AEGIS Medical AI",
  }
});

export async function callWithFallback(prompt: string, primaryModel: string, options: any) {
  const models = [primaryModel, 'deepseek/deepseek-r1', 'meta-llama/llama-3-70b-medical', 'google/gemini-3-flash'];
  for (const model of models) {
    try {
      return await openrouter.chat.completions.create({
        model,
        messages: [{ role: 'user', content: prompt }],
        ...options
      });
    } catch (err) {
      console.warn(\`Model \${model} failed, engaging fallback...\`);
    }
  }
  throw new Error('All model providers failed.');
}
\`\`\`

### 4. Non-Functional Requirements & Success Metrics
- **Response Latency:** Average response time < 3.0 seconds.
- **Uptime:** > 99.0%.
- **Hallucination Rate:** < 5% during Phase 1 (targeting < 2% upon Phase 2 completion).
- **Vulnerabilities:** 0 critical or high security issues.
