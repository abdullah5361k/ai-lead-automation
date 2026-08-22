import { Body, Controller, HttpCode, HttpStatus, Inject, Post, Res } from '@nestjs/common';
import type { Response } from 'express';

// The runtime import is required for Nest's reflected body metatype.
// eslint-disable-next-line @typescript-eslint/consistent-type-imports
import { CreateLeadDto } from './dto/create-lead.dto';
import { LeadsService } from './leads.service';

@Controller('api/leads')
export class LeadsController {
  constructor(@Inject(LeadsService) private readonly leadsService: LeadsService) {}

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async create(@Body() dto: CreateLeadDto, @Res({ passthrough: true }) response: Response) {
    const result = await this.leadsService.create(dto);
    if (result.duplicate) {
      response.status(HttpStatus.OK);
    }

    return result;
  }
}
