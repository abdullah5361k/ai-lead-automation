'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';

import {
  AdminApiError,
  getWorkflowDetail,
  retryWorkflow,
  type WorkflowDetail,
} from '../../../../lib/admin-api';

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
      <main>
        <p role="alert">{error}</p>
        <Link href="/admin/reviews">Back to queue</Link>
      </main>
    );
  }
  if (!workflow)
    return (
      <main>
        <p>Loading workflow…</p>
      </main>
    );

  const ambiguousSlack =
    workflow.workflowType === 'SALES_NOTIFICATION' &&
    workflow.retryBlockedReason === 'AMBIGUOUS_DELIVERY';
  const staleCrm =
    workflow.workflowType === 'CRM_SYNC' &&
    workflow.retryBlockedReason === 'STALE_EXTERNAL_EXECUTION';

  return (
    <main>
      <p>
        <Link href="/admin/reviews">Back to queue</Link>
      </p>
      <h1>Workflow detail</h1>
      <dl>
        <dt>Type</dt>
        <dd>{workflow.workflowType}</dd>
        <dt>Version</dt>
        <dd>{workflow.workflowVersion}</dd>
        <dt>Status</dt>
        <dd>{workflow.status}</dd>
        <dt>Attempts</dt>
        <dd>
          {workflow.attemptCount} / {workflow.maxAttempts}
        </dd>
        <dt>Failure code</dt>
        <dd>{workflow.lastErrorCode ?? '—'}</dd>
        <dt>Failure message</dt>
        <dd>{workflow.lastErrorMessage ?? '—'}</dd>
        <dt>Retry eligible</dt>
        <dd>{workflow.retryEligible ? 'Yes' : 'No'}</dd>
        {!workflow.retryEligible ? (
          <>
            <dt>Retry blocked reason</dt>
            <dd>{workflow.retryBlockedReason ?? '—'}</dd>
          </>
        ) : null}
      </dl>
      {ambiguousSlack ? (
        <p role="alert">
          Slack may already have accepted this notification. Normal retry is disabled.
        </p>
      ) : null}
      {staleCrm ? (
        <p role="alert">The prior CRM execution may still be running. Normal retry is disabled.</p>
      ) : null}
      {error ? <p role="alert">{error}</p> : null}
      {workflow.retryEligible ? (
        <button type="button" onClick={() => void retry()} disabled={retrying}>
          {retrying ? 'Retrying…' : 'Retry workflow'}
        </button>
      ) : null}
    </main>
  );
}
