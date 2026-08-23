import { HttpException, HttpStatus, Injectable, UnauthorizedException } from '@nestjs/common';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { ConfigService } from '@nestjs/config';
import type { Response } from 'express';

import { normalizeEmail } from '../leads/domain/lead-normalization';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { PrismaService } from '../prisma/prisma.service';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { AdminRateLimitService } from '../common/rate-limit/admin-rate-limit.service';
import {
  ADMIN_SESSION_COOKIE,
  ADMIN_SESSION_MAX_AGE_MS,
  DUMMY_ADMIN_PASSWORD_HASH,
} from './auth.constants';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { AdminJwtService } from './admin-jwt.service';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { LoginDto } from './dto/login.dto';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { PasswordService } from './password.service';

function invalidCredentials(): UnauthorizedException {
  return new UnauthorizedException({
    code: 'UNAUTHORIZED',
    message: 'Invalid email or password.',
    details: [],
  });
}

function requestIp(request: { ip?: string; socket: { remoteAddress?: string } }): string {
  return request.ip ?? request.socket.remoteAddress ?? 'unknown';
}

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly password: PasswordService,
    private readonly jwt: AdminJwtService,
    private readonly config: ConfigService,
    private readonly rateLimit: AdminRateLimitService,
  ) {}

  async login(
    dto: LoginDto,
    request: { ip?: string; socket: { remoteAddress?: string } },
    response: Response,
  ): Promise<void> {
    const email = normalizeEmail(dto.email);
    const key = `${requestIp(request)}:${email}`;
    const max = this.config.getOrThrow<number>('ADMIN_LOGIN_RATE_LIMIT_MAX');
    const windowMs = this.config.getOrThrow<number>('ADMIN_LOGIN_RATE_LIMIT_WINDOW_MS');

    if (this.rateLimit.isLoginBlocked(key, max, windowMs)) {
      throw new HttpException(
        { code: 'RATE_LIMIT_EXCEEDED', message: 'Rate limit exceeded.', details: [] },
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    const admin = await this.prisma.adminUser.findUnique({ where: { email } });
    const passwordHash = admin?.isActive ? admin.passwordHash : DUMMY_ADMIN_PASSWORD_HASH;
    const passwordValid = await this.password.verify(passwordHash, dto.password);

    if (!admin || !admin.isActive || !passwordValid) {
      this.rateLimit.recordLoginFailure(key, windowMs);
      throw invalidCredentials();
    }

    this.rateLimit.clearLogin(key);
    const token = await this.jwt.sign(admin.id);
    response.cookie(ADMIN_SESSION_COOKIE, token, {
      httpOnly: true,
      secure: this.config.get<string>('NODE_ENV') === 'production',
      sameSite: 'strict',
      path: '/',
      maxAge: ADMIN_SESSION_MAX_AGE_MS,
    });
  }

  logout(response: Response): void {
    response.clearCookie(ADMIN_SESSION_COOKIE, {
      httpOnly: true,
      secure: this.config.get<string>('NODE_ENV') === 'production',
      sameSite: 'strict',
      path: '/',
    });
  }
}
