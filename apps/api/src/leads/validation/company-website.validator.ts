import { ValidatorConstraint, type ValidatorConstraintInterface } from 'class-validator';

import { parseCompanyDomain } from '../domain/lead-normalization';

@ValidatorConstraint({ name: 'companyWebsite', async: false })
export class IsCompanyWebsiteConstraint implements ValidatorConstraintInterface {
  validate(value: unknown): boolean {
    if (typeof value !== 'string') {
      return false;
    }

    try {
      parseCompanyDomain(value);
      return true;
    } catch {
      return false;
    }
  }

  defaultMessage(): string {
    return 'companyWebsite must be a parseable HTTP/HTTPS company URL or domain.';
  }
}
