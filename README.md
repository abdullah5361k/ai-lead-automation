# AI Lead Automation

## Overview

AI Lead Automation is a portfolio/demo system for handling inbound B2B
service enquiries. It combines bounded AI interpretation with deterministic
NestJS qualification, human review, CRM synchronization, follow-up drafting,
and sales notification.

The project demonstrates a complete workflow with PostgreSQL as the system of
record. It does not claim production traffic, customer outcomes, or a
commercial SLA.

## What the System Does

1. A prospect submits a lead through the public form or `POST /api/leads`.
2. NestJS normalizes and deduplicates the request, persists it, and creates a
   durable qualification workflow run.
3. n8n retrieves canonical context, calls the configured AI provider, and
   returns a typed authenticated callback.
4. NestJS evaluates the AI interpretation with deterministic scoring and
   chooses `HOT`, `QUALIFIED`, `NEEDS_REVIEW`, or
   `LOW_FIT`.
5. `HOT` and `QUALIFIED` leads continue through HubSpot, follow-up
   draft, and Slack workflows.
6. `NEEDS_REVIEW` leads wait for an authenticated administrator decision.
7. Failed technical workflows can be recovered through the approved,
   concurrency-safe retry contract.

## Architecture

```mermaid
flowchart TD
  Browser[Browser / public or admin UI] --> Next[Next.js]
  Next --> Nest[NestJS API]
  Nest --> Postgres[(PostgreSQL)]
  Nest -->|signed orchestration request| N8N[n8n]
  N8N --> OpenAI[OpenAI]
  N8N --> HubSpot[HubSpot]
  N8N --> Slack[Slack]
  OpenAI -->|signed callback| Nest
  HubSpot -->|signed callback| Nest
  Slack -->|signed callback| Nest
  Nest --> Postgres
```

NestJS owns canonical business state, deterministic scoring, tiering, duplicate
rules, human review, idempotency, and workflow lifecycle. n8n owns
orchestration, provider communication, and bounded provider retries. Providers
never write directly to PostgreSQL.

## Workflow

### Automatic Qualification Path

```text
public lead form
  -> NestJS validation and PostgreSQL persistence
  -> durable qualification run
  -> n8n and AI interpretation
  -> deterministic NestJS score and tier
  -> CRM sync
  -> follow-up draft
  -> Slack notification
  -> COMPLETED
```

`LOW_FIT` completes without normal downstream side effects.
`NEEDS_REVIEW` enters the administrator queue instead.

### Human Review Path

```text
NEEDS_REVIEW
  -> WAITING_FOR_REVIEW
  -> admin login
  -> review queue and detail
  -> HOT, QUALIFIED, or LOW_FIT decision with reason
  -> existing downstream pipeline when applicable
```

## Reliability Model

- PostgreSQL is the source of truth.
- Persisted `PENDING` runs survive process restarts.
- Logical workflow IDs and idempotency keys remain stable across attempts.
- Dispatcher claims increment the attempt count exactly once.
- Callback attempt numbers prevent stale results from overwriting newer state.
- HubSpot uses search-before-create/recovery semantics.
- Follow-up drafts are unique per logical workflow run.
- Ambiguous Slack delivery is marked for investigation and is not blindly
  retried.
- CRM stale executions are blocked from normal manual retry.
- `/health` is liveness; `/ready` checks PostgreSQL readiness only.

## Technology Stack

- Node.js 24.19.0
- pnpm 11.21.0
- NestJS and TypeScript
- Next.js and React
- PostgreSQL 18.6
- Prisma and Prisma Migrate
- n8n 2.36.2
- OpenAI, HubSpot, and Slack provider boundaries

## Repository Structure

```text
apps/api/             NestJS API, Prisma schema, migrations, tests
apps/web/             Next.js public and admin UI
automation/n8n/       Source-controlled n8n workflows
automation/prompts/   Read-only mounted prompt files
scripts/              Safety, provider, demo, backup, and release tooling
docs/                 Product, architecture, API, security, and test specs
docker-compose.yml    Local PostgreSQL and n8n runtime
```

## Prerequisites

Install Node.js 24.19.0, pnpm 11.21.0, Docker, and Docker Compose. Use a
disposable local PostgreSQL/n8n environment for the demo.

## Environment Setup

Copy the examples:

```bash
cp .env.example .env
cp apps/api/.env.example apps/api/.env
cp apps/api/.env.test.example apps/api/.env.test
cp apps/web/.env.example apps/web/.env.local
```

The root `.env` configures Docker Compose. The API environment configures
NestJS. The web environment contains only the public API base URL. Never put
real credentials in tracked examples.

| Owner     | Examples                                                                                                | Secret?                          |
| --------- | ------------------------------------------------------------------------------------------------------- | -------------------------------- |
| NestJS    | `DATABASE_URL`, `ALLOWED_ORIGIN`, `ADMIN_JWT_SECRET`, HMAC secrets, n8n webhook URLs, workflow settings | Some                             |
| n8n       | provider tokens, `N8N_ENCRYPTION_KEY`, provider URLs, channel configuration                             | Some                             |
| Next.js   | `NEXT_PUBLIC_API_BASE_URL`                                                                              | No                               |
| Test/demo | `TEST_DATABASE_URL`, controlled-provider URLs/sequences, demo database target                           | Usually no; use synthetic values |

