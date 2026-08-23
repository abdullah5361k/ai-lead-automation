import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { WorkflowsModule } from '../workflows/workflows.module';
import { AdminLeadsController } from './admin-leads.controller';
import { AdminReadService } from './admin-read.service';
import { AdminReviewService } from './admin-review.service';
import { AdminReviewsController } from './admin-reviews.controller';
import { AdminWorkflowOperationsService } from './admin-workflow-operations.service';
import { AdminWorkflowsController } from './admin-workflows.controller';

@Module({
  imports: [AuthModule, WorkflowsModule],
  controllers: [AdminLeadsController, AdminReviewsController, AdminWorkflowsController],
  providers: [AdminReadService, AdminReviewService, AdminWorkflowOperationsService],
})
export class AdminModule {}
