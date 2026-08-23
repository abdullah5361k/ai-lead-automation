import { ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import { parse } from 'cookie';

import type { AdminRequest } from '../common/auth/admin-principal';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { PrismaService } from '../prisma/prisma.service';
import { ADMIN_SESSION_COOKIE } from './auth.constants';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { AdminJwtService } from './admin-jwt.service';

function unauthorized(): UnauthorizedException {
  return new UnauthorizedException({
    code: 'UNAUTHORIZED',
    message: 'Authentication is required.',
    details: [],
  });
}

function forbidden(): ForbiddenException {
  return new ForbiddenException({
    code: 'FORBIDDEN',
    message: 'Administrator access is required.',
    details: [],
  });
}

@Injectable()
export class AdminAuthGuard implements CanActivate {
  constructor(
    private readonly jwt: AdminJwtService,
    private readonly prisma: PrismaService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context.switchToHttp().getRequest<AdminRequest>();
    const cookies = parse(request.headers.cookie ?? '');
    const token = cookies[ADMIN_SESSION_COOKIE];
    if (!token) throw unauthorized();

    const verified = await this.jwt.verify(token);
    const admin = await this.prisma.adminUser.findUnique({
      where: { id: verified.id },
      select: { id: true, role: true, isActive: true },
    });
    if (!admin) throw unauthorized();
    if (!admin.isActive || admin.role !== 'ADMIN' || verified.role !== 'ADMIN') {
      throw forbidden();
    }

    request.admin = { id: admin.id, role: 'ADMIN' };
    return true;
  }
}
