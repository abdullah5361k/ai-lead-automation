import { createHash } from 'node:crypto';

import { createAdvisoryLockIdentity, createAdvisoryLockKey } from './advisory-lock';

describe('advisory lock key', () => {
  it('uses newline-delimited UTF-8 SHA-256 and signed big-endian int64', () => {
    const identity = createAdvisoryLockIdentity('person@example.com', 'AI_AUTOMATION', 'hash');
    const expected = createHash('sha256').update(identity, 'utf8').digest().readBigInt64BE(0);

    expect(identity).toBe('person@example.com\nAI_AUTOMATION\nhash');
    expect(createAdvisoryLockKey('person@example.com', 'AI_AUTOMATION', 'hash')).toBe(expected);
    expect(typeof expected).toBe('bigint');
  });
});
