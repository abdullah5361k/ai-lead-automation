import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';

import { AdminAuthGuard } from '../auth/admin-auth.guard';
import { AdminOriginGuard } from '../common/auth/admin-origin.guard';
import type { AdminRequest } from '../common/auth/admin-principal';
import { AdminRateLimitGuard } from '../common/rate-limit/admin-rate-limit.guard';
import { AdminReadService } from './admin-read.service';
import { AdminReviewService } from './admin-review.service';
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { ReviewDecisionDto } from './dto/review-decision.dto';

@Controller('api/admin/reviews')
@UseGuards(AdminAuthGuard, AdminRateLimitGuard)
export class AdminReviewsController {
  constructor(
    @Inject(AdminReadService) private readonly read: AdminReadService,
    @Inject(AdminReviewService) private readonly reviews: AdminReviewService,
  ) {}

  @Get()
  getQueue() {
    return this.read.getReviewQueue();
  }

  @Get(':leadId')
  getDetail(@Param('leadId', new ParseUUIDPipe()) leadId: string) {
    return this.read.getReviewDetail(leadId);
  }

  @Post(':leadId/decision')
  @HttpCode(HttpStatus.OK)
  @UseGuards(AdminOriginGuard)
  decide(
    @Param('leadId', new ParseUUIDPipe()) leadId: string,
    @Body() dto: ReviewDecisionDto,
    @Req() request: AdminRequest,
  ) {
    return this.reviews.decide(leadId, dto, request.admin!);
  }
}
