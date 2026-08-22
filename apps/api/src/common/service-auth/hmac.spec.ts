import {
  canonicalSignatureInput,
  createSignedHeaders,
  signCanonicalRequest,
  verifySignedRequest,
} from './hmac';

describe('service HMAC', () => {
  const secret = 'test-secret';
  const body = Buffer.from('{"attemptNumber":1}', 'utf8');
  const input = {
    method: 'POST',
    path: '/internal/workflows/run/result',
    timestamp: '1700000000',
    requestId: 'request-1',
    rawBody: body,
  };

  it('uses the exact method, pathname, timestamp, request ID, and raw body hash', () => {
    expect(canonicalSignatureInput(input)).toBe(
      'POST\n/internal/workflows/run/result\n1700000000\nrequest-1\n' +
        '8c3009ce20bbe3822270c78ee2b5762c420372938dec7a60d6c700e9c294bb64',
    );
  });

  it('signs and verifies a request', () => {
    const now = 1_700_000_000_000;
    const headers = createSignedHeaders(
      input.method,
      input.path,
      body,
      secret,
      'n8n',
      now,
      input.requestId,
    );
    expect(headers['X-Signature']).toBe(
      signCanonicalRequest({ ...input, timestamp: headers['X-Timestamp'] }, secret),
    );
    expect(
      verifySignedRequest(
        { ...input, timestamp: headers['X-Timestamp'] },
        secret,
        headers['X-Signature'],
        now,
      ),
    ).toBe(true);
  });

  it('rejects changed body, path, method, service secret, and stale timestamps', () => {
    const now = 1_700_000_000_000;
    const headers = createSignedHeaders(
      'POST',
      input.path,
      body,
      secret,
      'n8n',
      now,
      input.requestId,
    );
    expect(
      verifySignedRequest(
        { ...input, timestamp: headers['X-Timestamp'], rawBody: Buffer.from('changed') },
        secret,
        headers['X-Signature'],
        now,
      ),
    ).toBe(false);
    expect(
      verifySignedRequest(
        { ...input, timestamp: headers['X-Timestamp'], path: '/changed' },
        secret,
        headers['X-Signature'],
        now,
      ),
    ).toBe(false);
    expect(
      verifySignedRequest(
        { ...input, timestamp: headers['X-Timestamp'], method: 'GET' },
        secret,
        headers['X-Signature'],
        now,
      ),
    ).toBe(false);
    expect(
      verifySignedRequest(
        { ...input, timestamp: headers['X-Timestamp'] },
        'wrong-secret',
        headers['X-Signature'],
        now,
      ),
    ).toBe(false);
    expect(
      verifySignedRequest(
        { ...input, timestamp: headers['X-Timestamp'] },
        secret,
        headers['X-Signature'],
        now + 301_000,
      ),
    ).toBe(false);
  });

  it('hashes GET as an empty body', () => {
    const getInput = { ...input, method: 'GET', rawBody: Buffer.alloc(0) };
    expect(canonicalSignatureInput(getInput)).toContain('e3b0c44298fc1c149afbf4c8996fb924');
  });
});
