import type { NextFunction, Request, Response } from 'express';

import { chooseRequestId } from '../logging/operational';

export function requestCorrelationMiddleware(
  request: Request,
  response: Response,
  next: NextFunction,
): void {
  const requestId = chooseRequestId(
    request.header('X-Request-Id'),
    request.path.startsWith('/internal/'),
  );
  (request as Request & { requestId?: string }).requestId = requestId;
  response.setHeader('X-Request-Id', requestId);
  next();
}
