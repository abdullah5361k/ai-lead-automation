# Data Model Specification: AI Inbound Lead Qualification and Sales Routing System

## Database decisions

```text
Database: PostgreSQL
ORM: Prisma
Migration system: Prisma Migrate
```

Prisma is an implementation mechanism and does not own business logic. PostgreSQL stores canonical state. External systems are not authoritative. Use UUID application keys, UTC `TIMESTAMPTZ`, `snake_case` names, and append-only historical qualification/review/audit records.

## Enums

```text
qualification_tier: UNASSESSED, HOT, QUALIFIED, NEEDS_REVIEW, LOW_FIT
processing_status: RECEIVED, PROCESSING, WAITING_FOR_REVIEW, DOWNSTREAM_PROCESSING, COMPLETED, FAILED
requested_service: AI_AUTOMATION, API_INTEGRATION, INTERNAL_SYSTEM, AI_PRODUCT_FEATURE, OTHER
budget_range: UNDER_1000, FROM_1000_TO_3000, FROM_3000_TO_7500, FROM_7500_TO_15000, ABOVE_15000, NOT_SURE
timeline: WITHIN_2_WEEKS, FROM_2_TO_6_WEEKS, FROM_1_TO_3_MONTHS, FLEXIBLE
company_size: SOLO, FROM_2_TO_10, FROM_11_TO_50, FROM_51_TO_200, FROM_201_TO_1000, ABOVE_1000, UNKNOWN
workflow_type: LEAD_QUALIFICATION, CRM_SYNC, FOLLOW_UP_GENERATION, SALES_NOTIFICATION
workflow_status: PENDING, RUNNING, SUCCEEDED, FAILED
signal levels: HIGH, MEDIUM, LOW; decision maker also UNKNOWN
follow_up_draft has no status field in the MVP
AI advisory red flags are defined in `06-ai-qualification.md` and are mapped to persisted flag types by NestJS.
```

Flag types: `LOW_AI_CONFIDENCE`, `POTENTIAL_DUPLICATE`, `SERVICE_SELECTION_MISMATCH`, `CONFLICTING_BUDGET_INFORMATION`, `CONFLICTING_TIMELINE_INFORMATION`, `UNCLEAR_BUSINESS_CONTEXT`, `POTENTIAL_SPAM`, `NON_SALES_REQUEST`, `INVALID_AI_OUTPUT`. Severities: `INFO`, `WARNING`, `REVIEW_REQUIRED`.

## `admin_users`

```text
id             UUID PRIMARY KEY
email          VARCHAR NOT NULL UNIQUE (lowercase normalized)
password_hash  TEXT NOT NULL
role           ADMIN NOT NULL
is_active      BOOLEAN NOT NULL DEFAULT TRUE
created_at     TIMESTAMPTZ NOT NULL
updated_at     TIMESTAMPTZ NOT NULL
```

The MVP has no public registration and supports only the `ADMIN` role.

## `leads`

```text
id                         UUID PRIMARY KEY
first_name                 VARCHAR NOT NULL
last_name                  VARCHAR NOT NULL
email                      VARCHAR NOT NULL
phone                      VARCHAR NULL
company_name               VARCHAR NOT NULL
company_website            VARCHAR NOT NULL
company_domain             VARCHAR NOT NULL
industry                   VARCHAR NOT NULL
company_size               company_size NOT NULL
requested_service          requested_service NOT NULL
budget_range               budget_range NOT NULL
timeline                   timeline NOT NULL
project_description        TEXT NOT NULL
project_description_hash   VARCHAR NOT NULL
qualification_tier         qualification_tier NOT NULL DEFAULT UNASSESSED
processing_status           processing_status NOT NULL DEFAULT RECEIVED
final_score                SMALLINT NULL CHECK (0 <= final_score AND final_score <= 100)
hubspot_contact_id         VARCHAR NULL
hubspot_company_id         VARCHAR NULL
created_at                 TIMESTAMPTZ NOT NULL
updated_at                 TIMESTAMPTZ NOT NULL
```

Email is not globally unique; legitimate enquiries may be repeated over time. Public DTO validation enforces the field limits in `05-api-contracts.md`; phone is stored as trimmed text without advanced international normalization. `company_domain` is the canonical HTTP/HTTPS hostname derived from `company_website`.

`final_score` means the latest accepted deterministic automated score for the lead's current qualification. Human review does not alter it. A deliberate future requalification may update it while historical `lead_qualifications` rows preserve previous scores.

## `lead_qualifications`

Stores every valid evaluation. Fields are:

```text
id, lead_id, service_match, buying_intent, problem_clarity, urgency,
decision_maker_signal, request_summary, explicit_budget_text,
explicit_timeline_text, explicit_service_text, ai_confidence,
service_fit_score, budget_score, intent_score, timeline_score,
company_fit_score, submission_quality_score, total_score, automated_tier,
ai_model, prompt_version, qualification_rules_version, created_at
```

`lead_id` references `leads.id`. Confidence is constrained to 0–1; score components use the ranges in `02-business-rules.md`; `automated_tier` cannot be `UNASSESSED`.

## `qualification_flags`

