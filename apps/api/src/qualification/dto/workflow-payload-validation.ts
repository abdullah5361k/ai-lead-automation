import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { HttpException, HttpStatus } from '@nestjs/common';

import {
  AiQualificationPayloadDto,
  CrmSyncPayloadDto,
  FollowUpGeneratedPayloadDto,
  SalesNotificationPayloadDto,
} from './workflow-result.dto';

function invalidPayload(): never {
  throw new HttpException(
    {
      code: 'INVALID_WORKFLOW_RESULT',
      message: 'The workflow result payload is invalid.',
      details: [],
    },
    HttpStatus.BAD_REQUEST,
  );
}

function validatePayload<T extends object>(payload: unknown, type: new () => T): T {
  if (payload === null || typeof payload !== 'object' || Array.isArray(payload)) {
    return invalidPayload();
  }

  const instance = plainToInstance(type, payload);
  if (
    validateSync(instance, {
      whitelist: true,
      forbidNonWhitelisted: true,
      forbidUnknownValues: true,
    }).length > 0
  ) {
    return invalidPayload();
  }
  return instance;
}

export function validateAiQualificationPayload(payload: unknown): AiQualificationPayloadDto {
  return validatePayload(payload, AiQualificationPayloadDto);
}

export function validateCrmSyncPayload(payload: unknown): CrmSyncPayloadDto {
  return validatePayload(payload, CrmSyncPayloadDto);
}

export function validateFollowUpGeneratedPayload(payload: unknown): FollowUpGeneratedPayloadDto {
  return validatePayload(payload, FollowUpGeneratedPayloadDto);
}

export function validateSalesNotificationPayload(payload: unknown): SalesNotificationPayloadDto {
  return validatePayload(payload, SalesNotificationPayloadDto);
}
