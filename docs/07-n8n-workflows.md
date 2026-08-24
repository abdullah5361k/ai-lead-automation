# n8n Workflow Specification: AI Inbound Lead Qualification and Sales Routing System

## Role

n8n orchestrates provider calls and reports typed results. It is not the source of truth and must not own qualification policy.

Every workflow receives or derives:

```json
{"leadId":"lead-uuid","workflowRunId":"workflow-run-uuid","attemptNumber":1}
```

Every provider workflow retrieves canonical context from NestJS, includes the current `externalExecutionId` and `attemptNumber` in callbacks, and posts one typed success or failure result using the HMAC-SHA256 service-authentication contract. It never writes directly to PostgreSQL or triggers another n8n application workflow.

## Qualification workflow

1. Receive `leadId`, `workflowRunId`, and `attemptNumber`.
2. Call `GET /internal/leads/:leadId/qualification-context`.
3. Call OpenAI with the structured schema from `06-ai-qualification.md`.
4. Validate provider response at the workflow boundary.
5. Call `POST /internal/workflows/:workflowRunId/result` with `AI_QUALIFICATION_COMPLETED` and the current `attemptNumber`.
6. Read NestJS's authoritative tier/status response.
7. Finish. NestJS creates and dispatches downstream logical runs after accepting the result.

n8n does not calculate the score or reinterpret NestJS's outcome.

## CRM synchronization

For HOT/QUALIFIED leads, retrieve CRM context, find the HubSpot contact by normalized email before creating it, find the company by normalized domain before creating it when the domain is present, update only approved mapped properties, associate records, and callback with `CRM_SYNC_COMPLETED`. Use search/upsert or provider-supported idempotency so a retry cannot create duplicate CRM records.
HubSpot mapping is: `firstName -> firstname`, `lastName -> lastname`, `email -> email`, `phone -> phone`, `companyName -> company`, `requestedService -> ai_requested_service`, `qualificationTier -> ai_qualification_tier`, `finalScore -> ai_qualification_score`, `budgetRange -> ai_budget_range`, `timeline -> ai_timeline`, `requestSummary -> ai_request_summary`, and `leadSource -> lead_source` with value `AI Lead Automation Demo`.
Company creation occurs only when the normalized domain is present and no matching HubSpot company exists.

## Follow-up generation

For HOT/QUALIFIED leads, retrieve follow-up context, generate a grounded draft, validate a subject of 1–120 characters and a body of 1–4000 characters, include configured `aiModel` and `promptVersion`, and callback with `FOLLOW_UP_GENERATED`. The draft must not invent pricing, guarantees, delivery commitments, previous conversations, or client results. NestJS stores exactly one draft per workflow run; the MVP does not send it.

## Sales notification

For HOT/QUALIFIED leads, retrieve notification context and send a bounded/redacted message to `SLACK_SALES_CHANNEL_ID`, then callback with `SALES_NOTIFICATION_COMPLETED`. `HOT` uses priority `HIGH`; `QUALIFIED` uses priority `NORMAL`. The message contains company, requested service, score, AI confidence, budget, timeline, short request summary, HubSpot link/ID when available, internal lead reference/link when configured, and `workflowRunId`. `NEEDS_REVIEW` and `LOW_FIT` do not use this workflow.
Slack delivery is not exactly-once. An ambiguous network failure may mean Slack accepted the message without confirmation; use bounded retries, include `workflowRunId` operationally where practical, and expose bounded ambiguous failure for investigation rather than retrying indefinitely.

## Failure path

When an attempt cannot complete, post:

```json
{
  "externalExecutionId":"n8n-execution-id",
  "errorCode":"NETWORK_TIMEOUT",
  "attemptNumber":1,
  "message":"Sanitized error summary",
  "retryable":true
}
```

to the failure endpoint. The `attemptNumber` must match the current logical attempt. The `retryable` value is advisory; NestJS applies the canonical retry policy and error taxonomy.

## HTTP response behavior

```text
2xx -> callback accepted or accepted equivalent duplicate
400 -> invalid callback; do not retry unchanged
401/403 -> auth/configuration problem; stop and alert
404 -> unknown logical run; stop and alert
409 -> conflicting callback or invalid state; do not automatically retry
5xx/network -> bounded retry may be used
```

An equivalent callback is `200`, never `409`. A stale attempt returns `409 STALE_WORKFLOW_ATTEMPT`; an equivalent successful callback for an already-succeeded logical workflow returns `200 duplicate:true`. n8n must surface other `409` responses for operational review rather than loop.

## Identity and secrets

`workflowRunId` and the idempotency key remain stable across retries. A new n8n execution may receive a different `externalExecutionId`; NestJS stores the latest accepted/current ID and prior IDs belong in audit metadata. Provider secrets are configured as n8n credentials or secret configuration and are not hard-coded.

