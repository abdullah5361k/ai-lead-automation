import { requestCorrelationMiddleware } from './request-correlation';

function response() {
  return {
    setHeader: jest.fn(),
  };
}

describe('requestCorrelationMiddleware', () => {
  it('reuses valid browser IDs and replaces invalid optional IDs', () => {
    const validResponse = response();
    const validRequest = {
      path: '/api/leads',
      header: jest.fn().mockReturnValue('browser-request-1'),
    };
    requestCorrelationMiddleware(validRequest as never, validResponse as never, jest.fn());
    expect(validResponse.setHeader).toHaveBeenCalledWith('X-Request-Id', 'browser-request-1');
    expect((validRequest as { requestId?: string }).requestId).toBe('browser-request-1');

    const invalidResponse = response();
    const invalidRequest = {
      path: '/api/leads',
      header: jest.fn().mockReturnValue('not valid'),
    };
    requestCorrelationMiddleware(invalidRequest as never, invalidResponse as never, jest.fn());
    expect(invalidResponse.setHeader).toHaveBeenCalledWith(
      'X-Request-Id',
      expect.stringMatching(/^[0-9a-f-]{36}$/i),
    );
  });

  it('reuses an authenticated internal request ID even when it is not browser token-shaped', () => {
    const output = response();
    const input = {
      path: '/internal/workflows/run/result',
      header: jest.fn().mockReturnValue('signed n8n correlation value'),
    };
    requestCorrelationMiddleware(input as never, output as never, jest.fn());
    expect(output.setHeader).toHaveBeenCalledWith('X-Request-Id', 'signed n8n correlation value');
  });
});
