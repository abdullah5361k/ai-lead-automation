import { SignJWT } from 'jose';

import { ADMIN_AUDIENCE, ADMIN_ISSUER } from './auth.constants';
import { AdminJwtService } from './admin-jwt.service';

const secret = 'a'.repeat(32);

function service(secretValue = secret): AdminJwtService {
  return new AdminJwtService({
    getOrThrow: () => secretValue,
  } as never);
}

describe('AdminJwtService', () => {
  it('issues and verifies an HS256 admin token with the approved claims', async () => {
    const tokenService = service();
    const token = await tokenService.sign('admin-id');

    await expect(tokenService.verify(token)).resolves.toEqual({ id: 'admin-id', role: 'ADMIN' });
  });

  it('rejects a tampered token and a token signed with another secret', async () => {
    const token = await service().sign('admin-id');
    const tampered = `${token.slice(0, -1)}${token.endsWith('a') ? 'b' : 'a'}`;

    await expect(service().verify(tampered)).rejects.toMatchObject({ status: 401 });
    await expect(service('b'.repeat(32)).verify(token)).rejects.toMatchObject({ status: 401 });
  });

  it('rejects tokens with invalid issuer, audience, or role claims', async () => {
    const key = new TextEncoder().encode(secret);
    const invalidTokens = await Promise.all([
      new SignJWT({ role: 'ADMIN' })
        .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
        .setSubject('admin-id')
        .setIssuedAt()
        .setExpirationTime('8h')
        .setIssuer('wrong-issuer')
        .setAudience(ADMIN_AUDIENCE)
        .sign(key),
      new SignJWT({ role: 'ADMIN' })
        .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
        .setSubject('admin-id')
        .setIssuedAt()
        .setExpirationTime('8h')
        .setIssuer(ADMIN_ISSUER)
        .setAudience('wrong-audience')
        .sign(key),
      new SignJWT({ role: 'USER' })
        .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
        .setSubject('admin-id')
        .setIssuedAt()
        .setExpirationTime('8h')
        .setIssuer(ADMIN_ISSUER)
        .setAudience(ADMIN_AUDIENCE)
        .sign(key),
    ]);

    for (const token of invalidTokens) {
      await expect(service().verify(token)).rejects.toMatchObject({ status: 401 });
    }
  });
});
