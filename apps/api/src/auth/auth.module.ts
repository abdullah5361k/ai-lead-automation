import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';

import { AdminOriginGuard } from '../common/auth/admin-origin.guard';
import { AdminRateLimitGuard } from '../common/rate-limit/admin-rate-limit.guard';
import { AdminRateLimitService } from '../common/rate-limit/admin-rate-limit.service';
import { PublicRateLimitGuard } from '../common/rate-limit/public-rate-limit.guard';
import { AdminAuthGuard } from './admin-auth.guard';
import { AdminBootstrapService } from './admin-bootstrap.service';
import { AdminJwtService } from './admin-jwt.service';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { PasswordService } from './password.service';

@Module({
  controllers: [AuthController],
  providers: [
    AdminAuthGuard,
    AdminBootstrapService,
    AdminJwtService,
    AdminOriginGuard,
    AdminRateLimitGuard,
    AdminRateLimitService,
    AuthService,
    PasswordService,
    PublicRateLimitGuard,
    { provide: APP_GUARD, useClass: PublicRateLimitGuard },
  ],
  exports: [
    AdminAuthGuard,
    AdminBootstrapService,
    AdminOriginGuard,
    AdminRateLimitGuard,
    AdminJwtService,
    AdminRateLimitService,
    AuthService,
    PasswordService,
    PublicRateLimitGuard,
  ],
})
export class AuthModule {}
