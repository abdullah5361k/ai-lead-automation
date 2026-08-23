import type { Response } from 'express';

import { ReadinessController } from './readiness.controller';

describe('ReadinessController', () => {
  it('reports database readiness without provider checks', async () => {
    const controller = new ReadinessController({
      $queryRaw: jest.fn().mockResolvedValue([{ '?column?': 1 }]),
    } as never);
    const response = { status: jest.fn().mockReturnThis() };
    await expect(controller.getReady(response as unknown as Response)).resolves.toEqual({
      status: 'ready',
      database: 'up',
    });
    expect(response.status).not.toHaveBeenCalled();
  });

  it('returns the sanitized 503 response when PostgreSQL is unavailable', async () => {
    const controller = new ReadinessController({
      $queryRaw: jest.fn().mockRejectedValue(new Error('password=secret stack\n at db.js:1')),
    } as never);
    const response = { status: jest.fn().mockReturnThis() };
    await expect(controller.getReady(response as unknown as Response)).resolves.toEqual({
      status: 'not_ready',
      database: 'down',
    });
    expect(response.status).toHaveBeenCalledWith(503);
  });
});
