import { AdminRateLimitService } from './admin-rate-limit.service';

describe('public rate-limit bucket lifecycle', () => {
  it('prunes expired buckets and caps retained keys', () => {
    const service = new AdminRateLimitService();

    for (let index = 0; index < 10_000; index += 1) {
      expect(service.consumePublicRequest('ip-' + index, 1, 100, 0)).toBe(true);
    }
    expect((service as unknown as { buckets: Map<string, unknown> }).buckets.size).toBe(10_000);
    expect(service.consumePublicRequest('ip-over-cap', 1, 100, 0)).toBe(true);
    expect((service as unknown as { buckets: Map<string, unknown> }).buckets.size).toBe(10_000);

    expect(service.consumePublicRequest('after-expiry', 1, 100, 101)).toBe(true);
    expect((service as unknown as { buckets: Map<string, unknown> }).buckets.size).toBe(1);
  });
});
