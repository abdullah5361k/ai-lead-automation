import {
  canonicalizeProjectDescription,
  hashProjectDescription,
  normalizeEmail,
  parseCompanyDomain,
} from './lead-normalization';

describe('lead normalization', () => {
  it('normalizes email', () => {
    expect(normalizeEmail('  SALES@Example.COM ')).toBe('sales@example.com');
  });

  it('canonicalizes company domains from HTTP URLs and bare domains', () => {
    expect(parseCompanyDomain('  HTTPS://WWW.Example.COM/path?q=1#section.  ')).toBe('example.com');
    expect(parseCompanyDomain('example.com')).toBe('example.com');
  });

  it('rejects non-HTTP company URLs', () => {
    expect(() => parseCompanyDomain('ftp://example.com')).toThrow();
  });

  it('uses NFKC, Unicode whitespace, lowercase, and SHA-256', () => {
    expect(canonicalizeProjectDescription('  \uFF21PI\u00A0\n\tIntegration  ')).toBe(
      'api integration',
    );
    expect(hashProjectDescription('API   Integration')).toBe(
      'a059012c84767fdd104e3dd498caed6c47fb7b5b3d8d5a48c0b55d5f1856f038',
    );
  });
});
