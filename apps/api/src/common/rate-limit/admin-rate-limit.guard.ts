import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { ConfigService } from '@nestjs/config';
import type { CanActivate, ExecutionContext } from '@nestjs/common';

import type { AdminRequest } from '../auth/admin-principal';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { AdminRateLimitService } from './admin-rate-limit.service';

function rateLimited(): HttpException {
  return new HttpException(
    {
      code: 'RATE_LIMIT_EXCEEDED',
      message: 'Rate limit exceeded.',
      details: [],
    },
    HttpStatus.TOO_MANY_REQUESTS,
  );
}

@Injectable()
export class AdminRateLimitGuard implements CanActivate {
  constructor(
    private readonly config: ConfigService,
    private readonly limiter: AdminRateLimitService,
  ) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<AdminRequest>();
    const admin = request.admin;
    if (!admin) {
      return true;
    }

    const key = `${admin.id}:${request.ip}`;
    const allowed = this.limiter.consumeAdminRequest(
      key,
      this.config.getOrThrow<number>('ADMIN_API_RATE_LIMIT_MAX'),
      this.config.getOrThrow<number>('ADMIN_API_RATE_LIMIT_WINDOW_MS'),
    );
    if (!allowed) throw rateLimited();

    return true;
  }
}
