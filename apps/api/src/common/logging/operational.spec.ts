import { chooseRequestId, isAcceptedRequestId, sanitizeOperationalMessage } from './operational';

describe('operational correlation and redaction', () => {
  it('accepts bounded token-like request IDs and replaces invalid IDs', () => {
    expect(isAcceptedRequestId('req-01:test.value')).toBe(true);
    expect(isAcceptedRequestId('x'.repeat(129))).toBe(false);
    expect(chooseRequestId('valid_request-id', false)).toBe('valid_request-id');
    expect(chooseRequestId('bad value', false)).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i,
    );
    expect(chooseRequestId('opaque n8n id with spaces', true)).toBe('opaque n8n id with spaces');
  });

  it('redacts representative credentials, control characters, and stack lines', () => {
    const message = sanitizeOperationalMessage(
      'Bearer abc.def cookie=session-secret sk-test_1234567890 xoxb-1234567890\n at provider.js:1:2',
    );
    expect(message).not.toContain('abc.def');
    expect(message).not.toContain('session-secret');
    expect(message).not.toContain('sk-test_1234567890');
    expect(message).not.toContain('xoxb-1234567890');
    expect(message).not.toContain('provider.js');
    expect(
      [...message].some((character) => {
        const code = character.charCodeAt(0);
        return code <= 31 || code === 127;
      }),
    ).toBe(false);
    expect(message.length).toBeLessThanOrEqual(500);
  });
});
