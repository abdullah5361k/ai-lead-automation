# Implementation Plan: AI Inbound Lead Qualification and Sales Routing System

## Purpose and source of truth

This plan turns the approved product, business, architecture, data, API, AI, n8n, reliability, security, and testing specifications into reviewable implementation milestones.

The source of truth is the complete set of files in `docs/01-product-spec.md` through `docs/11-implementation-plan.md`. If requirements conflict, stop and report the conflict rather than choosing silently.

## Locked decisions

TypeScript, Next.js, NestJS, PostgreSQL, Prisma, Prisma Migrate, n8n, OpenAI structured output, HubSpot, and Slack. No Redis, BullMQ, Kafka, message broker, microservice, RAG, multi-agent framework, new CRM, email sending, or outbound lead generation is introduced without an explicit specification update.

## Milestones

### 0. Runtime foundation

Create the frontend/API structure, environment examples, local PostgreSQL/n8n runtime, linting, formatting, and test foundations.

Acceptance: both applications start locally; PostgreSQL and n8n are reachable; no real secrets are committed; baseline checks run.

### 1. Prisma schema and migrations

Implement all tables, enums, relationships, indexes, and constraints from `04-data-model.md`, including the unique workflow idempotency key, `workflow_runs.result_fingerprint`, attempt tracking, unique `follow_up_drafts.workflow_run_id`, `lead_reviews.reviewer_id -> admin_users.id`, and `qualification_flags.resolved_by -> admin_users.id`.

Acceptance: a clean database is created with Prisma Migrate; advisory-lock prerequisites, constraints, relationships, score bounds, unique idempotency keys, and unique follow-up drafts are tested; no `workflow_attempts` table is added for the MVP.

### 2. Public lead intake

Implement the documented input limits, canonical normalization/hash/domain rules, transaction-level advisory-lock exact duplicate detection, transactional lead creation, logical qualification-run creation, and `POST /api/leads`.

Acceptance: new response is exactly `{id, accepted, duplicate}` with `201`; duplicate response is the same shape with `200`; no internal state is exposed; inclusive 24-hour exact duplicates, 30-day potential duplicates, and concurrent advisory-lock submission tests pass.

### 3. Domain qualification engine

Implement every documented score mapping, explicit company-fit predicates, confidence/contradiction/flag handling, qualification history, final-score semantics, and status transitions independently of HTTP and n8n.

Acceptance: the 100-point model and all tier rules pass; any validated confidence below `0.70` becomes `NEEDS_REVIEW`; mapped review flags take precedence; technical failure never becomes `LOW_FIT` or a valid qualification result.

### 4. Internal workflow API

Implement HMAC service authentication, exact context schemas, callback event mapping, attempt/stale-callback handling, authoritative provider-version validation, canonical per-type fingerprints, idempotent duplicate handling, canonical errors, and conflicting `409` behavior.

Acceptance: valid callbacks persist atomically; equivalent callbacks return `200 duplicate:true`; stale attempts return `409 STALE_WORKFLOW_ATTEMPT`; conflicting callbacks return `409` with no overwrite; workflowRunId/idempotency key stay stable while attemptNumber and externalExecutionId follow the documented rules.

### 5. n8n/provider integrations

Build qualification, CRM sync, follow-up generation, and Slack notification workflows. NestJS, not n8n, creates and dispatches downstream runs. Use mocks or sandbox credentials in development.

Acceptance: canonical context comes from NestJS; AI schema and transport retries are separate; provider versions match configured workflow versions; HubSpot operations are upsert-safe; follow-up subject/body bounds and one-draft-per-run are enforced; Slack limitation is documented; every terminal path callbacks.

### 6. Admin authentication and review dashboard

Implement login, logout, HS256/8-hour cookie protections, approved-Origin enforcement, rate limits, exact review/workflow/lead response contracts, human decisions, flag resolution, lead/audit detail, and authorization.

Acceptance: inactive/non-admin users are blocked; logout returns `204` and clears `admin_session`; HMAC/cookie/Origin controls pass; decisions are append-only and reasoned; `REVIEW_REQUIRED` flags resolve with administrator and timestamp; concurrent decisions are rejected safely.

### 7. Reliability and operations

Add bounded retries/backoff, durable `PENDING`-run reconciliation, timeout handling that sets stale `RUNNING` runs to `FAILED` with `WORKFLOW_STALE`, manual retry, correlation IDs, structured logs, audit events, timeouts, rate limits, canonical errors, backup/restore verification, and provider-failure visibility.

Acceptance: retryable failures recover without duplicate logical runs; committed-but-undispatched runs are reconciled; stale attempts are surfaced; successful runs cannot be replayed; failure retains tier; Slack is not asserted exactly-once; secrets are absent from logs.

### 8. Final verification, demo, and release signoff

Run `10-testing-strategy.md`, complete the public lead form, fix only verified release defects, reset safe synthetic data in `ai_lead_automation_demo`, verify clean n8n import/activation, document setup, and demonstrate automatic HOT/QUALIFIED/LOW_FIT/NEEDS_REVIEW, human review, duplicate, failure/recovery, and logout flows.

Acceptance: migrations, lint, type checks, unit/integration/contract/security/end-to-end tests pass; backup restore is verified; the demo is resettable without touching protected databases; a fresh copy reproduces the setup; documentation matches the API, workflow, environment, and shipped qualification specifications; and no unresolved blocker remains.

## Dependency order

```text
Runtime foundation
  -> schema/migrations
  -> lead intake
  -> scoring/state engine
  -> internal callbacks
  -> n8n/providers
  -> admin review/auth
  -> reliability hardening
  -> full verification/demo
```

The final release story must be demonstrable:

```text
new submission
  -> duplicate protection
  -> structured AI qualification
  -> deterministic tier/status
  -> routing or human review
  -> failure and safe retry
  -> audit trail
```
