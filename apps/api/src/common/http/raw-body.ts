import type { Response } from 'express';
import type { RawBodyRequest } from '../service-auth/request';

export function captureRawBody(request: RawBodyRequest, _response: Response, buffer: Buffer): void {
  request.rawBody = Buffer.from(buffer);
}
