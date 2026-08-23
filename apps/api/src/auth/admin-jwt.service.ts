import { Injectable, UnauthorizedException } from '@nestjs/common';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { ConfigService } from '@nestjs/config';
import { jwtVerify, SignJWT } from 'jose';

import { ADMIN_AUDIENCE, ADMIN_ISSUER, ADMIN_ROLE } from './auth.constants';

export interface VerifiedAdminToken {
  id: string;
  role: typeof ADMIN_ROLE;
}

function invalidToken(): UnauthorizedException {
  return new UnauthorizedException({
    code: 'UNAUTHORIZED',
    message: 'Authentication is required.',
    details: [],
  });
}

@Injectable()
export class AdminJwtService {
  private readonly secret: Uint8Array;

  constructor(private readonly config: ConfigService) {
    this.secret = new TextEncoder().encode(this.config.getOrThrow<string>('ADMIN_JWT_SECRET'));
  }

  async sign(adminId: string): Promise<string> {
    return new SignJWT({ role: ADMIN_ROLE })
      .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
      .setSubject(adminId)
      .setIssuedAt()
      .setExpirationTime('8h')
      .setIssuer(ADMIN_ISSUER)
      .setAudience(ADMIN_AUDIENCE)
      .sign(this.secret);
  }

  async verify(token: string): Promise<VerifiedAdminToken> {
    try {
      const { payload, protectedHeader } = await jwtVerify(token, this.secret, {
        algorithms: ['HS256'],
        issuer: ADMIN_ISSUER,
        audience: ADMIN_AUDIENCE,
      });

      if (
        protectedHeader.alg !== 'HS256' ||
        typeof payload.sub !== 'string' ||
        payload.role !== ADMIN_ROLE ||
        typeof payload.iat !== 'number' ||
        typeof payload.exp !== 'number'
      ) {
        throw invalidToken();
      }

      return { id: payload.sub, role: ADMIN_ROLE };
    } catch {
      throw invalidToken();
    }
  }
}
