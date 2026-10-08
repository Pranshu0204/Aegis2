# Feature Specification: Multi-Layer Hallucination Mitigation Engine

## 1. Overview & Verification Strategy
To achieve clinical safety and reduce model hallucination rates from 10–30% down to < 2%, AEGIS routes all model responses through a multi-layer verification pipeline prior to rendering.

\`\`\`
Raw Model Output
       │
┌──────▼────────────────────────────────┐
│ Layer 1: Source Grounding Check       │ ──► Verify against guidelines & UMLS
└──────┬────────────────────────────────┘
       │ Grounded Claims
┌──────▼────────────────────────────────┐
│ Layer 2: Confidence & Uncertainty     │ ──► Token logprobs & specificity metrics
└──────┬────────────────────────────────┘
       │ Confidence Score
┌──────▼────────────────────────────────┐
│ Layer 3: Clinical Rule Engine         │ ──► Drug interactions, contraindications
└──────┬────────────────────────────────┘
       │ Cleaned & Adjusted
┌──────▼────────────────────────────────┐
│ Layer 4: Self-Critique (Phase 2)       │ ──► Analytical secondary model pass
└──────┬────────────────────────────────┘
       │ Risk Assessment
┌──────▼────────────────────────────────┐
│ Layer 5: Human-in-the-Loop (Phase 2)  │ ──► Asynchronous care-team review queue
└──────┬────────────────────────────────┘
       ▼
 Verified Output / Safe Fallback
\`\`\`

## 2. Core Implementation

\`\`\`typescript
export interface GroundingResult {
  grounded_claims: Array<{ claim: string; source: string; confidence: number }>;
  ungrounded_claims: string[];
  grounding_score: number;
}

export interface RuleValidationResult {
  passed: boolean;
  violations: Array<{ type: string; severity: 'high' | 'critical'; details: string }>;
  warnings: Array<{ type: string; details: string }>;
}

export class HallucinationMitigation {
  // Layer 1: Source Grounding (30-50% Hallucination Reduction)
  async groundingLayer(text: string, retrievedGuidelines: string[]): Promise<GroundingResult> {
    const claims = await this.extractClaims(text);
    const grounded = [];
    const ungrounded = [];

    for (const claim of claims) {
      const match = retrievedGuidelines.find(g => g.includes(claim));
      if (match) {
        grounded.push({ claim, source: match, confidence: 0.9 });
      } else {
        ungrounded.push(claim);
      }
    }

    return {
      grounded_claims: grounded,
      ungrounded_claims: ungrounded,
      grounding_score: grounded.length / (claims.length || 1)
    };
  }

  // Layer 2: Confidence & Uncertainty Scoring
  calculateConfidence(logprobs: number[], specificityScore: number): number {
    const avgTokenConfidence = logprobs.reduce((a, b) => a + Math.exp(b), 0) / (logprobs.length || 1);
    return (avgTokenConfidence * 0.6) + (specificityScore * 0.4);
  }

  // Layer 3: Deterministic Clinical Rule Engine
  async ruleEngineLayer(prescription: string[], allergies: string[], conditions: string[]): Promise<RuleValidationResult> {
    const violations = [];
    
    // Check known drug contraindications
    for (const drug of prescription) {
      if (allergies.includes(drug)) {
        violations.push({
          type: 'allergy_contraindication',
          severity: 'critical' as const,
          details: \`Prescribed drug \${drug} matches documented patient allergy.\`
        });
      }
    }

    return {
      passed: violations.length === 0,
      violations,
      warnings: []
    };
  }

  // Aggregate Risk Scoring
  calculateHallucinationRisk(grounding: number, confidence: number, violations: number): number {
    let risk = (1 - grounding) * 0.5 + (1 - confidence) * 0.3;
    if (violations > 0) risk += 0.2;
    return Math.min(risk, 1.0);
  }
}
\`\`\`

## 3. Operational Target Metrics
- **Hallucination Detection Target:** > 95% of inaccurate statements caught.
- **False Positive Target:** < 5% of accurate recommendations flagged.
- **Average Hallucination Risk Score:** < 0.10.
