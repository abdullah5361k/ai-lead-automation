# AI Lead Automation

AI Lead Automation is an end-to-end AI-assisted lead qualification and sales
workflow system for inbound service enquiries. It turns an unstructured lead
request into a durable, reviewable sales process: AI interprets the request,
NestJS applies deterministic business rules, uncertain leads go to human
review, and approved leads continue through CRM synchronization, follow-up
draft generation, and sales notification.

The authority boundary is explicit. AI produces a bounded interpretation;
NestJS owns validation, scoring, qualification tiers, duplicate handling,
human review, workflow state, and recovery decisions. n8n orchestrates provider
communication but never becomes the system of record.

```mermaid
flowchart LR
  Browser[Browser] --> Next[Next.js]
  Next --> Nest[NestJS]
  Nest --> DB[(PostgreSQL)]
  Nest -->|signed orchestration request| N8N[n8n]
  N8N --> OpenAI[OpenAI]
  N8N --> HubSpot[HubSpot]
  N8N --> Slack[Slack]
  OpenAI -->|authenticated callback| Nest
  HubSpot -->|authenticated callback| Nest
  Slack -->|authenticated callback| Nest
  Nest --> DB
```

## Why This System Exists

Inbound enquiries are commonly interpreted manually, scored inconsistently,
entered into a CRM, followed up, and routed to sales as disconnected tasks.
AI Lead Automation coordinates that process while preserving a deterministic
business boundary, human control for uncertain cases, durable state, and safe
recovery from external-system failures.

## Core Capabilities

- AI-assisted interpretation of inbound project enquiries
- deterministic 100-point qualification and tier assignment
- exact and potential duplicate detection
- human-in-the-loop review for low-confidence or contradictory requests
- HubSpot contact and company synchronization
- AI-generated follow-up drafts
- Slack sales notifications
- durable workflow execution with restart recovery
- idempotency, attempt-number protection, stale reconciliation, and safe retry
- authenticated service callbacks and structured redacted logging
- PostgreSQL backup and restore verification

## How It Works

1. A lead submits an enquiry through the public Next.js form.
2. NestJS validates, normalizes, persists, and deduplicates the request.
3. A persisted qualification workflow asks n8n to obtain a structured AI
   interpretation.
4. NestJS evaluates the interpretation with deterministic qualification rules.
5. `HOT` and `QUALIFIED` leads continue through CRM sync, follow-up generation,
   and sales notification.
6. `LOW_FIT` leads complete without downstream side effects.
7. `NEEDS_REVIEW` leads wait in the authenticated admin queue until a reviewer
   chooses `HOT`, `QUALIFIED`, or `LOW_FIT`.

## Architecture

NestJS owns canonical business state, validation, deterministic scoring,
duplicate rules, human review, idempotency, workflow lifecycle, and recovery.
PostgreSQL is the system of record. n8n owns orchestration and provider
communication. Providers never write directly to PostgreSQL, and n8n
workflows do not chain application workflows together.

## AI vs Deterministic Business Logic

AI is used for interpretation, including service fit, buying intent, problem
clarity, urgency, decision-maker signal, and a bounded request summary. The
result is schema-validated before it enters the domain layer.

NestJS remains authoritative for the final score, qualification tier,
review-required precedence, duplicate behavior, downstream workflow creation,
and completion state. The AI prompt does not contain the final scoring engine.

The complete interpretation and qualification contracts are documented in
[docs/02-business-rules.md](docs/02-business-rules.md),
[docs/06-ai-qualification.md](docs/06-ai-qualification.md), and
[docs/07-n8n-workflows.md](docs/07-n8n-workflows.md).

## Qualification and Human Review

The qualification engine calculates the approved 100-point score and applies
the configured tier thresholds. Low confidence, contradiction, and other
review-required conditions take precedence over automatic downstream routing.

Administrators can inspect the original enquiry, AI interpretation, score,
confidence, flags, and existing workflow state. A review decision records the
qualification identity, reviewer, reason, and applicable flag resolution while
preserving the automated score as historical context.

