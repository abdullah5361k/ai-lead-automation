import { Module } from '@nestjs/common';

import { AdminOriginGuard } from '../common/auth/admin-origin.guard';
import { AdminRateLimitGuard } from '../common/rate-limit/admin-rate-limit.guard';
import { AdminRateLimitService } from '../common/rate-limit/admin-rate-limit.service';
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
  ],
})
export class AuthModule {}
