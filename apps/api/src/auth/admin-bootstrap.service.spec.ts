import { Prisma } from '@prisma/client';

import type { PrismaService } from '../prisma/prisma.service';
import { AdminBootstrapService } from './admin-bootstrap.service';
import type { PasswordService } from './password.service';

describe('AdminBootstrapService', () => {
  function createService() {
    const prisma = {
      adminUser: { create: jest.fn() },
    };
    const password = {
      hash: jest.fn().mockResolvedValue('argon2id-hash'),
    };
    return {
      service: new AdminBootstrapService(
        prisma as unknown as PrismaService,
        password as unknown as PasswordService,
      ),
      prisma,
      password,
    };
  }

  it('normalizes a valid email and stores only the Argon2 hash', async () => {
    const { service, prisma, password } = createService();
    prisma.adminUser.create.mockResolvedValue({ id: 'admin-id', email: 'admin@example.com' });

    await expect(
      service.create(' ADMIN@Example.COM ', 'correct horse battery staple'),
    ).resolves.toEqual({ id: 'admin-id', email: 'admin@example.com' });
    expect(password.hash).toHaveBeenCalledWith('correct horse battery staple');
    expect(prisma.adminUser.create).toHaveBeenCalledWith({
      data: {
        email: 'admin@example.com',
        passwordHash: 'argon2id-hash',
        role: 'ADMIN',
        isActive: true,
      },
      select: { id: true, email: true },
    });
  });

  it('rejects invalid email and short passwords', async () => {
    const { service } = createService();

    await expect(service.create('not-an-email', 'correct horse battery staple')).rejects.toThrow(
      'A valid email address is required.',
    );
    await expect(service.create('admin@example.com', 'too short')).rejects.toThrow(
      'The password must contain at least 14 characters.',
    );
  });

  it('maps duplicate email persistence to a safe bootstrap error', async () => {
    const { service, prisma } = createService();
    prisma.adminUser.create.mockRejectedValue(
      new Prisma.PrismaClientKnownRequestError('duplicate', {
        code: 'P2002',
        clientVersion: 'test',
      }),
    );

    await expect(
      service.create('admin@example.com', 'correct horse battery staple'),
    ).rejects.toThrow('An administrator with that email already exists.');
  });
});
