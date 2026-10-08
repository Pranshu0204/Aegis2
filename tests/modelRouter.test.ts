import { describe, it, expect } from 'vitest';
import { selectOptimalModel, complexityScore, MODELS, type MedicalTask } from '../src/server/services/modelRouter.js';

const base: MedicalTask = {
  symptoms: [],
  hasImages: false,
  hasLabResults: false,
  urgencyLevel: 'routine',
  comorbidities: [],
  hasRedFlags: false,
  language: 'English',
};
const t = (o: Partial<MedicalTask>): MedicalTask => ({ ...base, ...o });

describe('selectOptimalModel', () => {
  it('routes non-English to the multilingual model, ahead of every other rule', () => {
    expect(selectOptimalModel(t({ language: 'Spanish', hasImages: true, urgencyLevel: 'emergency' }))).toBe(MODELS.multilingual);
  });

  it('treats English case-insensitively', () => {
    expect(selectOptimalModel(t({ language: ' english ' }))).toBe(MODELS.fallback);
  });

  it('routes images to the multimodal model', () => {
    expect(selectOptimalModel(t({ hasImages: true }))).toBe(MODELS.multimodal);
  });

  it('routes emergencies to the primary reasoning model', () => {
    expect(selectOptimalModel(t({ urgencyLevel: 'emergency' }))).toBe(MODELS.reasoning);
  });

  it('routes simple routine cases to the cost-optimized fallback', () => {
    expect(selectOptimalModel(t({ symptoms: ['cough'] }))).toBe(MODELS.fallback);
  });

  it('uses a strict > 0.7 threshold: exactly 0.7 stays on the fallback', () => {
    const exactly = t({ symptoms: ['a', 'b', 'c'], hasLabResults: true, comorbidities: ['x', 'y', 'z'] });
    expect(complexityScore(exactly)).toBe(0.7);
    expect(selectOptimalModel(exactly)).toBe(MODELS.fallback);
  });

  it('escalates above 0.7', () => {
    const high = t({ symptoms: ['a', 'b', 'c'], hasLabResults: true, hasRedFlags: true });
    expect(complexityScore(high)).toBe(0.8);
    expect(selectOptimalModel(high)).toBe(MODELS.reasoning);
  });
});

describe('complexityScore', () => {
  it('caps symptom contribution at 0.3', () => {
    expect(complexityScore(t({ symptoms: Array(10).fill('s') }))).toBe(0.3);
  });

  it('counts comorbidities only when there are more than 2', () => {
    expect(complexityScore(t({ comorbidities: ['a', 'b'] }))).toBe(0);
    expect(complexityScore(t({ comorbidities: ['a', 'b', 'c'] }))).toBe(0.2);
  });

  it('maxes out at 1.0', () => {
    expect(
      complexityScore(t({ symptoms: Array(5).fill('s'), hasLabResults: true, comorbidities: ['a', 'b', 'c'], hasRedFlags: true })),
    ).toBe(1);
  });
});
