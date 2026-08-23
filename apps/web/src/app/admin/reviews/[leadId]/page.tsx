'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';

import {
  AdminApiError,
  getLeadOperationsDetail,
  getReviewDetail,
  submitReview,
  type ReviewDetail,
  type WorkflowDetail,
} from '../../../../lib/admin-api';

const DECISIONS = ['HOT', 'QUALIFIED', 'LOW_FIT'] as const;

export default function AdminReviewDetailPage() {
  const params = useParams<{ leadId: string }>();
  const router = useRouter();
  const [detail, setDetail] = useState<ReviewDetail | null>(null);
  const [workflows, setWorkflows] = useState<WorkflowDetail[]>([]);
  const [decision, setDecision] = useState<(typeof DECISIONS)[number]>('QUALIFIED');
  const [reason, setReason] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    void Promise.all([getReviewDetail(params.leadId), getLeadOperationsDetail(params.leadId)])
      .then(([reviewDetail, leadDetail]) => {
        setDetail(reviewDetail);
        setWorkflows(leadDetail.workflowRuns);
      })
      .catch((caught: unknown) => {
        if (caught instanceof AdminApiError && caught.status === 401) {
          router.replace('/admin/login');
          return;
        }
        setError(caught instanceof Error ? caught.message : 'Unable to load review.');
      });
  }, [params.leadId, router]);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!detail?.qualification) return;
    setError('');
    setSubmitting(true);
    try {
      await submitReview(params.leadId, detail.qualification.qualificationId, decision, reason);
      router.replace('/admin/reviews');
    } catch (caught) {
      if (caught instanceof AdminApiError && caught.status === 409) {
        setError('This review is no longer available. Refresh the review queue.');
      } else {
        setError(caught instanceof Error ? caught.message : 'Unable to submit review.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  if (error && !detail) {
    return (
      <main>
        <p role="alert">{error}</p>
        <Link href="/admin/reviews">Back to queue</Link>
      </main>
    );
  }
  if (!detail?.qualification) {
    return (
      <main>
        <p>Loading review…</p>
      </main>
    );
  }

  const lead = detail.lead;
  const interpretation = detail.qualification.aiInterpretation;

  return (
    <main>
      <p>
        <Link href="/admin/reviews">Back to queue</Link>
      </p>
      <h1>{String(lead.companyName ?? 'Lead review')}</h1>
      <p>{String(lead.projectDescription ?? '')}</p>
      <dl>
        <dt>Automated tier</dt>
        <dd>{detail.qualification.automatedTier}</dd>
        <dt>Score</dt>
        <dd>{detail.qualification.totalScore}</dd>
        <dt>Confidence</dt>
        <dd>{detail.qualification.confidence}</dd>
        <dt>Request summary</dt>
        <dd>{String(interpretation.requestSummary ?? '')}</dd>
      </dl>
      <h2>Workflows</h2>
      <ul>
        {workflows.map((workflow) => (
          <li key={workflow.workflowRunId}>
            <Link href={'/admin/workflows/' + workflow.workflowRunId}>
              {workflow.workflowType} — {workflow.status}
            </Link>
            <span>
              {' '}
              Attempts: {workflow.attemptCount}/{workflow.maxAttempts}
            </span>
          </li>
        ))}
      </ul>
      <h2>Flags</h2>
      <ul>
        {detail.qualification.flags.map((flag) => (
          <li key={String(flag.id ?? String(flag.type) + '-' + String(flag.description))}>
            {String(flag.type)} — {String(flag.severity)} — {String(flag.description)}
          </li>
        ))}
      </ul>
      <form onSubmit={submit}>
        <fieldset>
          <legend>Decision</legend>
          {DECISIONS.map((option) => (
            <label key={option}>
              <input
                type="radio"
                name="decision"
                value={option}
                checked={decision === option}
                onChange={() => setDecision(option)}
              />
              {option}
            </label>
          ))}
        </fieldset>
        <label>
          Reason
          <textarea value={reason} onChange={(event) => setReason(event.target.value)} required />
        </label>
        {error ? <p role="alert">{error}</p> : null}
        <button type="submit" disabled={submitting}>
          {submitting ? 'Submitting…' : 'Submit decision'}
        </button>
      </form>
    </main>
  );
}
