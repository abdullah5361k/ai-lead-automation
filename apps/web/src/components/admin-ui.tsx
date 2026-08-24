import Link from 'next/link';
import type { ReactNode } from 'react';

export function humanize(value: string | null | undefined): string {
  if (!value) return '—';
  return value
    .toLowerCase()
    .split('_')
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(' ')
    .replace(/\bAi\b/gu, 'AI');
}

export function formatConfidence(value: number): string {
  return `${Math.round(value * 100)}%`;
}

export function workflowLabel(workflowType: string): string {
  const labels: Record<string, string> = {
    LEAD_QUALIFICATION: 'Lead qualification',
    CRM_SYNC: 'CRM synchronization',
    FOLLOW_UP_GENERATION: 'Follow-up generation',
    SALES_NOTIFICATION: 'Sales notification',
  };
  return labels[workflowType] ?? humanize(workflowType);
}

function statusTone(value: string): 'success' | 'warning' | 'danger' | 'neutral' {
  if (value === 'SUCCEEDED' || value === 'COMPLETED' || value === 'QUALIFIED') return 'success';
  if (value === 'NEEDS_REVIEW' || value === 'WAITING_FOR_REVIEW' || value === 'PENDING') {
    return 'warning';
  }
  if (value === 'FAILED' || value === 'LOW_FIT') return 'danger';
  return 'neutral';
}

export function StatusBadge({ value, label }: { value: string; label?: string }) {
  return (
    <span className={`status-badge status-${statusTone(value)}`}>{label ?? humanize(value)}</span>
  );
}

export function AdminShell({ children, onLogout }: { children: ReactNode; onLogout?: () => void }) {
  return (
    <div className="admin-page">
      <header className="admin-topbar">
        <div className="admin-topbar-inner">
          <Link className="admin-brand" href="/admin/reviews">
            <span className="admin-brand-mark" aria-hidden="true">
              A
            </span>
            <span>AI Lead Automation</span>
          </Link>
          {onLogout ? (
            <div className="admin-user-menu">
              <span>Admin</span>
              <button className="button button-ghost" type="button" onClick={onLogout}>
                Log out
              </button>
            </div>
          ) : null}
        </div>
      </header>
      <div className="admin-shell">{children}</div>
    </div>
  );
}

export function PageHeader({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="page-header">
      <div>
        {eyebrow ? <p className="admin-eyebrow">{eyebrow}</p> : null}
        <h1>{title}</h1>
        {description ? <p>{description}</p> : null}
      </div>
      {actions ? <div className="page-header-actions">{actions}</div> : null}
    </div>
  );
}

export function MetricCard({
  label,
  value,
  detail,
}: {
  label: string;
  value: ReactNode;
  detail?: string;
}) {
  return (
    <div className="metric-card">
      <span className="metric-label">{label}</span>
      <strong>{value}</strong>
      {detail ? <span className="metric-detail">{detail}</span> : null}
    </div>
  );
}

export function InfoCard({
  title,
  children,
  className = '',
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={`admin-card info-card ${className}`.trim()}>
      <h2>{title}</h2>
      {children}
    </section>
  );
}

export function WarningCallout({ title, children }: { title: string; children: ReactNode }) {
  return (
    <aside className="warning-callout" role="alert">
      <span className="warning-icon" aria-hidden="true">
        !
      </span>
      <div>
        <h2>{title}</h2>
        <div>{children}</div>
      </div>
    </aside>
  );
}

export function DetailItem({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="detail-item">
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
