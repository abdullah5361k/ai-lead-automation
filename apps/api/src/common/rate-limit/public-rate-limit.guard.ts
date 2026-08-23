import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { ConfigService } from '@nestjs/config';
import type { Request } from 'express';

import { sourceIp } from '../logging/operational';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { AdminRateLimitService } from './admin-rate-limit.service';

function rateLimited(): HttpException {
  return new HttpException(
    { code: 'RATE_LIMIT_EXCEEDED', message: 'Rate limit exceeded.', details: [] },
    HttpStatus.TOO_MANY_REQUESTS,
  );
}

@Injectable()
export class PublicRateLimitGuard implements CanActivate {
  constructor(
    private readonly config: ConfigService,
    private readonly limiter: AdminRateLimitService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const path = request.path;
    if (
      !path.startsWith('/api/') ||
      path.startsWith('/api/auth/') ||
      path.startsWith('/api/admin/') ||
      path.startsWith('/internal/') ||
      path === '/health' ||
      path === '/ready'
    ) {
      return true;
    }

    const key = sourceIp(request);
    if (path === '/api/leads' && request.method.toUpperCase() === 'POST') {
      const leadAllowed = this.limiter.consumePublicRequest(
        'lead:' + key,
        this.config.getOrThrow<number>('PUBLIC_LEAD_RATE_LIMIT_MAX'),
        this.config.getOrThrow<number>('PUBLIC_LEAD_RATE_LIMIT_WINDOW_MS'),
      );
      if (!leadAllowed) throw rateLimited();
    }

    const publicAllowed = this.limiter.consumePublicRequest(
      'public:' + key,
      this.config.getOrThrow<number>('PUBLIC_API_RATE_LIMIT_MAX'),
      this.config.getOrThrow<number>('PUBLIC_API_RATE_LIMIT_WINDOW_MS'),
    );
    if (!publicAllowed) throw rateLimited();
    return true;
  }
}
