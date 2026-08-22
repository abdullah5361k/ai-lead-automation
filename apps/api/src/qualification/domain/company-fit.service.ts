import { Injectable } from '@nestjs/common';
import type { CompanySize, RequestedService } from '@prisma/client';
import type { ValidatedAiInterpretation } from './qualification-types';

export const PERSONAL_EMAIL_DOMAINS = new Set([
  'gmail.com',
  'googlemail.com',
  'outlook.com',
  'hotmail.com',
  'live.com',
  'yahoo.com',
  'icloud.com',
  'proton.me',
  'protonmail.com',
]);

export interface CompanyFitContext {
  confirmedNonSales: boolean;
  confirmedSpam: boolean;
  unclearBusinessContext: boolean;
  unsupportedService: boolean;
}

export interface CompanyFitLead {
  email: string;
  companyDomain: string;
  companySize: CompanySize;
  requestedService: RequestedService;
}

function emailDomain(email: string): string {
  return email.slice(email.lastIndexOf('@') + 1).toLowerCase();
}

@Injectable()
export class CompanyFitService {
  calculate(
    lead: CompanyFitLead,
    interpretation: ValidatedAiInterpretation,
    context: CompanyFitContext,
  ): number {
    const domain = emailDomain(lead.email);
    const personalEmail = PERSONAL_EMAIL_DOMAINS.has(domain);
    const commercialRequest =
      (interpretation.serviceMatch === 'HIGH' || interpretation.serviceMatch === 'MEDIUM') &&
      !context.confirmedNonSales &&
      !context.confirmedSpam;

    if (context.confirmedNonSales || context.confirmedSpam || context.unsupportedService) {
      return 0;
    }

    if (context.unclearBusinessContext || interpretation.serviceMatch === 'LOW') {
      return 2;
    }

    if (!commercialRequest) {
      return 2;
    }

    if (personalEmail) {
      return 5;
    }

    if (lead.companyDomain && domain === lead.companyDomain.toLowerCase()) {
      return 10;
    }

    if (lead.companyDomain) {
      return 8;
    }

    return 2;
  }
}
