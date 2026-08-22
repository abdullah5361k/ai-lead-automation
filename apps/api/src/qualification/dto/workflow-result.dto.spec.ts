import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { AiQualificationPayloadDto } from './workflow-result.dto';

describe('AiQualificationPayloadDto', () => {
  const valid = {
    serviceMatch: 'HIGH',
    buyingIntent: 'HIGH',
    problemClarity: 'HIGH',
    urgency: 'MEDIUM',
    decisionMakerSignal: 'UNKNOWN',
    requestSummary: '  A bounded request  ',
    explicitBudgetText: null,
    explicitTimelineText: null,
    explicitServiceText: null,
    redFlags: ['POSSIBLE_SPAM', 'POSSIBLE_SPAM'],
    confidence: 0.7,
    aiModel: 'test-qualification-model',
    promptVersion: 'lead-qualification-v1',
  };

  it('trims validated strings and normalizes duplicate red flags', async () => {
    const dto = plainToInstance(AiQualificationPayloadDto, valid);
    expect(dto.requestSummary).toBe('A bounded request');
    expect(dto.redFlags).toEqual(['POSSIBLE_SPAM']);
    await expect(validate(dto)).resolves.toEqual([]);
  });

  it('rejects UNKNOWN outside decisionMakerSignal and invalid confidence', async () => {
    const dto = plainToInstance(AiQualificationPayloadDto, {
      ...valid,
      serviceMatch: 'UNKNOWN',
      confidence: 1.01,
    });
    const errors = await validate(dto);
    expect(errors.length).toBeGreaterThan(0);
  });
});
