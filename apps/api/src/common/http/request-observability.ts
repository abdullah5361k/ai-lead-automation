import { Logger } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';

import { logOperationalEvent } from '../logging/operational';

const logger = new Logger('RequestObservability');

export function requestObservabilityMiddleware(
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  const startedAt = Date.now();
  response.on('finish', () => {
    logOperationalEvent(logger, 'request_completed', {
      requestId: (request as Request & { requestId?: string }).requestId,
      method: request.method,
      path: request.path,
      httpStatus: response.statusCode,
      durationMs: Date.now() - startedAt,
    });
  });
  next();
}
