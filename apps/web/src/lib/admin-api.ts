const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:3001';

export interface ApiErrorShape {
  error?: { code?: string; message?: string };
}

export class AdminApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

export interface ReviewQueueItem {
  leadId: string;
  qualificationId: string;
  companyName: string;
  requestedService: string;
  qualificationTier: string;
  processingStatus: string;
  totalScore: number;
  aiConfidence: number;
  flags: Array<{ type: string; severity: string; description: string; resolved: boolean }>;
}

export interface ReviewDetail {
  lead: Record<string, unknown>;
  qualification: {
    qualificationId: string;
    aiInterpretation: Record<string, unknown>;
    confidence: number;
    scoreBreakdown: Record<string, number>;
    totalScore: number;
    automatedTier: string;
    flags: Array<Record<string, unknown>>;
  } | null;
  latestReview: Record<string, unknown> | null;
}

async function adminRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    credentials: 'include',
    headers: {
      'content-type': 'application/json',
      ...init?.headers,
    },
  });

  if (!response.ok) {
    let body: ApiErrorShape = {};
    try {
      body = (await response.json()) as ApiErrorShape;
    } catch {
      body = {};
    }
    throw new AdminApiError(
      response.status,
      body.error?.code ?? 'INTERNAL_ERROR',
      body.error?.message ?? 'The request failed.',
    );
  }

  if (response.status === 204) return undefined as T;
  return (await response.json()) as T;
}

export function login(email: string, password: string): Promise<void> {
  return adminRequest<void>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password }),
  });
}

export function logout(): Promise<void> {
  return adminRequest<void>('/api/auth/logout', { method: 'POST' });
}

export function getReviewQueue(): Promise<{ items: ReviewQueueItem[] }> {
  return adminRequest('/api/admin/reviews');
}

export function getReviewDetail(leadId: string): Promise<ReviewDetail> {
  return adminRequest(`/api/admin/reviews/${encodeURIComponent(leadId)}`);
}

export function submitReview(
  leadId: string,
  qualificationId: string,
  decision: 'HOT' | 'QUALIFIED' | 'LOW_FIT',
  reason: string,
): Promise<{ leadId: string; qualificationTier: string; processingStatus: string }> {
  return adminRequest(`/api/admin/reviews/${encodeURIComponent(leadId)}/decision`, {
    method: 'POST',
    body: JSON.stringify({ qualificationId, decision, reason }),
  });
}
