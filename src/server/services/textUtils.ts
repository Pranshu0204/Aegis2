// NFKC folds fullwidth/homoglyph brackets; \p{Cf} drops zero-width characters.
export const canon = (s: string) => s.normalize('NFKC').replace(/\p{Cf}/gu, '');

// Escaping every angle bracket makes delimiter breakout impossible, whatever the variant.
export const escapeAngles = (s: string) => s.replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const norm = (s: string) => canon(s).replace(/\s+/g, ' ').trim();

export const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// A frequency preceded by a qualifier is a different frequency: "daily" is not "twice daily".
const FREQ_QUALIFIER = /(?:once|twice|thrice|times|every|each|alternate|other|per|one|two|three|four|five|six|\d+)\s+$/;

// A frequency followed by another time of day is part of a longer schedule: "mane" is not "mane and nocte".
const FREQ_CONTINUATION =
  /^\s*(?:and|&|\+|plus|,)\s*(?:at |in the )?(?:mane|nocte|morning|evening|night|bedtime|lunch(?:time)?|midday|noon|teatime|am|pm)\b/;
// A number after a range word is the top of a range: "5 mg" is not "2.5 to 5 mg", "2 tablets" is not "1 or 2 tablets".
const RANGE_BEFORE = /\d\s*(?:[a-zµμ]+\s*)?(?:to|or|-|\u2010|\u2011|\u2012|\u2013|\u2014|\u2015)\s*$/;

// The value must appear as whole tokens inside its own quote: "5 mg" is not in "0.5 mg", "2,5 mg", "25 mg",
// "2.5-5 mg" or "2.5 to 5 mg"; "2 tab" is not in "½ tab" (NFKC: "1⁄2 tab"); "1 mg" is not in "81 mg".
// With isFrequency: "daily" is not in "twice daily", and "mane" is not in "mane and nocte".
export function valueInQuote(value: string, quote: string, isFrequency = false): boolean {
  const v = norm(value).toLowerCase();
  const q = norm(quote).toLowerCase();
  if (!v) return false;
  const numeric = /^\d/.test(v);
  const lead = numeric ? String.raw`(?<![\w.,\-\u2010-\u2015\u2044/])` : String.raw`(?<!\w)`;
  const re = new RegExp(String.raw`${lead}${escapeRegExp(v)}(?!\w|[.,\u2044]\d)`, 'g');
  for (const m of q.matchAll(re)) {
    const before = q.slice(0, m.index);
    const after = q.slice(m.index + m[0].length);
    if (numeric && RANGE_BEFORE.test(before)) continue;
    if (isFrequency && (FREQ_QUALIFIER.test(before) || FREQ_CONTINUATION.test(after))) continue;
    return true;
  }
  return false;
}

export const MAX_OUTPUT_CHARS = 50_000;

// Tolerates reasoning <think> blocks and code fences; rejects oversized output before parsing.
export function extractJson(raw: string): { ok: true; value: unknown } | { ok: false } {
  if (raw.length > MAX_OUTPUT_CHARS) return { ok: false };
  const body = raw
    .replace(/<think>[\s\S]*?<\/think>/gi, '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  try {
    return { ok: true, value: JSON.parse(body) };
  } catch {
    return { ok: false };
  }
}

// A quote is grounded if it appears verbatim (whitespace-normalised) in the original or the escaped input.
export function groundingCheck(input: string) {
  const originals = norm(input);
  const escaped = norm(escapeAngles(canon(input)));
  return (quote: string) => {
    const q = norm(quote);
    return q.length > 0 && (originals.includes(q) || escaped.includes(q));
  };
}
