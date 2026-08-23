import type { WorkflowType } from '@prisma/client';

export const WORKFLOW_VERSIONS = {
  LEAD_QUALIFICATION: 'lead-qualification-v1',
  CRM_SYNC: 'crm-sync-v1',
  FOLLOW_UP_GENERATION: 'follow-up-generation-v1',
  SALES_NOTIFICATION: 'sales-notification-v1',
} as const satisfies Record<WorkflowType, string>;

export const DISPATCHABLE_WORKFLOW_TYPES = [
  'LEAD_QUALIFICATION',
  'CRM_SYNC',
  'FOLLOW_UP_GENERATION',
  'SALES_NOTIFICATION',
] as const;

export type DispatchableWorkflowType = (typeof DISPATCHABLE_WORKFLOW_TYPES)[number];

export function workflowIdempotencyKey(
  leadId: string,
  workflowType: WorkflowType,
  workflowVersion: string,
): string {
  return `lead:${leadId}:${workflowType}:${workflowVersion}`;
}
