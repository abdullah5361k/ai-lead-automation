import { createHash } from 'node:crypto';

export interface CrmBusinessResult {
  hubspotContactId: string;
  hubspotCompanyId: string | null;
}

export function createCrmFingerprint(result: CrmBusinessResult): string {
  const canonical = JSON.stringify({
    hubspotCompanyId: result.hubspotCompanyId,
    hubspotContactId: result.hubspotContactId,
  });
  return createHash('sha256').update(canonical, 'utf8').digest('hex');
}
