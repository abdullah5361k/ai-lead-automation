import { BudgetRange, CompanySize, RequestedService, Timeline } from '@prisma/client';
import { IsEmail, IsEnum, IsOptional, IsString, Length, Validate } from 'class-validator';

import { Transform } from 'class-transformer';

import { IsCompanyWebsiteConstraint } from '../validation/company-website.validator';

export class CreateLeadDto {
  @IsString()
  @Length(1, 100)
  firstName!: string;

  @IsString()
  @Length(1, 100)
  lastName!: string;

  @Transform(({ value }) => (typeof value === 'string' ? value.trim() : value))
  @IsString()
  @Length(1, 254)
  @IsEmail()
  email!: string;

  @IsOptional()
  @IsString()
  @Length(0, 50)
  phone?: string;

  @IsString()
  @Length(1, 200)
  companyName!: string;

  @IsString()
  @Length(1, 500)
  @Validate(IsCompanyWebsiteConstraint)
  companyWebsite!: string;

  @IsString()
  @Length(1, 100)
  industry!: string;

  @IsEnum(CompanySize)
  companySize!: CompanySize;

  @IsEnum(RequestedService)
  requestedService!: RequestedService;

  @IsEnum(BudgetRange)
  budgetRange!: BudgetRange;

  @IsEnum(Timeline)
  timeline!: Timeline;

  @IsString()
  @Length(30, 5000)
  projectDescription!: string;
}
