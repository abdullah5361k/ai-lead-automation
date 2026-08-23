import { randomUUID } from 'node:crypto';
import type { Logger } from '@nestjs/common';

const MAX_OPERATIONAL_MESSAGE_LENGTH = 500;
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/u;

export function isAcceptedRequestId(value: string): boolean {
  return REQUEST_ID_PATTERN.test(value);
}

export function chooseRequestId(
  value: string | undefined,
  trustedInternalRequest: boolean,
): string {
  if (value && (trustedInternalRequest || isAcceptedRequestId(value))) return value;
  return randomUUID();
}

export function sourceIp(request: { socket: { remoteAddress?: string } }): string {
  return request.socket.remoteAddress ?? 'unknown';
}

export function sanitizeOperationalMessage(value: unknown): string {
  const raw = value instanceof Error ? value.message : String(value ?? '');
  return raw
    .replace(/\r?\n\s*at\s+[^\n]*/gu, '')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]+/giu, 'Bearer [REDACTED]')
    .replace(
      /(authorization|cookie|set-cookie|x-api-key|api[-_ ]?key|token|secret|password|jwt|session)[=:]\s*[^,;\s]+/giu,
      '$1=[REDACTED]',
    )
    .replace(/\b(?:sk|pk|rk)-[A-Za-z0-9_-]{10,}\b/gu, '[REDACTED_API_KEY]')
    .replace(/\bxox[baprs]-[A-Za-z0-9-]{10,}\b/gu, '[REDACTED_SLACK_TOKEN]')
    .replace(/\b(?:pat|hapikey)-[A-Za-z0-9_-]{10,}\b/giu, '[REDACTED_PROVIDER_TOKEN]')
    .split('')
    .map((character) => {
      const code = character.charCodeAt(0);
      return code <= 31 || code === 127 ? ' ' : character;
    })
    .join('')
    .trim()
    .slice(0, MAX_OPERATIONAL_MESSAGE_LENGTH);
}

export function logOperationalEvent(
  logger: Logger,
  event: string,
  fields: Record<string, unknown> = {},
): void {
  logger.log(
    JSON.stringify({
      event,
      ...Object.fromEntries(
        Object.entries(fields).map(([key, value]) => [
          key,
          typeof value === 'string' && key.toLowerCase().includes('message')
            ? sanitizeOperationalMessage(value)
            : value,
        ]),
      ),
    }),
  );
}
