# Reliability Specification: AI Inbound Lead Qualification and Sales Routing System

## Goals

Tolerate duplicate submissions, duplicate callbacks, provider timeouts, rate limits, temporary outages, worker restarts, and manual retries without duplicating leads or overwriting authoritative results.

## Logical versus external identity

`workflowRunId` is the stable UUID for one logical business operation. It remains unchanged across attempts. The unique logical idempotency key is `lead:{leadId}:{workflowType}:{workflowVersion}`. A deliberate future requalification or regeneration is a new logical operation with a new workflow run identity and workflow version. `externalExecutionId` identifies one n8n attempt and may change on each retry. `workflow_runs.external_execution_id` stores the latest accepted/current value; earlier IDs may be written to audit metadata. The MVP does not create a `workflow_attempts` table.

`attempt_count` is the current logical attempt number; the first dispatch is attempt 1. Every dispatch includes `attemptNumber`, and every result/failure callback includes it. NestJS accepts a callback only when `attemptNumber` equals the run's current `attempt_count`. A callback from an older attempt returns `409 STALE_WORKFLOW_ATTEMPT`, except an equivalent successful callback for an already-succeeded run, which returns `200 duplicate:true`. A duplicate dispatch retains the same `workflowRunId` and `attemptNumber`.

## Idempotency

The exact duplicate rule uses a PostgreSQL transaction-level advisory lock derived from `normalizedEmail + requestedService + projectDescriptionHash`. Inside that transaction, NestJS checks the inclusive 24-hour window and either returns the existing lead or creates the lead and local records. The unique logical workflow key prevents duplicate qualification runs.

For callbacks, canonicalize and validate the business result, then compute a SHA-256 `result_fingerprint` over canonical JSON containing only the accepted business result. Object keys are sorted; null is preserved; strings are trimmed and CRLF is normalized to LF; order-insensitive arrays such as `redFlags` are sorted. Exclude `externalExecutionId`, request ID, timestamps, and attempt count. AI fingerprints include all validated interpretation fields, confidence, and sorted red flags; CRM fingerprints include both HubSpot IDs; follow-up fingerprints include normalized subject and body; Slack fingerprints include provider and message ID, preserving null.

A repeated result is an equivalent duplicate; a materially different result for an already-successful workflow is conflicting and returns `409`.

Provider operations must use search/upsert, provider idempotency, or persisted reconciliation keys. HubSpot uses normalized email/domain lookup before create. Follow-up drafts use the unique `workflow_run_id` constraint. Slack is not exactly-once: an ambiguous network failure may produce a provider-accepted message without confirmation; use bounded retries, include `workflowRunId` operationally where practical, and expose bounded ambiguous failure for investigation rather than retrying indefinitely. A retry must not blindly create a second external record.

## Retry classification

Retryable with bounded attempts: network failure, timeout, provider `429`, provider `5xx`, temporary dispatch failure, and exhausted `INVALID_AI_OUTPUT` for `LEAD_QUALIFICATION` or `FOLLOW_UP_GENERATION`. Not automatically retryable: malformed input, invalid credentials, missing run, unsupported type, business ineligibility, conflicting callback, or callback `409`.

Use exponential backoff with jitter and provider retry-after guidance.

## AI retries

Transport attempts and successful-response schema attempts are separate. The AI specification allows up to four transport attempts and two responses that fail schema validation. A timeout or other transport retry does not consume a schema attempt; a successful invalid response does. Exhausted schema validation fails with `INVALID_AI_OUTPUT` and never becomes `LOW_FIT`.

## HTTP `409` callback behavior

```text
200 -> accepted success or accepted equivalent duplicate
409 -> conflicting callback or invalid current state
5xx -> server/transport problem that may be retried
```

An equivalent completed callback returns `200` with `duplicate: true`. A stale attempt returns `409 STALE_WORKFLOW_ATTEMPT`. A `409` never means an equivalent duplicate; it means the callback cannot be accepted under the authoritative current state. n8n must not automatically replay it. The event is logged and surfaced for review.

## Failure and recovery

On failure, persist a sanitized error, set the run to `FAILED`, set the lead to `FAILED` for the current required phase, and write an audit event. On an accepted retry, reuse the same workflowRunId/idempotency key, leave `attempt_count` unchanged until the durable dispatcher claims the next attempt, clear only current-attempt fields, set the run to `PENDING`, set the appropriate phase status, and dispatch n8n again. A failed CRM run with `WORKFLOW_STALE` and an ambiguous Slack failure are blocked from normal manual retry.

Persist workflow runs before dispatch. A NestJS reconciliation/scheduler periodically finds dispatchable `PENDING` runs, dispatches them after commit, and exposes dispatch failures for recovery. If the process crashes after commit but before the trigger, the persisted run remains discoverable. Runs that remain `RUNNING` beyond the configured workflow timeout are set to `FAILED` with `last_error_code=WORKFLOW_STALE` and surfaced for recovery according to the same retry policy. No Redis, Kafka, BullMQ, message broker, or transactional outbox is required. Transactions and conditional updates protect review decisions and callbacks from races. A successful run cannot be manually replayed.

## Observability

Structured JSON operational logs include correlation ID, lead ID, workflowRunId, workflow type, workflow version, attempt number, latest or previous externalExecutionId, state transition, canonical error code, HTTP method/path/status, and fingerprint when relevant. Error messages are bounded and sanitized. Never log passwords, password hashes, cookies, bearer tokens, service tokens, raw provider bodies, or unnecessary full descriptions.
