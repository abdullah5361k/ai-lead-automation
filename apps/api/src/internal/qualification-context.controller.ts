import { Controller, Get, Inject, Param, ParseUUIDPipe, UseGuards } from '@nestjs/common';

import { N8nServiceAuthGuard } from '../common/service-auth/n8n-service-auth.guard';
import { QualificationContextService } from './qualification-context.service';

@Controller('internal/leads')
@UseGuards(N8nServiceAuthGuard)
export class QualificationContextController {
  constructor(
    @Inject(QualificationContextService) private readonly context: QualificationContextService,
  ) {}

  @Get(':leadId/qualification-context')
  get(@Param('leadId', new ParseUUIDPipe()) leadId: string) {
    return this.context.get(leadId);
  }

  @Get(':leadId/crm-context')
  getCrm(@Param('leadId', new ParseUUIDPipe()) leadId: string) {
    return this.context.getCrm(leadId);
  }

  @Get(':leadId/follow-up-context')
  getFollowUp(@Param('leadId', new ParseUUIDPipe()) leadId: string) {
    return this.context.getFollowUp(leadId);
  }

  @Get(':leadId/notification-context')
  getNotification(@Param('leadId', new ParseUUIDPipe()) leadId: string) {
    return this.context.getNotification(leadId);
  }
}
