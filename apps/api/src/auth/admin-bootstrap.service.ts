import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { isEmail } from 'class-validator';

import { normalizeEmail } from '../leads/domain/lead-normalization';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { PrismaService } from '../prisma/prisma.service';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { PasswordService } from './password.service';

export class AdminBootstrapError extends Error {}

@Injectable()
export class AdminBootstrapService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly password: PasswordService,
  ) {}

  async create(emailInput: string, plainPassword: string): Promise<{ id: string; email: string }> {
    const email = normalizeEmail(emailInput);
    if (!email || email.length > 254 || !isEmail(email)) {
      throw new AdminBootstrapError('A valid email address is required.');
    }
    if ([...plainPassword].length < 14) {
      throw new AdminBootstrapError('The password must contain at least 14 characters.');
    }

    const passwordHash = await this.password.hash(plainPassword);
    try {
      const admin = await this.prisma.adminUser.create({
        data: { email, passwordHash, role: 'ADMIN', isActive: true },
        select: { id: true, email: true },
      });
      return admin;
    } catch (error: unknown) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2002') {
        throw new AdminBootstrapError('An administrator with that email already exists.');
      }
      throw error;
    }
  }
}
