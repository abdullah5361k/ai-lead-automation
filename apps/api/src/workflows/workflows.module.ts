import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';

import { QualificationContextController } from '../internal/qualification-context.controller';
import { QualificationContextService } from '../internal/qualification-context.service';
import { WorkflowDispatcherService } from './workflow-dispatcher.service';
import { DownstreamCompletionService } from './downstream-completion.service';
import { DownstreamWorkflowService } from './downstream-workflow.service';
import { SystemClock } from '../leads/domain/clock';

@Module({
  imports: [ScheduleModule.forRoot()],
  controllers: [QualificationContextController],
  providers: [
    QualificationContextService,
    SystemClock,
    DownstreamCompletionService,
    DownstreamWorkflowService,
    WorkflowDispatcherService,
  ],
  exports: [DownstreamCompletionService, DownstreamWorkflowService, WorkflowDispatcherService],
})
export class WorkflowsModule {}
