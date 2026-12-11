import { describe, expect, it } from 'vitest';
import { redactDeep, redactString } from '../src/redaction.js';

describe('redaction des secrets — NF05', () => {
  it('masque une clé sk-…', () => {
    expect(redactString('call failed with sk-abcdefghijklmnop123')).toBe('call failed with [REDACTED_KEY]');
  });

  it('masque un token Bearer', () => {
    expect(redactString('Authorization: Bearer abcdefghijklmno')).toBe('Authorization: Bearer [REDACTED]');
  });

  it("masque un couple password/token en clair", () => {
    expect(redactString('password: hunter2')).toBe('password: [REDACTED]');
    expect(redactString('api_key=verysecretvalue')).toBe('api_key=[REDACTED]');
  });

  it('masque un token GitHub et un token Slack', () => {
    // Fixtures construites dynamiquement : jamais de token littéral dans la
    // source (push protection GitHub) — la regex, elle, reste identique.
    expect(redactString(`ghp_${'a'.repeat(36)}`)).toBe('[REDACTED_GITHUB_TOKEN]');
    expect(redactString(`xoxb-${'1'.repeat(10)}-${'a'.repeat(16)}`)).toBe('[REDACTED_SLACK_TOKEN]');
  });

  it('masque une clé AWS', () => {
    expect(redactString(`AKIA${'A'.repeat(16)}`)).toBe('[REDACTED_AWS_KEY]');
  });

  it('traverse les objets et les tableaux', () => {
    const out = redactDeep({
      lines: ['sk-abcdefghijklmnop', 'tout va bien'],
      meta: { note: 'token: abc123' },
    }) as { lines: string[]; meta: { note: string } };
    expect(out.lines[0]).toBe('[REDACTED_KEY]');
    expect(out.lines[1]).toBe('tout va bien');
    expect(out.meta.note).toBe('token: [REDACTED]');
  });

  it('laisse intacts les non-chaînes', () => {
    expect(redactDeep({ n: 42, b: true, nil: null })).toEqual({ n: 42, b: true, nil: null });
  });
});
