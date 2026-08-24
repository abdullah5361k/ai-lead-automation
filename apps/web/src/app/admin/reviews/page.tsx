'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useCallback, useEffect, useState } from 'react';

import {
  AdminApiError,
  getReviewQueue,
  logout,
  type ReviewQueueItem,
} from '../../../lib/admin-api';
import {
  AdminShell,
  formatConfidence,
  humanize,
  PageHeader,
  StatusBadge,
} from '../../../components/admin-ui';

function reviewReason(item: ReviewQueueItem): string {
  const requiredFlag = item.flags.find((flag) => flag.severity === 'REVIEW_REQUIRED');
  const firstFlag = requiredFlag ?? item.flags[0];
  return firstFlag?.description ?? 'Additional human verification is required.';
}

export default function AdminReviewsPage() {
  const router = useRouter();
  const [items, setItems] = useState<ReviewQueueItem[]>([]);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    try {
      const result = await getReviewQueue();
      setItems(result.items);
      setError('');
    } catch (caught) {
      if (caught instanceof AdminApiError && caught.status === 401) {
        router.replace('/admin/login');
        return;
      }
      setError(caught instanceof Error ? caught.message : 'Unable to load reviews.');
    }
  }, [router]);

  useEffect(() => {
    void load();
  }, [load]);

  async function signOut() {
    await logout();
    router.replace('/admin/login');
  }

  return (
    <AdminShell onLogout={() => void signOut()}>
      <PageHeader
        eyebrow="Human review"
        title="Review queue"
        description="Leads requiring human verification before automation continues."
      />
      {error ? (
        <p className="admin-alert" role="alert">
          {error}
        </p>
      ) : null}
      {items.length === 0 ? (
        <div className="admin-empty">No leads are waiting for review.</div>
      ) : (
        <div className="review-queue">
          {items.map((item) => (
            <article className="review-card" key={item.qualificationId}>
              <div className="review-card-header">
                <div>
                  <h2>{item.companyName}</h2>
                  <p>{humanize(item.requestedService)}</p>
                </div>
                <StatusBadge value={item.qualificationTier} label="Needs review" />
              </div>
              <div className="review-metrics">
                <div className="metric-card">
                  <span className="metric-label">Score</span>
                  <strong>{item.totalScore} / 100</strong>
                </div>
                <div className="metric-card">
                  <span className="metric-label">AI confidence</span>
                  <strong>{formatConfidence(item.aiConfidence)}</strong>
                </div>
                <div className="metric-card">
                  <span className="metric-label">Processing status</span>
                  <strong>{humanize(item.processingStatus)}</strong>
                </div>
              </div>
              <div className="review-reason">
                <span className="section-kicker">Reason for review</span>
                <p>{reviewReason(item)}</p>
              </div>
              <div className="review-card-footer">
                <p>Review the enquiry, interpretation, and flags before deciding.</p>
                <Link className="button" href={`/admin/reviews/${item.leadId}`}>
                  Review lead <span aria-hidden="true">→</span>
                </Link>
              </div>
            </article>
          ))}
        </div>
      )}
    </AdminShell>
  );
}
