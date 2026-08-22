import { createHash, createHmac, randomUUID, timingSafeEqual } from 'node:crypto';

export const NESTJS_SERVICE_ID = 'nestjs-api';
export const N8N_SERVICE_ID = 'n8n';
export const HMAC_TIMESTAMP_TOLERANCE_SECONDS = 5 * 60;

export interface SignedHeaders {
  'X-Service-Id': string;
  'X-Timestamp': string;
  'X-Request-Id': string;
  'X-Signature': string;
}

export interface SignatureInput {
  method: string;
  path: string;
  timestamp: string;
  requestId: string;
  rawBody: Buffer;
}

export function sha256Hex(value: Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

export function canonicalSignatureInput(input: SignatureInput): string {
  const method = input.method.toUpperCase();
  if (!input.path.startsWith('/') || input.path.includes('?')) {
    throw new Error('Signed request paths must be URL pathnames without queries.');
  }

  return [method, input.path, input.timestamp, input.requestId, sha256Hex(input.rawBody)].join(
    '\n',
  );
}

export function signCanonicalRequest(input: SignatureInput, secret: string): string {
  return createHmac('sha256', secret).update(canonicalSignatureInput(input), 'utf8').digest('hex');
}

export function createSignedHeaders(
  method: string,
  path: string,
  rawBody: Buffer,
  secret: string,
  serviceId: string,
  now = Date.now(),
  requestId: string = randomUUID(),
): SignedHeaders {
  const timestamp = Math.floor(now / 1000).toString();
  const signature = signCanonicalRequest({ method, path, timestamp, requestId, rawBody }, secret);

  return {
    'X-Service-Id': serviceId,
    'X-Timestamp': timestamp,
    'X-Request-Id': requestId,
    'X-Signature': signature,
  };
}

export function verifySignedRequest(
  input: SignatureInput,
  secret: string,
  receivedSignature: string,
  now = Date.now(),
): boolean {
  const timestamp = Number(input.timestamp);
  if (!Number.isSafeInteger(timestamp)) return false;

  const currentSeconds = Math.floor(now / 1000);
  if (Math.abs(currentSeconds - timestamp) > HMAC_TIMESTAMP_TOLERANCE_SECONDS) {
    return false;
  }

  if (!/^[a-f0-9]{64}$/.test(receivedSignature)) return false;

  const expected = signCanonicalRequest(input, secret);
  const expectedBuffer = Buffer.from(expected, 'utf8');
  const receivedBuffer = Buffer.from(receivedSignature, 'utf8');
  return (
    expectedBuffer.length === receivedBuffer.length &&
    timingSafeEqual(expectedBuffer, receivedBuffer)
  );
}
