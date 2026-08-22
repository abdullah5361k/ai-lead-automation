import { createHash } from 'node:crypto';

export function createAdvisoryLockIdentity(
  normalizedEmail: string,
  requestedService: string,
  projectDescriptionHash: string,
): string {
  return [normalizedEmail, requestedService, projectDescriptionHash].join('\n');
}

export function createAdvisoryLockKey(
  normalizedEmail: string,
  requestedService: string,
  projectDescriptionHash: string,
): bigint {
  const digest = createHash('sha256')
    .update(
      createAdvisoryLockIdentity(normalizedEmail, requestedService, projectDescriptionHash),
      'utf8',
    )
    .digest();

  return digest.readBigInt64BE(0);
}
