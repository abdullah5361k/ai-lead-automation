import { HealthController } from './health.controller';

describe('HealthController', () => {
  it('returns only the minimal process health status', () => {
    const controller = new HealthController();

    expect(controller.getHealth()).toEqual({ status: 'ok' });
  });
});
