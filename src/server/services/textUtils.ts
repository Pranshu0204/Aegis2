// NFKC folds fullwidth/homoglyph brackets; \p{Cf} drops zero-width characters.
export const canon = (s: string) => s.normalize('NFKC').replace(/\p{Cf}/gu, '');

// Escaping every angle bracket makes delimiter breakout impossible, whatever the variant.
export const escapeAngles = (s: string) => s.replace(/</g, '&lt;').replace(/>/g, '&gt;');

export const norm = (s: string) => canon(s).replace(/\s+/g, ' ').trim();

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
