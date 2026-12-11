/**
 * Redaction des secrets — NF05 du cadrage : zéro secret ne part vers le modèle ni dans les traces.
 * Appliquée systématiquement aux entrées/sorties tracées, et aux sorties des outils marqués `redactSecrets`.
 */

const SECRET_PATTERNS: Array<{ pattern: RegExp; replacement: string }> = [
  { pattern: /\bsk-[A-Za-z0-9_-]{8,}/g, replacement: '[REDACTED_KEY]' },
  { pattern: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{16,}/g, replacement: '[REDACTED_GITHUB_TOKEN]' },
  { pattern: /\bxox[abposr]-[A-Za-z0-9-]{10,}/g, replacement: '[REDACTED_SLACK_TOKEN]' },
  { pattern: /\bAKIA[0-9A-Z]{16}\b/g, replacement: '[REDACTED_AWS_KEY]' },
  { pattern: /\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/g, replacement: 'Bearer [REDACTED]' },
  {
    pattern: /\b(password|passwd|secret|token|api[_-]?key|client[_-]?secret)\b(\s*[:=]\s*)(\S+)/gi,
    replacement: '$1$2[REDACTED]',
  },
];

export function redactString(text: string): string {
  let out = text;
  for (const { pattern, replacement } of SECRET_PATTERNS) {
    out = out.replace(pattern, replacement);
  }
  return out;
}

const MAX_DEPTH = 6;

/** Traversée défensive : objets, tableaux, clés comprises. Au-delà de MAX_DEPTH, on coupe. */
export function redactDeep(value: unknown, depth = 0): unknown {
  if (depth > MAX_DEPTH) return '[MAX_DEPTH]';
  if (typeof value === 'string') return redactString(value);
  if (Array.isArray(value)) return value.map((item) => redactDeep(item, depth + 1));
  if (value !== null && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [key, val] of Object.entries(value)) {
      out[redactString(key)] = redactDeep(val, depth + 1);
    }
    return out;
  }
  return value;
}
