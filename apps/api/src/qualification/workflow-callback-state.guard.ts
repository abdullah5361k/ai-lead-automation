import { ConflictException, Injectable } from '@nestjs/common';
import type { CanActivate, ExecutionContext } from '@nestjs/common';
import type { Request } from 'express';

// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class WorkflowCallbackStateGuard implements CanActivate {
  constructor(private readonly prisma: PrismaService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const request = context
      .switchToHttp()
      .getRequest<
        Request & { body?: { attemptNumber?: unknown }; params: { workflowRunId: string } }
      >();
    const attemptNumber = request.body?.attemptNumber;
    if (typeof attemptNumber !== 'number' || !Number.isInteger(attemptNumber)) return true;

    const workflow = await this.prisma.workflowRun.findUnique({
      where: { id: request.params.workflowRunId },
      select: { status: true, attemptCount: true },
    });
    if (workflow?.status === 'PENDING' && workflow.attemptCount === attemptNumber) {
      throw new ConflictException({
        code: 'CONFLICT',
        message: 'The workflow is pending a new attempt.',
        details: [],
      });
    }
    return true;
  }
}
