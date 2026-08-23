import { Controller, Get, Inject, Param, ParseUUIDPipe, UseGuards } from '@nestjs/common';

import { AdminAuthGuard } from '../auth/admin-auth.guard';
import { AdminRateLimitGuard } from '../common/rate-limit/admin-rate-limit.guard';
import { AdminReadService } from './admin-read.service';

@Controller('api/admin/leads')
@UseGuards(AdminAuthGuard, AdminRateLimitGuard)
export class AdminLeadsController {
  constructor(@Inject(AdminReadService) private readonly read: AdminReadService) {}

  @Get(':leadId')
  getDetail(@Param('leadId', new ParseUUIDPipe()) leadId: string) {
    return this.read.getLeadDetail(leadId);
  }
}
