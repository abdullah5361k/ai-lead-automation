import { createHash } from 'node:crypto';

export interface NormalizedLeadInput {
  email: string;
  phone?: string;
  companyDomain: string;
  projectDescriptionHash: string;
}

export function normalizeEmail(value: string): string {
  return value.trim().toLowerCase();
}

export function parseCompanyDomain(value: string): string {
  const trimmed = value.trim();
  const candidate = /^[a-z][a-z\d+.-]*:\/\//iu.test(trimmed) ? trimmed : `https://${trimmed}`;
  const parsed = new URL(candidate);

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('Company website must use HTTP or HTTPS.');
  }

  const hostname = parsed.hostname
    .toLowerCase()
    .replace(/\.+$/u, '')
    .replace(/^www\./u, '');
  if (!hostname) {
    throw new Error('Company website must include a hostname.');
  }

  return hostname;
}

export function canonicalizeProjectDescription(value: string): string {
  return value.normalize('NFKC').trim().replace(/\s+/gu, ' ').toLowerCase();
}

export function hashProjectDescription(value: string): string {
  return createHash('sha256').update(canonicalizeProjectDescription(value), 'utf8').digest('hex');
}

export function normalizeLeadInput(input: {
  email: string;
  phone?: string;
  companyWebsite: string;
  projectDescription: string;
}): NormalizedLeadInput {
  const phone = input.phone?.trim();

  return {
    email: normalizeEmail(input.email),
    phone: phone || undefined,
    companyDomain: parseCompanyDomain(input.companyWebsite),
    projectDescriptionHash: hashProjectDescription(input.projectDescription),
  };
}
