'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';

import {
  AdminApiError,
  getLeadOperationsDetail,
  getReviewDetail,
  logout,
  submitReview,
  type ReviewDetail,
  type WorkflowSummary,
} from '../../../../lib/admin-api';
import {
  AdminShell,
  DetailItem,
  formatConfidence,
  humanize,
  InfoCard,
  PageHeader,
  StatusBadge,
  workflowLabel,
} from '../../../../components/admin-ui';

const DECISIONS = ['HOT', 'QUALIFIED', 'LOW_FIT'] as const;

function display(value: unknown): string {
  if (value === null || value === undefined || value === '') return '—';
  return String(value);
}

function flagClass(severity: unknown): string {
  if (severity === 'REVIEW_REQUIRED') return 'flag-review-required';
  if (severity === 'WARNING') return 'flag-warning';
  return 'flag-info';
}

export default function AdminReviewDetailPage() {
  const params = useParams<{ leadId: string }>();
  const router = useRouter();
  const [detail, setDetail] = useState<ReviewDetail | null>(null);
  const [workflows, setWorkflows] = useState<WorkflowSummary[]>([]);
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

  async function signOut() {
    await logout();
    router.replace('/admin/login');
  }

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
      <AdminShell onLogout={() => void signOut()}>
        <PageHeader title="Review unavailable" description={error} />
        <Link className="button button-secondary" href="/admin/reviews">
          Back to queue
        </Link>
      </AdminShell>
    );
  }
  if (!detail?.qualification) {
    return (
      <AdminShell onLogout={() => void signOut()}>
        <PageHeader title="Loading review…" />
      </AdminShell>
    );
  }

  const lead = detail.lead;
  const qualification = detail.qualification;
  const interpretation = qualification.aiInterpretation;
  const leadName = `${display(lead.firstName)} ${display(lead.lastName)}`;
  const interpretationRows: Array<[string, unknown]> = [
    ['Service match', interpretation.serviceMatch],
    ['Buying intent', interpretation.buyingIntent],
    ['Problem clarity', interpretation.problemClarity],
    ['Urgency', interpretation.urgency],
    ['Decision-maker signal', interpretation.decisionMakerSignal],
    ['Request summary', interpretation.requestSummary],
  ];

  return (
    <AdminShell onLogout={() => void signOut()}>
      <PageHeader
        eyebrow="Human review"
        title={display(lead.companyName)}
        description="Inspect the enquiry and automated assessment before choosing the next sales route."
        actions={
          <Link className="button button-secondary" href="/admin/reviews">
            Back to queue
          </Link>
        }
      />

      <div className="detail-layout">
        <InfoCard className="wide-card" title="Lead enquiry">
          <dl className="details-grid">
            <DetailItem label="Contact" value={leadName} />
            <DetailItem label="Email" value={display(lead.email)} />
            <DetailItem label="Company" value={display(lead.companyName)} />
            <DetailItem label="Website" value={display(lead.companyWebsite)} />
            <DetailItem label="Service" value={humanize(display(lead.requestedService))} />
            <DetailItem label="Industry" value={display(lead.industry)} />
            <DetailItem label="Budget" value={humanize(display(lead.budgetRange))} />
            <DetailItem label="Timeline" value={humanize(display(lead.timeline))} />
            <div className="detail-item full-width">
              <dt>Project description</dt>
              <dd className="description-box">{display(lead.projectDescription)}</dd>
            </div>
          </dl>
        </InfoCard>

        <InfoCard title="Automated assessment">
          <div className="metric-grid">
            <div className="metric-card">
              <span className="metric-label">Score</span>
              <strong>{qualification.totalScore} / 100</strong>
            </div>
            <div className="metric-card">
              <span className="metric-label">Automated tier</span>
              <strong>
                <StatusBadge value={qualification.automatedTier} />
              </strong>
            </div>
            <div className="metric-card">
              <span className="metric-label">AI confidence</span>
              <strong>{formatConfidence(qualification.confidence)}</strong>
            </div>
          </div>
        </InfoCard>

        <InfoCard title="AI interpretation">
          <div className="interpretation-grid">
            {interpretationRows.map(([label, value]) => (
              <div className="interpretation-item" key={label}>
                <span className="section-kicker">{label}</span>
                <strong>{display(value)}</strong>
              </div>
            ))}
          </div>
        </InfoCard>

        <InfoCard title="Review flags">
          {qualification.flags.length === 0 ? (
            <div className="admin-empty">No review flags were recorded.</div>
          ) : (
            <ul className="flags-list">
              {qualification.flags.map((flag) => (
                <li
                  className={`flag-row ${flagClass(flag.severity)}`}
                  key={String(flag.id ?? flag.description)}
                >
                  <StatusBadge
                    value={display(flag.severity)}
                    label={humanize(display(flag.severity))}
                  />
                  <div>
                    <strong>{humanize(display(flag.type))}</strong>
                    <p>{display(flag.description)}</p>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </InfoCard>

        <InfoCard className="wide-card" title="Qualification workflow">
          {workflows.length === 0 ? (
            <div className="admin-empty">No workflow runs are available.</div>
          ) : (
            <ul className="workflow-list">
              {workflows.map((workflow) => (
                <li key={workflow.id}>
                  <Link className="workflow-card" href={`/admin/workflows/${workflow.id}`}>
                    <div className="workflow-card-header">
                      <h3>{workflowLabel(workflow.workflowType)}</h3>
                      <StatusBadge value={workflow.status} />
                    </div>
                    <div className="workflow-card-meta">
                      <span>{workflow.workflowVersion}</span>
                      <span>Attempt {workflow.attemptCount}</span>
                    </div>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </InfoCard>

        <InfoCard className="wide-card" title="Human decision">
          <form className="decision-form" onSubmit={submit}>
            <fieldset className="decision-fieldset">
              <legend>Choose the final qualification tier</legend>
              <div className="decision-options">
                {DECISIONS.map((option) => (
                  <label className="decision-option" key={option}>
                    <input
                      type="radio"
                      name="decision"
                      value={option}
                      checked={decision === option}
                      onChange={() => setDecision(option)}
                    />
                    <span>{option === 'LOW_FIT' ? 'Low fit' : option}</span>
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="admin-form-label">
              Reason
              <textarea
                value={reason}
                onChange={(event) => setReason(event.target.value)}
                required
              />
            </label>
            {error ? (
              <p className="admin-alert" role="alert">
                {error}
              </p>
            ) : null}
            <div>
              <button className="button" type="submit" disabled={submitting}>
                {submitting ? 'Submitting…' : 'Submit decision'}
              </button>
            </div>
          </form>
        </InfoCard>
      </div>
    </AdminShell>
  );
}
