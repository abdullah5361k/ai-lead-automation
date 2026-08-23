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
    <main>
      <header>
        <h1>Review queue</h1>
        <button type="button" onClick={() => void signOut()}>
          Log out
        </button>
      </header>
      {error ? <p role="alert">{error}</p> : null}
      {items.length === 0 ? (
        <p>No leads are waiting for review.</p>
      ) : (
        <ul>
          {items.map((item) => (
            <li key={item.qualificationId}>
              <Link href={`/admin/reviews/${item.leadId}`}>
                {item.companyName} — {item.requestedService}
              </Link>
              <span> Score: {item.totalScore}</span>
              <span> Confidence: {item.aiConfidence}</span>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
