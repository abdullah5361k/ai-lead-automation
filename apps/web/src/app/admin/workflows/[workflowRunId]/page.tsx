'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';

import {
  AdminApiError,
  getWorkflowDetail,
  logout,
  retryWorkflow,
  type WorkflowDetail,
} from '../../../../lib/admin-api';
import {
  AdminShell,
  DetailItem,
  InfoCard,
  PageHeader,
  StatusBadge,
  WarningCallout,
  workflowLabel,
} from '../../../../components/admin-ui';

function display(value: string | null | undefined): string {
  return value || '—';
}

export default function AdminWorkflowDetailPage() {
  const params = useParams<{ workflowRunId: string }>();
  const router = useRouter();
  const [workflow, setWorkflow] = useState<WorkflowDetail | null>(null);
  const [error, setError] = useState('');
  const [retrying, setRetrying] = useState(false);

  const load = useCallback(async () => {
    try {
      setWorkflow(await getWorkflowDetail(params.workflowRunId));
      setError('');
    } catch (caught) {
      if (caught instanceof AdminApiError && caught.status === 401) {
        router.replace('/admin/login');
        return;
      }
      setError(caught instanceof Error ? caught.message : 'Unable to load workflow.');
    }
  }, [params.workflowRunId, router]);

  useEffect(() => {
    void load();
  }, [load]);

  async function signOut() {
    await logout();
    router.replace('/admin/login');
  }

  async function retry() {
    setRetrying(true);
    setError('');
    try {
      await retryWorkflow(params.workflowRunId);
      await load();
    } catch (caught) {
      if (caught instanceof AdminApiError && caught.status === 409) {
        setError('The workflow state changed. Refresh before trying again.');
      } else {
        setError(caught instanceof Error ? caught.message : 'Unable to retry workflow.');
      }
    } finally {
      setRetrying(false);
    }
  }

  if (error && !workflow) {
    return (
      <AdminShell onLogout={() => void signOut()}>
        <PageHeader title="Workflow unavailable" description={error} />
        <Link className="button button-secondary" href="/admin/reviews">
          Back to queue
        </Link>
      </AdminShell>
    );
  }
  if (!workflow) {
    return (
      <AdminShell onLogout={() => void signOut()}>
        <PageHeader title="Loading workflow…" />
      </AdminShell>
    );
  }

  const ambiguousSlack =
    workflow.workflowType === 'SALES_NOTIFICATION' &&
    workflow.retryBlockedReason === 'AMBIGUOUS_DELIVERY';
  const staleCrm =
    workflow.workflowType === 'CRM_SYNC' &&
    workflow.retryBlockedReason === 'STALE_EXTERNAL_EXECUTION';

  return (
    <AdminShell onLogout={() => void signOut()}>
      <PageHeader
        eyebrow={workflow.workflowVersion}
        title={workflowLabel(workflow.workflowType)}
        description="Operational view of one durable workflow run."
        actions={
          <Link className="button button-secondary" href="/admin/reviews">
            Back to queue
          </Link>
        }
      />

      {ambiguousSlack ? (
        <WarningCallout title="Delivery status is uncertain">
          <p>Slack may already have accepted this notification.</p>
          <p>To prevent a duplicate sales notification, normal retry has been disabled.</p>
        </WarningCallout>
      ) : null}
      {staleCrm ? (
        <WarningCallout title="Previous execution may still be active">
          <p>The earlier CRM workflow did not reach a confirmed terminal state.</p>
          <p>
            Starting another synchronization could create duplicate CRM operations, so normal retry
            is disabled.
          </p>
        </WarningCallout>
      ) : null}

      <section className="workflow-hero">
        <div>
          <h2>{workflow.workflowVersion}</h2>
          <p>Workflow run {workflow.workflowRunId}</p>
        </div>
        <StatusBadge value={workflow.status} />
      </section>

      <div className="workflow-stat-grid">
        <div className="metric-card">
          <span className="metric-label">Status</span>
          <strong>
            <StatusBadge value={workflow.status} />
          </strong>
        </div>
        <div className="metric-card">
          <span className="metric-label">Attempt</span>
          <strong>
            {workflow.attemptCount} of {workflow.maxAttempts}
          </strong>
        </div>
        <div className="metric-card">
          <span className="metric-label">Retry</span>
          <strong>{workflow.retryEligible ? 'Available' : 'Not available'}</strong>
        </div>
      </div>

      {workflow.lastErrorCode || workflow.lastErrorMessage ? (
        <InfoCard title="Failure details">
          <dl className="details-grid">
            <DetailItem label="Error code" value={display(workflow.lastErrorCode)} />
            <DetailItem label="Error message" value={display(workflow.lastErrorMessage)} />
            {!workflow.retryEligible ? (
              <DetailItem label="Retry decision" value={display(workflow.retryBlockedReason)} />
            ) : null}
          </dl>
        </InfoCard>
      ) : null}

      {error ? (
        <p className="admin-alert" role="alert">
          {error}
        </p>
      ) : null}

      {workflow.retryEligible ? (
        <InfoCard title="Recovery action">
          <p className="card-supporting-text">
            This technical failure is eligible for a safe retry using the same logical workflow run.
          </p>
          <button className="button" type="button" onClick={() => void retry()} disabled={retrying}>
            {retrying ? 'Retrying…' : 'Retry workflow'}
          </button>
        </InfoCard>
      ) : null}

      <InfoCard className="technical-details" title="Technical details">
        <dl className="details-grid">
          <DetailItem label="Workflow type" value={workflow.workflowType} />
          <DetailItem label="Workflow version" value={workflow.workflowVersion} />
          <DetailItem label="Lead ID" value={workflow.leadId} />
          <DetailItem label="Created" value={new Date(workflow.createdAt).toLocaleString()} />
        </dl>
      </InfoCard>
    </AdminShell>
  );
}
