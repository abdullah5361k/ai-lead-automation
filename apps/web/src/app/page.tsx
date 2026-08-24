'use client';

import { useState } from 'react';
import type { ChangeEvent, FormEvent } from 'react';

const API_BASE_URL = process.env.NEXT_PUBLIC_API_BASE_URL ?? 'http://localhost:3001';

const COMPANY_SIZES = [
  ['SOLO', 'Solo'],
  ['FROM_2_TO_10', '2–10 employees'],
  ['FROM_11_TO_50', '11–50 employees'],
  ['FROM_51_TO_200', '51–200 employees'],
  ['FROM_201_TO_1000', '201–1,000 employees'],
  ['ABOVE_1000', 'More than 1,000 employees'],
  ['UNKNOWN', 'Prefer not to say'],
] as const;

const REQUESTED_SERVICES = [
  ['AI_AUTOMATION', 'AI automation'],
  ['API_INTEGRATION', 'API integration'],
  ['INTERNAL_SYSTEM', 'Internal system'],
  ['AI_PRODUCT_FEATURE', 'AI product feature'],
  ['OTHER', 'Other'],
] as const;

const BUDGET_RANGES = [
  ['UNDER_1000', 'Under $1,000'],
  ['FROM_1000_TO_3000', '$1,000–$3,000'],
  ['FROM_3000_TO_7500', '$3,000–$7,500'],
  ['FROM_7500_TO_15000', '$7,500–$15,000'],
  ['ABOVE_15000', 'Above $15,000'],
  ['NOT_SURE', 'Not sure yet'],
] as const;

const TIMELINES = [
  ['WITHIN_2_WEEKS', 'Within 2 weeks'],
  ['FROM_2_TO_6_WEEKS', '2–6 weeks'],
  ['FROM_1_TO_3_MONTHS', '1–3 months'],
  ['FLEXIBLE', 'Flexible'],
] as const;

type FormState = {
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  companyName: string;
  companyWebsite: string;
  industry: string;
  companySize: string;
  requestedService: string;
  budgetRange: string;
  timeline: string;
  projectDescription: string;
};

type ApiResponse = {
  duplicate?: boolean;
  error?: { code?: string };
};

const INITIAL_FORM: FormState = {
  firstName: '',
  lastName: '',
  email: '',
  phone: '',
  companyName: '',
  companyWebsite: '',
  industry: '',
  companySize: '',
  requestedService: '',
  budgetRange: '',
  timeline: '',
  projectDescription: '',
};

export default function HomePage() {
  const [form, setForm] = useState<FormState>(INITIAL_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  function updateField(
    event: ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>,
  ) {
    const { name, value } = event.target;
    setForm((current) => ({ ...current, [name]: value }));
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSubmitting(true);
    setMessage('');
    setError('');

    try {
      const response = await fetch(`${API_BASE_URL}/api/leads`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          ...form,
          phone: form.phone || undefined,
        }),
      });
      const payload = (await response.json().catch(() => ({}))) as ApiResponse;

      if (!response.ok) {
        if (response.status === 429 || payload.error?.code === 'RATE_LIMIT_EXCEEDED') {
          throw new Error('Please try again later.');
        }
        if (response.status === 400 || payload.error?.code === 'VALIDATION_ERROR') {
          throw new Error('Please check your entries and try again.');
        }
        throw new Error('We could not receive your request. Please try again later.');
      }

      setMessage(
        payload.duplicate
          ? 'This request was already received recently.'
          : 'Thanks — your request has been received.',
      );
      setForm(INITIAL_FORM);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Please try again later.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="public-page">
      <div className="public-shell">
        <header className="public-header">
          <p className="eyebrow">AI Lead Automation</p>
          <h1>Tell us about your project</h1>
          <p>Share a few details and our team will review your enquiry.</p>
        </header>

        <form className="lead-form" aria-label="Lead enquiry" onSubmit={submit}>
          <fieldset className="form-section">
            <legend>Your details</legend>
            <div className="field-grid two-columns">
              <label>
                First name
                <input
                  name="firstName"
                  value={form.firstName}
                  onChange={updateField}
                  required
                  maxLength={100}
                />
              </label>
              <label>
                Last name
                <input
                  name="lastName"
                  value={form.lastName}
                  onChange={updateField}
                  required
                  maxLength={100}
                />
              </label>
              <label>
                Work email
                <input
                  name="email"
                  type="email"
                  value={form.email}
                  onChange={updateField}
                  required
                  maxLength={254}
                />
              </label>
              <label>
                Phone <span className="optional">(optional)</span>
                <input
                  name="phone"
                  type="tel"
                  value={form.phone}
                  onChange={updateField}
                  maxLength={50}
                />
              </label>
            </div>
          </fieldset>

          <fieldset className="form-section">
            <legend>Company and project</legend>
            <div className="field-grid two-columns">
              <label>
                Company name
                <input
                  name="companyName"
                  value={form.companyName}
                  onChange={updateField}
                  required
                  maxLength={200}
                />
              </label>
              <label>
                Company website
                <input
                  name="companyWebsite"
                  type="url"
                  placeholder="https://example.com"
                  value={form.companyWebsite}
                  onChange={updateField}
                  required
                  maxLength={500}
                />
              </label>
              <label>
                Industry
                <input
                  name="industry"
                  value={form.industry}
                  onChange={updateField}
                  required
                  maxLength={100}
                />
              </label>
              <label>
                Company size
                <select name="companySize" value={form.companySize} onChange={updateField} required>
                  <option value="">Select one</option>
                  {COMPANY_SIZES.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                What can we help with?
                <select
                  name="requestedService"
                  value={form.requestedService}
                  onChange={updateField}
                  required
                >
                  <option value="">Select one</option>
                  {REQUESTED_SERVICES.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Approximate budget
                <select name="budgetRange" value={form.budgetRange} onChange={updateField} required>
                  <option value="">Select one</option>
                  {BUDGET_RANGES.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Desired timeline
                <select name="timeline" value={form.timeline} onChange={updateField} required>
                  <option value="">Select one</option>
                  {TIMELINES.map(([value, label]) => (
                    <option key={value} value={value}>
                      {label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
            <label>
              Project description
              <textarea
                name="projectDescription"
                value={form.projectDescription}
                onChange={updateField}
                required
                minLength={30}
                maxLength={5000}
                rows={7}
                aria-describedby="project-description-help"
              />
              <small id="project-description-help">Please provide at least 30 characters.</small>
            </label>
          </fieldset>

          <div className="form-footer">
            <div className="form-feedback" aria-live="polite">
              {message ? <p role="status">{message}</p> : null}
              {error ? <p role="alert">{error}</p> : null}
            </div>
            <button type="submit" disabled={submitting}>
              {submitting ? 'Sending…' : 'Send enquiry'}
            </button>
          </div>
        </form>
      </div>
    </main>
  );
}
