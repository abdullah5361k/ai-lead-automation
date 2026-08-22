import { Module } from '@nestjs/common';

import { LeadsController } from './leads.controller';
import { LeadsService } from './leads.service';
import { SystemClock } from './domain/clock';
import { IsCompanyWebsiteConstraint } from './validation/company-website.validator';

@Module({
  controllers: [LeadsController],
  providers: [LeadsService, SystemClock, IsCompanyWebsiteConstraint],
})
export class LeadsModule {}
