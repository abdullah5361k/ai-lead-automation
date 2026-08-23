import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import { N8nServiceAuthGuard } from '../common/service-auth/n8n-service-auth.guard';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { WorkflowFailureDto } from './dto/workflow-failure.dto';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { WorkflowResultDto } from './dto/workflow-result.dto';
import { WorkflowCallbackStateGuard } from './workflow-callback-state.guard';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { QualificationService } from './qualification.service';

@Controller('internal/workflows')
@UseGuards(N8nServiceAuthGuard, WorkflowCallbackStateGuard)
export class QualificationController {
  constructor(private readonly qualification: QualificationService) {}

  @Post(':workflowRunId/result')
  @HttpCode(HttpStatus.OK)
  async result(
    @Param('workflowRunId', new ParseUUIDPipe()) workflowRunId: string,
    @Body() result: WorkflowResultDto,
  ) {
    return this.qualification.acceptResult(workflowRunId, result);
  }

  @Post(':workflowRunId/failure')
  @HttpCode(HttpStatus.OK)
  async failure(
    @Param('workflowRunId', new ParseUUIDPipe()) workflowRunId: string,
    @Body() result: WorkflowFailureDto,
  ) {
    return this.qualification.acceptFailure(workflowRunId, result);
  }
}
