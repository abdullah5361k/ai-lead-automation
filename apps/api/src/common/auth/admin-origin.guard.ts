import { ForbiddenException, Injectable } from '@nestjs/common';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { ConfigService } from '@nestjs/config';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

function forbidden(): ForbiddenException {
  return new ForbiddenException({
    code: 'FORBIDDEN',
    message: 'The request origin is not allowed.',
    details: [],
  });
}

@Injectable()
export class AdminOriginGuard implements CanActivate {
  constructor(private readonly config: ConfigService) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    const origin = request.header('Origin');
    const allowedOrigin = this.config.getOrThrow<string>('ALLOWED_ORIGIN');

    if (!origin || origin !== allowedOrigin) {
      throw forbidden();
    }

    return true;
  }
}
