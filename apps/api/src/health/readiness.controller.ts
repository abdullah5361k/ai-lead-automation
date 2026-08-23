import { Controller, Get, HttpStatus, Res } from '@nestjs/common';
import type { Response } from 'express';
import { Logger } from '@nestjs/common';

// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { PrismaService } from '../prisma/prisma.service';
import { logOperationalEvent, sanitizeOperationalMessage } from '../common/logging/operational';

@Controller()
export class ReadinessController {
  private readonly logger = new Logger(ReadinessController.name);

  constructor(private readonly prisma: PrismaService) {}

  @Get('ready')
  async getReady(@Res({ passthrough: true }) response: Response) {
    try {
      await this.prisma.$queryRaw`SELECT 1`;
      return { status: 'ready' as const, database: 'up' as const };
    } catch (error: unknown) {
      logOperationalEvent(this.logger, 'readiness_database_failure', {
        errorMessage: sanitizeOperationalMessage(error),
      });
      response.status(HttpStatus.SERVICE_UNAVAILABLE);
      return { status: 'not_ready' as const, database: 'down' as const };
    }
  }
}
