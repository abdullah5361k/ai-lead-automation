import { Module } from '@nestjs/common';

import { AuthModule } from '../auth/auth.module';
import { AdminLeadsController } from './admin-leads.controller';
import { AdminReadService } from './admin-read.service';
import { AdminReviewsController } from './admin-reviews.controller';
import { AdminReviewService } from './admin-review.service';
import { AdminWorkflowsController } from './admin-workflows.controller';

@Module({
  imports: [AuthModule],
  controllers: [AdminLeadsController, AdminReviewsController, AdminWorkflowsController],
  providers: [AdminReadService, AdminReviewService],
})
export class AdminModule {}