```text
id, lead_id, qualification_id NULL, type, severity, description,
resolved BOOLEAN NOT NULL DEFAULT FALSE,
resolved_by UUID NULL, resolved_at TIMESTAMPTZ NULL, created_at
```

`lead_id` references `leads.id`; `qualification_id` optionally references `lead_qualifications.id`; `resolved_by` references `admin_users.id`. If resolved, application validation requires resolver and timestamp. NestJS resolves all unresolved `REVIEW_REQUIRED` flags associated with a qualification when its human review completes; `INFO` and `WARNING` flags remain historical.

## `lead_reviews`

```text
id, lead_id, qualification_id, automated_tier, calculated_score,
human_decision, reviewer_id, reason, created_at
```

`lead_id` and `qualification_id` are non-null foreign keys. `human_decision` is only `HOT`, `QUALIFIED`, or `LOW_FIT`. `reviewer_id` is a non-null foreign key to `admin_users.id`. The record is append-only from the business perspective.

## `workflow_runs`

```text
id                         UUID PRIMARY KEY
lead_id                    UUID NOT NULL REFERENCES leads(id)
workflow_type              workflow_type NOT NULL
workflow_version           VARCHAR NOT NULL
status                     workflow_status NOT NULL
idempotency_key            VARCHAR NOT NULL UNIQUE -- lead:{leadId}:{workflowType}:{workflowVersion}
result_fingerprint         VARCHAR NULL
external_execution_id     VARCHAR NULL
attempt_count              INTEGER NOT NULL DEFAULT 0 -- current accepted attempt number; first dispatch is attempt 1
started_at                 TIMESTAMPTZ NULL
completed_at               TIMESTAMPTZ NULL
last_error_code            VARCHAR NULL
last_error_message         TEXT NULL
created_at                 TIMESTAMPTZ NOT NULL
updated_at                 TIMESTAMPTZ NOT NULL
```

`workflowRunId`/`id` identifies the logical operation and remains stable across retries. The idempotency key is exactly `lead:{leadId}:{workflowType}:{workflowVersion}` and is unique. A deliberate future requalification or regeneration is a new logical operation with a new workflow run identity and workflow version. Each n8n attempt includes `attemptNumber`; NestJS accepts a result or failure callback only when it equals the run's current `attempt_count`. A callback from an older attempt returns `409 STALE_WORKFLOW_ATTEMPT`, except an equivalent successful callback for an already-succeeded run, which returns `200 duplicate:true`. Each n8n attempt may have a different `externalExecutionId`; the column stores the latest accepted/current execution ID. Previous IDs may be preserved in audit metadata. The MVP does not require a separate `workflow_attempts` table.

`result_fingerprint` is a SHA-256 fingerprint over canonical JSON containing only the accepted business result. Object keys are sorted deterministically; nulls are preserved; strings are trimmed and CRLF is normalized to LF; order-insensitive arrays such as `redFlags` are sorted. It excludes external execution ID, request ID, timestamps, and attempt count. Per-callback canonical fields are defined in `05-api-contracts.md`. Equivalent repeated success callbacks produce the same fingerprint; materially different results do not.

## `follow_up_drafts`

```text
id UUID PRIMARY KEY
lead_id UUID NOT NULL REFERENCES leads(id)
workflow_run_id UUID NOT NULL UNIQUE REFERENCES workflow_runs(id)
subject VARCHAR NOT NULL
body TEXT NOT NULL
ai_model VARCHAR NOT NULL
prompt_version VARCHAR NOT NULL
created_at TIMESTAMPTZ NOT NULL
updated_at TIMESTAMPTZ NOT NULL
```

## `audit_logs`

```text
id UUID PRIMARY KEY
lead_id UUID NULL REFERENCES leads(id)
actor_type VARCHAR NOT NULL
actor_id UUID NULL
event_type VARCHAR NOT NULL
metadata JSONB NOT NULL
created_at TIMESTAMPTZ NOT NULL
```

Metadata may include state transitions, callback fingerprints, error codes, attempt numbers, and prior external execution IDs. It must be redacted and must not contain passwords, cookies, bearer tokens, service tokens, raw authorization headers, or unnecessary full descriptions.

## Relationships and indexes

```text
admin_users -> qualification_flags.resolved_by
admin_users -> lead_reviews.reviewer_id
leads -> lead_qualifications, qualification_flags, lead_reviews,
         workflow_runs, follow_up_drafts, audit_logs
lead_qualifications -> qualification_flags.qualification_id,
                       lead_reviews.qualification_id
workflow_runs -> follow_up_drafts.workflow_run_id
```

Required indexes include `leads(email)`, `leads(company_domain)`, `leads(qualification_tier)`, `leads(processing_status)`, `leads(created_at)`, the duplicate lookup composite `(email, requested_service, project_description_hash, created_at)`, latest qualification `(lead_id, created_at DESC)`, unresolved flags `(lead_id, resolved)`, reviews `(lead_id, created_at DESC)`, workflow runs `(lead_id, workflow_type, status)`, the unique `workflow_runs.idempotency_key`, the unique `follow_up_drafts.workflow_run_id`, and audit logs `(lead_id, created_at DESC)`.
