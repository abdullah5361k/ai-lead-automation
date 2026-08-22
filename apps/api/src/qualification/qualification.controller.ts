import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Inject,
  NotFoundException,
  Param,
  ParseUUIDPipe,
  Post,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { WorkflowResultDto } from './dto/workflow-result.dto';
import { QualificationService } from './qualification.service';

@Controller('internal/workflows')
export class QualificationController {
  constructor(
    @Inject(QualificationService) private readonly qualification: QualificationService,
    @Inject(ConfigService) private readonly config: ConfigService,
  ) {}

  @Post(':workflowRunId/result')
  @HttpCode(HttpStatus.OK)
  async result(
    @Param('workflowRunId', new ParseUUIDPipe()) workflowRunId: string,
    @Body() result: WorkflowResultDto,
  ) {
    if (this.config.get<string>('NODE_ENV') === 'production') {
      throw new NotFoundException();
    }
    return this.qualification.acceptResult(workflowRunId, result);
  }
}
