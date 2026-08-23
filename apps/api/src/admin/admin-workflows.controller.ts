import {
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';

import { AdminAuthGuard } from '../auth/admin-auth.guard';
import { AdminOriginGuard } from '../common/auth/admin-origin.guard';
import type { AdminRequest } from '../common/auth/admin-principal';
import { AdminRateLimitGuard } from '../common/rate-limit/admin-rate-limit.guard';
import { AdminWorkflowOperationsService } from './admin-workflow-operations.service';

@Controller('api/admin/workflows')
@UseGuards(AdminAuthGuard, AdminRateLimitGuard)
export class AdminWorkflowsController {
  constructor(
    @Inject(AdminWorkflowOperationsService)
    private readonly operations: AdminWorkflowOperationsService,
  ) {}

  @Get(':workflowRunId')
  getDetail(@Param('workflowRunId', new ParseUUIDPipe()) workflowRunId: string) {
    return this.operations.getDetail(workflowRunId);
  }

  @Post(':workflowRunId/retry')
  @HttpCode(HttpStatus.ACCEPTED)
  @UseGuards(AdminOriginGuard)
  retry(
    @Param('workflowRunId', new ParseUUIDPipe()) workflowRunId: string,
    @Req() request: AdminRequest,
  ) {
    return this.operations.retry(
      workflowRunId,
      (request as AdminRequest & { requestId?: string }).requestId,
    );
  }
}
