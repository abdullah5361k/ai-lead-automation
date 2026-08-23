import type { Request } from 'express';

declare module 'express-serve-static-core' {
  interface Request {
    rawBody?: Buffer;
    requestId?: string;
  }
}

export type RawBodyRequest = Request & { rawBody?: Buffer };
