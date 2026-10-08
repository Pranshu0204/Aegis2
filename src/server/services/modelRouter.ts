export const MODELS = {
  reasoning: 'deepseek/deepseek-r1',
  multimodal: 'google/gemini-3-flash',
  fallback: 'meta-llama/llama-3-70b-medical',
  multilingual: 'qwen/qwen-2.5-medical-72b',
} as const;

export interface MedicalTask {
  symptoms: string[];
  hasImages: boolean;
  hasLabResults: boolean;
  urgencyLevel: 'routine' | 'urgent' | 'emergency';
  comorbidities: string[];
  hasRedFlags: boolean;
  language: string;
}

// Integer points (1 point = 0.01) so the strict `> 0.7` threshold is immune to float error.
const points = (t: MedicalTask) =>
  Math.min(t.symptoms.length * 10, 30) +
  (t.hasLabResults ? 20 : 0) +
  (t.comorbidities.length > 2 ? 20 : 0) +
  (t.hasRedFlags ? 30 : 0);

export const complexityScore = (t: MedicalTask) => points(t) / 100;

export function selectOptimalModel(t: MedicalTask): string {
  const lang = t.language.trim().toLowerCase();
  if (lang !== 'english' && lang !== 'en') return MODELS.multilingual;
  if (t.hasImages) return MODELS.multimodal;
  return t.urgencyLevel === 'emergency' || points(t) > 70 ? MODELS.reasoning : MODELS.fallback;
}
