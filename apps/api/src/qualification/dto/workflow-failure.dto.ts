import { Transform } from 'class-transformer';
import { IsBoolean, IsInt, IsNotEmpty, IsString, Length, Min } from 'class-validator';

import { sanitizeOperationalMessage } from '../../common/logging/operational';

function trimString(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

function sanitizeFailureMessage(value: unknown): unknown {
  const trimmed = trimString(value);
  return typeof trimmed === 'string' && [...trimmed].length > 500
    ? trimmed
    : sanitizeOperationalMessage(trimmed);
}

export class WorkflowFailureDto {
  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty()
  @Length(1, 255)
  externalExecutionId!: string;

  @IsInt()
  @Min(1)
  attemptNumber!: number;

  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty()
  @Length(1, 100)
  errorCode!: string;

  @Transform(({ value }) => sanitizeFailureMessage(value))
  @IsString()
  @IsNotEmpty()
  @Length(1, 500)
  message!: string;

  @IsBoolean()
  retryable!: boolean;
}
