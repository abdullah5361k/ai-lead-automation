import { Module } from '@nestjs/common';
import { ScheduleModule } from '@nestjs/schedule';

import { QualificationContextController } from '../internal/qualification-context.controller';
import { QualificationContextService } from '../internal/qualification-context.service';
import { WorkflowDispatcherService } from './workflow-dispatcher.service';

@Module({
  imports: [ScheduleModule.forRoot()],
  controllers: [QualificationContextController],
  providers: [QualificationContextService, WorkflowDispatcherService],
  exports: [WorkflowDispatcherService],
})
export class WorkflowsModule {}
