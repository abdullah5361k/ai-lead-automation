import { Module } from '@nestjs/common';
import { SystemClock } from '../leads/domain/clock';
import { CompanyFitService } from './domain/company-fit.service';
import { ContradictionService } from './domain/contradiction.service';
import { QualificationEvaluationService } from './domain/qualification-evaluation.service';
import { QualificationScoringService } from './domain/qualification-scoring.service';
import { QualificationController } from './qualification.controller';
import { QualificationService } from './qualification.service';
import { CrmSyncService } from '../crm/crm-sync.service';
import { WorkflowsModule } from '../workflows/workflows.module';
import { WorkflowCallbackStateGuard } from './workflow-callback-state.guard';

@Module({
  imports: [WorkflowsModule],
  controllers: [QualificationController],
  providers: [
    SystemClock,
    CompanyFitService,
    ContradictionService,
    QualificationEvaluationService,
    QualificationScoringService,
    CrmSyncService,
    QualificationService,
    WorkflowCallbackStateGuard,
  ],
})
export class QualificationModule {}
