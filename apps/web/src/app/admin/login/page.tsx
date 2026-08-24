'use client';

import { useState } from 'react';
import type { FormEvent } from 'react';
import { useRouter } from 'next/navigation';

import { AdminApiError, login } from '../../../lib/admin-api';

export default function AdminLoginPage() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    setSubmitting(true);
    try {
      await login(email, password);
      router.replace('/admin/reviews');
    } catch (caught) {
      const message = caught instanceof AdminApiError ? caught.message : 'Unable to sign in.';
      setError(message);
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="auth-page">
      <div className="auth-shell">
        <div className="admin-brand auth-brand">
          <span className="admin-brand-mark" aria-hidden="true">
            A
          </span>
          <span>AI Lead Automation</span>
        </div>
        <section className="auth-card">
          <h1>Admin sign in</h1>
          <p>Access the review queue and operational workflow controls.</p>
          <form className="auth-form" onSubmit={submit}>
            <label className="admin-form-label">
              Email
              <input
                name="email"
                type="email"
                autoComplete="username"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                required
              />
            </label>
            <label className="admin-form-label">
              Password
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                required
              />
            </label>
            {error ? (
              <p className="admin-alert" role="alert">
                {error}
              </p>
            ) : null}
            <button className="button" type="submit" disabled={submitting}>
              {submitting ? 'Signing in…' : 'Sign in'}
            </button>
          </form>
        </section>
      </div>
    </main>
  );
}
