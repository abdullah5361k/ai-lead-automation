import { AdminRateLimitService } from './admin-rate-limit.service';

describe('AdminRateLimitService', () => {
  it('counts failed logins, clears successful login state, and prunes expired keys', () => {
    const service = new AdminRateLimitService();
    const key = '127.0.0.1:admin@example.com';

    expect(service.isLoginBlocked(key, 2, 900_000, 0)).toBe(false);
    service.recordLoginFailure(key, 900_000, 0);
    service.recordLoginFailure(key, 900_000, 0);
    expect(service.isLoginBlocked(key, 2, 900_000, 1)).toBe(true);
    service.clearLogin(key);
    expect(service.isLoginBlocked(key, 2, 900_000, 1)).toBe(false);
    service.recordLoginFailure(key, 900_000, 0);
    expect(service.isLoginBlocked(key, 2, 900_000, 900_001)).toBe(false);
  });

  it('enforces authenticated admin request limits', () => {
    const service = new AdminRateLimitService();
    expect(service.consumeAdminRequest('admin:ip', 1, 60_000, 0)).toBe(true);
    expect(service.consumeAdminRequest('admin:ip', 1, 60_000, 1)).toBe(false);
    expect(service.consumeAdminRequest('admin:ip', 1, 60_000, 60_000)).toBe(true);
  });
});