## Workflow Reliability

- `PENDING` workflow runs are persisted before dispatch and survive restarts.
- Logical workflow IDs and idempotency keys remain stable across attempts.
- PostgreSQL locking protects dispatcher, retry, review, and reconciliation
  races.
- Attempt numbers reject callbacks from older external executions.
- Successful workflows cannot be manually replayed.
- CRM stale executions are blocked from normal retry.
- Ambiguous Slack delivery is surfaced and normal retry is disabled to avoid
  duplicate notifications.
- Provider retries remain bounded and workflow failures are durable.
- Structured logs carry operational correlation without raw provider payloads.
- `/health` provides liveness and `/ready` checks PostgreSQL readiness.

## Security

The system uses Argon2id password hashes, short-lived HS256 admin session
cookies, active-admin checks, exact Origin protection, explicit CORS, HMAC
service authentication, timing-safe signature checks, bounded request bodies,
public and admin rate limits, request correlation, and error/log redaction.

Secrets are supplied through environment configuration. They are not stored in
source-controlled workflows, screenshots, documentation, or verification
fixtures.

## Technology Stack

- Node.js 24.19.0 and pnpm 11.21.0
- Next.js, React, and TypeScript
- NestJS
- PostgreSQL, Prisma, and Prisma Migrate
- n8n 2.36.2
- OpenAI, HubSpot, and Slack integration boundaries

## Repository Structure

```text
apps/api/             NestJS API, domain logic, Prisma schema, and tests
apps/web/             Next.js public form and authenticated admin UI
automation/n8n/       Source-controlled orchestration workflows
automation/prompts/   Read-only prompt files mounted by n8n
scripts/              Database safety, verification, provider, and release tooling
docs/                 Product, architecture, API, security, and testing specifications
docker-compose.yml    Local PostgreSQL and n8n runtime
```

## Running Locally

### Prerequisites

Install Node.js 24.19.0, pnpm 11.21.0, Docker, and Docker Compose.

### Environment Setup

Copy the tracked examples into local-only files:

```bash
cp .env.example .env
cp apps/api/.env.example apps/api/.env
cp apps/api/.env.test.example apps/api/.env.test
cp apps/web/.env.example apps/web/.env.local
```

Never commit local environment files or real credentials.

### Start the Application

```bash
pnpm install --frozen-lockfile
pnpm infra:up
pnpm db:migrate:deploy
pnpm dev
```

The API listens on port 3001, the web application on port 3000, PostgreSQL
uses the Compose host mapping, and n8n is available at port 5678 by default.

## Configuration

Configuration is split by ownership:

| Owner        | Configuration                                                                                           | Secret?    | Purpose                                                            |
| ------------ | ------------------------------------------------------------------------------------------------------- | ---------- | ------------------------------------------------------------------ |
| NestJS       | `DATABASE_URL`, `ALLOWED_ORIGIN`, `ADMIN_JWT_SECRET`, HMAC secrets, n8n webhook URLs, workflow settings | Some       | Persistence, authentication, service calls, and workflow lifecycle |
| n8n          | Provider URLs and credentials, `N8N_ENCRYPTION_KEY`, Slack channel configuration                        | Some       | Provider communication and orchestration                           |
| Next.js      | `NEXT_PUBLIC_API_BASE_URL`                                                                              | No         | Browser-to-API endpoint                                            |
| Verification | Isolated database URLs and controlled-provider settings                                                 | Usually no | Deterministic local integration verification                       |

The tracked environment examples document required variables without containing
real values. Provider credentials owned exclusively by n8n do not need to be
duplicated in the NestJS environment.

## n8n Setup

Start n8n with `pnpm infra:up`, open `http://localhost:5678`, and import these
source-controlled workflow files:

1. `automation/n8n/lead-qualification-v1.json`
2. `automation/n8n/crm-sync-v1.json`
3. `automation/n8n/follow-up-generation-v1.json`
4. `automation/n8n/sales-notification-v1.json`

