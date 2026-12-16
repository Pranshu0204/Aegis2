import { DEFAULT_MODELS, type ModelConfig } from '../config/models.js';

// Compatibility alias for callers using the default role map.
export const MODELS = DEFAULT_MODELS;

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

export function selectOptimalModel(t: MedicalTask, models: ModelConfig = DEFAULT_MODELS): string {
  const lang = t.language.trim().toLowerCase();
  if (lang !== 'english' && lang !== 'en') return models.multilingual;
  if (t.hasImages) return models.multimodal;
  return t.urgencyLevel === 'emergency' || points(t) > 70 ? models.reasoning : models.fallback;
}