Production public defaults are 5 lead submissions per 10 minutes per source
IP and 60 general public requests per minute per source IP. Relaxed limiter
values belong only in test configuration.

## Running Locally

```bash
pnpm install --frozen-lockfile
pnpm infra:up
pnpm db:migrate:deploy
pnpm dev
```

The API listens on port 3001, the web app on port 3000, PostgreSQL is mapped
to host port 55432, and n8n is available at port 5678 by default.

## Database Migrations

```bash
pnpm db:validate
pnpm db:generate
pnpm db:migrate:status
pnpm db:migrate:deploy
```

The test reset command is safety-checked and targets only the configured
isolated test database:

```bash
pnpm db:test:migrate:reset
```

## n8n Setup

The four source-controlled workflows are:

- `lead-qualification-v1.json`
- `crm-sync-v1.json`
- `follow-up-generation-v1.json`
- `sales-notification-v1.json`

Start n8n with `pnpm infra:up`, open `http://localhost:5678`, and use the n8n
UI's workflow import action to import each JSON file from
`automation/n8n/`. Configure the provider credentials/environment expected by
the workflow, confirm the webhook paths match the API webhook variables, and
activate each workflow manually. The source JSON remains a safe import
artifact; activation is an instance operation.

Confirm these webhook paths:

```text
/webhook/lead-qualification-v1
/webhook/crm-sync-v1
/webhook/follow-up-generation-v1
/webhook/sales-notification-v1
```

## Provider Configuration

Live integrations require provider-owned credentials in n8n. For a safe local
demo, run the controlled providers instead:

```bash
node scripts/controlled-openai-provider.mjs
node scripts/controlled-hubspot-provider.mjs
node scripts/controlled-slack-provider.mjs
```

Point the n8n provider URLs at the controlled services using
`host.docker.internal` from Docker Compose, and use synthetic tokens. The
controlled OpenAI provider recognizes the demo markers
`[demo-qualified]`, `[demo-needs-review]`, and `[demo-low-fit]`.

## Admin Bootstrap

Migrations must be applied before bootstrap. Supply a synthetic operator email
and a password of at least 14 characters; never commit the password:

```bash
pnpm admin:bootstrap -- --email demo-admin@demo.example.test
```

The command prompts for the password interactively. Non-interactive use must
provide `ADMIN_BOOTSTRAP_PASSWORD` through an external secret source.

## Demo

The demo database is disposable and synthetic only:
`ai_lead_automation_demo`.

```bash
DATABASE_URL=postgresql://lead_automation:local-development-password@localhost:55432/ai_lead_automation_dev?schema=public pnpm demo:reset
DATABASE_URL=postgresql://lead_automation:local-development-password@localhost:55432/ai_lead_automation_demo?schema=public pnpm admin:bootstrap -- --email demo-admin@demo.example.test
```

`pnpm demo:reset` drops and recreates only the explicitly approved demo
database, applies migrations, and seeds deterministic scenarios for HOT,
QUALIFIED, NEEDS_REVIEW, LOW_FIT, duplicate, potential duplicate, retryable
failure, ambiguous Slack, and CRM stale demonstrations. It refuses the normal
development and test databases, the configured normal target, malformed URLs,
and all unspecified targets.

## Testing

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
```

## Backup / Restore

Run the isolated verifier:

```bash
pnpm backup:verify
```

It creates named disposable source and restore databases, applies the full
migration chain, backs up synthetic state, restores it, verifies rows and
constraints, and removes the dump and temporary databases. It must never be
used to restore over the normal development database.

## Security

The system uses Argon2id password hashes, short-lived HS256 admin cookies,
strict Origin protection for state-changing admin requests, directional HMAC
service authentication, bounded request bodies, canonical error responses,
request correlation, and structured log redaction. The browser never receives
provider credentials, JWTs, workflow state, scores, or raw provider payloads.

## Known Limitations

- In-process rate limiting is correct for the single-instance MVP only.
- `workflow_runs` stores current/latest attempt state rather than complete
  durable per-attempt history.
- Slack delivery is not exactly-once; ambiguous delivery has no force retry.
- Automatic email sending is out of scope.
- Live HubSpot, OpenAI, and Slack credentials and configuration are external
  prerequisites.
- Controlled providers are deterministic demo infrastructure, not production
  provider replacements.
- n8n workflows require manual import and activation in a clean instance.

## Architecture Decisions

NestJS owns validation, persistence, duplicate protection, deterministic
qualification, human review, workflow lifecycle, and recovery decisions.
n8n orchestrates provider calls and reports typed results. PostgreSQL remains
the canonical system of record. No Redis, Kafka, BullMQ, workflow queue, or
additional persistence system is used.