Configure the credentials and provider URLs expected by the workflows, confirm
the webhook paths match the NestJS configuration, and activate each workflow
manually. The source JSON remains an inactive import artifact; active state is
managed by the n8n instance.

Expected webhook paths:

```text
/webhook/lead-qualification-v1
/webhook/crm-sync-v1
/webhook/follow-up-generation-v1
/webhook/sales-notification-v1
```

Prompt files in `automation/prompts/` are mounted read-only into n8n. The
workflows retrieve canonical context from NestJS, call providers, validate
provider responses, and return authenticated typed callbacks.

## Admin Access

Apply migrations first, then create an administrator with an operator-supplied
email and password of at least 14 characters:

```bash
pnpm admin:bootstrap -- --email operator@northstar.example
```

The command prompts for the password interactively. Non-interactive use must
provide `ADMIN_BOOTSTRAP_PASSWORD` from an external secret source. No default
administrator password is shipped with the repository.

## Local Verification Environment

The repository includes controlled OpenAI-, HubSpot-, and Slack-shaped
providers for deterministic local integration verification, including success,
timeout, rate-limit, and ambiguous-delivery scenarios. These providers are
verification infrastructure, not the identity of the application and not
replacements for live provider integrations.

Live integrations require operator-owned provider credentials and n8n
configuration. To run the controlled providers directly:

```bash
node scripts/controlled-openai-provider.mjs
node scripts/controlled-hubspot-provider.mjs
node scripts/controlled-slack-provider.mjs
```

The safety-checked reset command prepares synthetic verification scenarios for
automatic qualification, human review, duplicate detection, potential
duplicates, retry recovery, ambiguous Slack delivery, and CRM stale handling:

```bash
pnpm demo:reset
```

The historical command name is retained for compatibility. The command only
targets the explicitly approved disposable verification database, refuses
normal development and test databases, and uses reserved `.example` domains
for all seeded identities.

## Interface

The working application includes a public enquiry form and authenticated
operational views for human review, workflow completion, and failure recovery.
These views use fictional reserved-domain identities.

![Lead submission](portfolio-assets/screenshots/01-lead-submission.png)

![Human review](portfolio-assets/screenshots/03-human-review.png)

![Completed workflow](portfolio-assets/screenshots/04-completed-pipeline.png)

![n8n orchestration](portfolio-assets/screenshots/07-n8n-orchestration.png)

## Testing

Run the local validation suite:

```bash
pnpm format:check
pnpm lint
pnpm typecheck
pnpm build
pnpm db:validate
pnpm db:generate
pnpm db:migrate:status
pnpm db:test:migrate:reset
pnpm test:unit
pnpm test:integration
pnpm test
pnpm release:check
```

Coverage includes domain scoring, API contracts, authentication, callbacks,
workflow dispatch, retry races, restart durability, rate limits, provider
failure policies, database safety, backup/restore, and release configuration.

## Backup / Restore

Run the isolated verifier:

```bash
pnpm backup:verify
```

It creates explicitly named disposable source and restore databases, applies
the full migration chain, backs up synthetic state, restores it, verifies
representative rows and constraints, and removes temporary databases and dump
artifacts. Never restore over the normal development database.

## Known Limitations

- Rate limiting is process-local in the current single-instance architecture.
- `workflow_runs` stores current/latest attempt state rather than complete
  durable per-attempt history.
- Ambiguous Slack deliveries cannot be force-retried under the current safety
  policy.
- Automatic email sending is out of scope.
- Live provider integrations require operator-owned credentials and
  configuration.
- n8n workflow import and activation remain an operational setup step.

## Architecture Decisions

NestJS owns canonical state, validation, deterministic qualification, human
review, workflow lifecycle, and recovery. n8n orchestrates provider calls and
returns authenticated typed callbacks. PostgreSQL remains the canonical system
of record. No Redis, Kafka, BullMQ, message broker, or second persistence
system is used.
