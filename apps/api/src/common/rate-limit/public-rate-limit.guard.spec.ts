import { PublicRateLimitGuard } from './public-rate-limit.guard';
import { AdminRateLimitService } from './admin-rate-limit.service';

function context(path: string, method: string, ip: string) {
  return {
    switchToHttp: () => ({
      getRequest: () => ({ path, method, socket: { remoteAddress: ip } }),
    }),
  } as never;
}

describe('PublicRateLimitGuard', () => {
  it('checks the lead-specific bucket before the general bucket', () => {
    const limiter = new AdminRateLimitService();
    const config = {
      getOrThrow: (key: string) =>
        ({
          PUBLIC_LEAD_RATE_LIMIT_MAX: 5,
          PUBLIC_LEAD_RATE_LIMIT_WINDOW_MS: 600_000,
          PUBLIC_API_RATE_LIMIT_MAX: 60,
          PUBLIC_API_RATE_LIMIT_WINDOW_MS: 60_000,
        })[key],
    } as never;
    const guard = new PublicRateLimitGuard(config, limiter);

    for (let index = 0; index < 5; index += 1) {
      expect(guard.canActivate(context('/api/leads', 'POST', '10.0.0.1'))).toBe(true);
    }
    expect(() => guard.canActivate(context('/api/leads', 'POST', '10.0.0.1'))).toThrow();
    expect(guard.canActivate(context('/api/leads', 'POST', '10.0.0.2'))).toBe(true);
  });

  it('allows the general public limit while excluding admin, internal, and readiness routes', () => {
    const limiter = new AdminRateLimitService();
    const config = {
      getOrThrow: (key: string) =>
        ({
          PUBLIC_LEAD_RATE_LIMIT_MAX: 5,
          PUBLIC_LEAD_RATE_LIMIT_WINDOW_MS: 600_000,
          PUBLIC_API_RATE_LIMIT_MAX: 60,
          PUBLIC_API_RATE_LIMIT_WINDOW_MS: 60_000,
        })[key],
    } as never;
    const guard = new PublicRateLimitGuard(config, limiter);
    for (let index = 0; index < 60; index += 1) {
      expect(guard.canActivate(context('/api/public', 'GET', '10.0.0.3'))).toBe(true);
    }
    expect(() => guard.canActivate(context('/api/public', 'GET', '10.0.0.3'))).toThrow();
    expect(guard.canActivate(context('/api/admin/reviews', 'GET', '10.0.0.3'))).toBe(true);
    expect(guard.canActivate(context('/internal/foo', 'GET', '10.0.0.3'))).toBe(true);
    expect(guard.canActivate(context('/ready', 'GET', '10.0.0.3'))).toBe(true);
  });
});
