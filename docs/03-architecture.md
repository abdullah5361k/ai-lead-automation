# Architecture Specification: AI Inbound Lead Qualification and Sales Routing System

## Locked architecture

```text
Next.js        -> public form and authenticated admin dashboard
NestJS         -> REST API, domain logic, authentication, callbacks
PostgreSQL     -> canonical database
Prisma         -> ORM and typed database client
Prisma Migrate -> migration system
n8n            -> workflow orchestration
OpenAI         -> structured language interpretation
HubSpot        -> CRM synchronization
Slack          -> sales notification
```

The system is explicit, stateful, and recoverable; it is not a collection of independent AI agents.

## System flow

```text
Prospect -> Next.js -> NestJS -> PostgreSQL
                         |
                         v
                        n8n
                    /     |     \
               OpenAI  HubSpot  Slack
                         |
                         v
                authenticated callbacks
                         |
                         v
                      NestJS
```

## Component responsibilities

### Next.js

Owns presentation, form interaction, client-side usability validation, admin queue/detail views, and authenticated requests. It is not authoritative for validation, scoring, authorization, or state transitions.

### NestJS

Owns validation and normalization, exact duplicate detection including the PostgreSQL transaction-level advisory lock, admin authentication/authorization, Prisma transactions, deterministic scoring, lead/workflow state transitions, authenticated context endpoints, HMAC-authenticated callbacks, attempt validation, idempotent callbacks, retry eligibility, reconciliation of persisted pending/stale runs, and audit events.

### PostgreSQL and Prisma

PostgreSQL is the durable source of truth. Prisma provides typed access. Prisma schema and migrations describe the data model; business policy remains in NestJS services.

### n8n

Receives minimal identifiers and the current attempt number, retrieves canonical context from NestJS, calls providers, validates provider response shape, and reports typed success or failure. It does not reimplement scoring policy or trigger other n8n application workflows.

### External systems

OpenAI interprets text. HubSpot and Slack perform downstream actions. Their responses and identifiers are integration data, never replacements for application IDs or canonical state.

## Request flows

### Public submission

1. Next.js submits `POST /api/leads`.
2. NestJS validates, normalizes, obtains the duplicate-identity advisory lock, and checks the inclusive 24-hour exact duplicate rule.
3. Inside the same transaction, NestJS creates the lead and logical qualification run plus required local records, or records a duplicate event and returns the existing lead.
4. NestJS returns the public acknowledgement.
5. A reconciliation dispatcher finds persisted `PENDING` runs and starts n8n with `leadId`, `workflowRunId`, and `attemptNumber`.

The acknowledgement is `{id, accepted, duplicate}`: a new lead returns `201` with `duplicate: false`; an exact duplicate returns `200` with `duplicate: true`. The browser does not receive internal processing status.

### Qualification

1. n8n retrieves `GET /internal/leads/:leadId/qualification-context`.
2. n8n calls OpenAI with the structured schema.
3. n8n posts `AI_QUALIFICATION_COMPLETED` with the current `attemptNumber` to NestJS.
4. NestJS validates, stores history, calculates score/tier, creates flags, and returns the authoritative outcome.
5. The qualification workflow finishes. NestJS creates a `CRM_SYNC` run only for `HOT` or `QUALIFIED`, and the dispatcher starts it after the transaction commits.

### Downstream

Each downstream workflow retrieves its approved context, calls its provider, and posts a typed result with the current `attemptNumber`. After an accepted `CRM_SYNC_COMPLETED`, NestJS idempotently creates `FOLLOW_UP_GENERATION` and `SALES_NOTIFICATION` runs and dispatches them after commit. NestJS updates matching logical runs and recomputes whether the lead can become `COMPLETED`.

The dispatcher periodically reconciles `PENDING` runs and exposes dispatch failures. Runs that remain `RUNNING` beyond the configured workflow timeout are set to `FAILED` with `last_error_code=WORKFLOW_STALE` and surfaced for recovery according to the reliability rules.

## Constraints

- No direct browser-to-provider-secret calls.
- No public endpoint exposes internal workflow IDs or provider identifiers.
- No provider is the canonical database.
- AI output cannot directly set final score or tier.
- A callback cannot overwrite a completed run with a different result.
- Internal NestJS-to-n8n calls use the specified HMAC-SHA256 service authentication contract.
- Local development may use Docker Compose or equivalent for PostgreSQL and n8n; secrets are environment-managed.
- Redis, Kafka, BullMQ, message brokers, microservices, RAG, multi-agent frameworks, new CRMs, email sending, and outbound lead generation are not part of the MVP architecture.
