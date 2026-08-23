import { getReviewQueue, logout, submitReview } from './admin-api';

describe('admin API client', () => {
  it('uses credentialed requests without handling a token in the browser', async () => {
    const originalFetch = global.fetch;
    const fetchMock = jest.fn().mockResolvedValue({
      status: 200,
      ok: true,
      json: async () => ({ items: [] }),
    });
    Object.defineProperty(global, 'fetch', { configurable: true, value: fetchMock });

    await expect(getReviewQueue()).resolves.toEqual({ items: [] });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/admin/reviews'),
      expect.objectContaining({ credentials: 'include' }),
    );
    expect(String(getReviewQueue)).not.toContain('localStorage');
    Object.defineProperty(global, 'fetch', { configurable: true, value: originalFetch });
  });

  it('sends the qualification identity and decision fields with a credentialed review request', async () => {
    const originalFetch = global.fetch;
    const fetchMock = jest.fn().mockResolvedValue({
      status: 200,
      ok: true,
      json: async () => ({ leadId: 'lead-id', qualificationTier: 'HOT' }),
    });
    Object.defineProperty(global, 'fetch', { configurable: true, value: fetchMock });

    await submitReview('lead/id', 'qualification-id', 'HOT', 'Ready for sales.');

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/admin/reviews/lead%2Fid/decision'),
      expect.objectContaining({
        credentials: 'include',
        body: JSON.stringify({
          qualificationId: 'qualification-id',
          decision: 'HOT',
          reason: 'Ready for sales.',
        }),
      }),
    );
    Object.defineProperty(global, 'fetch', { configurable: true, value: originalFetch });
  });

  it('logs out through the cookie-backed endpoint without receiving a token', async () => {
    const originalFetch = global.fetch;
    const fetchMock = jest.fn().mockResolvedValue({ status: 204, ok: true });
    Object.defineProperty(global, 'fetch', { configurable: true, value: fetchMock });

    await expect(logout()).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/auth/logout'),
      expect.objectContaining({ method: 'POST', credentials: 'include' }),
    );
    Object.defineProperty(global, 'fetch', { configurable: true, value: originalFetch });
  });
});
