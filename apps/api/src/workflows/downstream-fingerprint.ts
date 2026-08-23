import { createHash } from 'node:crypto';

function canonicalizeString(value: string): string {
  return value.trim().replace(/\r\n?/g, '\n');
}

export function createFollowUpFingerprint(subject: string, body: string): string {
  const canonical = JSON.stringify({
    body: canonicalizeString(body),
    subject: canonicalizeString(subject),
  });
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}

export function createSalesNotificationFingerprint(
  provider: 'SLACK',
  messageId: string | null,
): string {
  const canonical = JSON.stringify({ messageId, provider });
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}
