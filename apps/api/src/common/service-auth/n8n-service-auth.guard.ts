import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { CanActivate, ExecutionContext } from '@nestjs/common';

import { N8N_SERVICE_ID, verifySignedRequest } from './hmac';
import type { RawBodyRequest } from './request';

function unauthorized(): UnauthorizedException {
  return new UnauthorizedException({
    code: 'INTERNAL_API_AUTH_ERROR',
    message: 'Internal service authentication failed.',
    details: [],
  });
}

@Injectable()
export class N8nServiceAuthGuard implements CanActivate {
  constructor(@Inject(ConfigService) private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<RawBodyRequest>();
    const serviceId = request.header('X-Service-Id');
    const timestamp = request.header('X-Timestamp');
    const requestId = request.header('X-Request-Id');
    const signature = request.header('X-Signature');

    if (!serviceId || serviceId !== N8N_SERVICE_ID || !timestamp || !requestId || !signature) {
      throw unauthorized();
    }

    const path = request.path;
    if (!path.startsWith('/') || request.originalUrl !== path) {
      throw unauthorized();
    }

    const rawBody = request.method.toUpperCase() === 'GET' ? Buffer.alloc(0) : request.rawBody;
    if (!rawBody) throw unauthorized();

    const secret = this.config.get<string>('N8N_TO_NESTJS_SIGNING_SECRET');
    if (!secret) throw unauthorized();

    if (
      !verifySignedRequest(
        { method: request.method, path, timestamp, requestId, rawBody },
        secret,
        signature,
      )
    ) {
      throw unauthorized();
    }

    return true;
  }
}
