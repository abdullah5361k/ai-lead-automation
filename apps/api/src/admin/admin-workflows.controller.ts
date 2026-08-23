import { Controller, Get, Inject, Param, ParseUUIDPipe, UseGuards } from '@nestjs/common';

import { AdminAuthGuard } from '../auth/admin-auth.guard';
import { AdminRateLimitGuard } from '../common/rate-limit/admin-rate-limit.guard';
import { AdminReadService } from './admin-read.service';

@Controller('api/admin/workflows')
@UseGuards(AdminAuthGuard, AdminRateLimitGuard)
export class AdminWorkflowsController {
  constructor(@Inject(AdminReadService) private readonly read: AdminReadService) {}

  @Get(':workflowRunId')
  getDetail(@Param('workflowRunId', new ParseUUIDPipe()) workflowRunId: string) {
    return this.read.getWorkflowDetail(workflowRunId);
  }
}
