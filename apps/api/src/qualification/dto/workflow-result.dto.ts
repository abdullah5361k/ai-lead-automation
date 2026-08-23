import { DecisionMakerSignal, SignalLevel } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  ArrayUnique,
  IsArray,
  IsEnum,
  IsInt,
  IsIn,
  IsNotEmpty,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Length,
  Min,
  Max,
} from 'class-validator';

import { ADVISORY_RED_FLAGS } from '../domain/qualification-types';

function trimString(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

function uniqueArray(value: unknown): unknown {
  return Array.isArray(value) ? [...new Set(value)] : value;
}

export class AiQualificationPayloadDto {
  @IsEnum(SignalLevel)
  serviceMatch!: SignalLevel;

  @IsEnum(SignalLevel)
  buyingIntent!: SignalLevel;

  @IsEnum(SignalLevel)
  problemClarity!: SignalLevel;

  @IsEnum(SignalLevel)
  urgency!: SignalLevel;

  @IsEnum(DecisionMakerSignal)
  decisionMakerSignal!: DecisionMakerSignal;

  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty()
  @Length(1, 1000)
  requestSummary!: string;

  @Transform(({ value }) => trimString(value))
  @IsOptional()
  @IsString()
  @Length(1, 500)
  explicitBudgetText!: string | null;

  @Transform(({ value }) => trimString(value))
  @IsOptional()
  @IsString()
  @Length(1, 500)
  explicitTimelineText!: string | null;

  @Transform(({ value }) => trimString(value))
  @IsOptional()
  @IsString()
  @Length(1, 500)
  explicitServiceText!: string | null;

  @Transform(({ value }) => uniqueArray(value))
  @IsArray()
  @ArrayUnique()
  @IsEnum(ADVISORY_RED_FLAGS, { each: true })
  redFlags!: (typeof ADVISORY_RED_FLAGS)[number][];

  @IsNumber()
  @Min(0)
  @Max(1)
  confidence!: number;
}

export class CrmSyncPayloadDto {
  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty()
  @Length(1, 255)
  hubspotContactId!: string;

  @Transform(({ value }) => (value === null ? null : trimString(value)))
  @IsOptional()
  @IsString()
  @Length(1, 255)
  hubspotCompanyId!: string | null;
}

export class FollowUpGeneratedPayloadDto {
  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty()
  @Length(1, 120)
  subject!: string;

  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty()
  @Length(1, 4000)
  body!: string;
}

export class SalesNotificationPayloadDto {
  @Transform(({ value }) => trimString(value))
  @IsIn(['SLACK'])
  provider!: 'SLACK';

  @Transform(({ value }) => (value === null ? null : trimString(value)))
  @IsOptional()
  @IsString()
  @Length(1, 255)
  messageId!: string | null;
}

export class WorkflowResultDto {
  @IsIn([
    'AI_QUALIFICATION_COMPLETED',
    'CRM_SYNC_COMPLETED',
    'FOLLOW_UP_GENERATED',
    'SALES_NOTIFICATION_COMPLETED',
  ])
  type!:
    | 'AI_QUALIFICATION_COMPLETED'
    | 'CRM_SYNC_COMPLETED'
    | 'FOLLOW_UP_GENERATED'
    | 'SALES_NOTIFICATION_COMPLETED';

  @IsString()
  @IsNotEmpty()
  @Length(1, 255)
  externalExecutionId!: string;

  @IsInt()
  @Min(1)
  attemptNumber!: number;

  @Transform(({ value }) => trimString(value))
  @IsOptional()
  @IsString()
  @Length(1, 255)
  aiModel?: string;

  @Transform(({ value }) => trimString(value))
  @IsOptional()
  @IsString()
  @Length(1, 255)
  promptVersion?: string;

  @IsObject()
  payload!: Record<string, unknown>;
}
