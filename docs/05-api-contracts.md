# API Contracts: AI Inbound Lead Qualification and Sales Routing System

## Conventions

Public/admin APIs use `/api`. Service-to-service APIs use `/internal` and require internal authentication. IDs are UUIDs unless explicitly identified as provider values.

Application errors use:

```json
{
  "error": {
    "code": "VALIDATION_ERROR",
    "message": "The request contains invalid fields.",
    "details": []
  }
}
```

## Public lead endpoint

### `POST /api/leads`

Public, rate-limited, and backend-validated. The body contains the lead form fields from `01-product-spec.md` and accepts only the documented enum values.

Limits: `firstName` and `lastName` 1–100 characters; `email` maximum 254 characters with valid email syntax; `phone` optional and maximum 50 characters; `companyName` 1–200; `companyWebsite` maximum 500 and parseable as an HTTP/HTTPS-style company URL/domain; `industry` 1–100; `projectDescription` 30–5000. The JSON body is limited to 16 KB. Phone is stored as trimmed text and the application does not fetch the company URL.

New lead: `201 Created`.

```json
{"id":"lead-uuid","accepted":true,"duplicate":false}
```

Exact duplicate: `200 OK`.

```json
{"id":"existing-lead-uuid","accepted":true,"duplicate":true}
```

No public response contains score, tier, processing status, AI output, flags, workflow IDs, or provider IDs. Invalid input returns `400 VALIDATION_ERROR`.

### Liveness and readiness

`GET /health` is an unauthenticated liveness endpoint and returns `200` with
`{"status":"ok"}`. `GET /ready` checks PostgreSQL only and returns `200` with
`{"status":"ready","database":"up"}` when available, or `503` with
`{"status":"not_ready","database":"down"}` when unavailable. Neither route
checks external providers or consumes public rate-limit buckets.

## Admin authentication

### `POST /api/auth/login`

Request:

```json
{"email":"admin@example.com","password":"user-password"}
```

Successful login returns `204 No Content` and sets an `HttpOnly` `admin_session` cookie containing an HS256 JWT with claims `sub`, `role`, `iat`, `exp`, `iss=ai-lead-automation-api`, and `aud=ai-lead-automation-admin`. The session lifetime is 8 hours. Passwords use Argon2id and have a minimum length of 14 characters. Invalid credentials return `401` without revealing whether the email exists.

### `POST /api/auth/logout`

Requires an admin session if present. Clears `admin_session` using `HttpOnly=true`, `SameSite=Strict`, `Path=/`, and matching `Secure` settings. Returns `204 No Content`. The MVP has no server-side refresh-token/session database; logout removes the browser cookie.

## Internal context endpoints

All require internal service authentication.

```text
GET /internal/leads/:leadId/qualification-context
GET /internal/leads/:leadId/crm-context
GET /internal/leads/:leadId/follow-up-context
GET /internal/leads/:leadId/notification-context
```

They return only the exact minimum canonical data defined in the context schemas below. Missing lead returns `404 LEAD_NOT_FOUND`; ineligible downstream state returns `409 CONFLICT`.

## Workflow trigger

NestJS starts n8n with:

```json
{"leadId":"lead-uuid","workflowRunId":"workflow-run-uuid","attemptNumber":1}
```

The payload is intentionally minimal; n8n retrieves canonical context afterward.

## Workflow result callback

### `POST /internal/workflows/:workflowRunId/result`

```json
{
  "type":"AI_QUALIFICATION_COMPLETED",
  "externalExecutionId":"n8n-execution-id",
  "attemptNumber":1,
  "payload":{}
}
```

The callback event must match the logical workflow using this mapping:

```text
LEAD_QUALIFICATION -> AI_QUALIFICATION_COMPLETED
CRM_SYNC -> CRM_SYNC_COMPLETED
FOLLOW_UP_GENERATION -> FOLLOW_UP_GENERATED
SALES_NOTIFICATION -> SALES_NOTIFICATION_COMPLETED
```

Other mappings are rejected with `400 INVALID_WORKFLOW_RESULT`. The endpoint validates the run, current state, `attemptNumber`, schema, authoritative provider versions, and result fingerprint. `attemptNumber` must equal the run's current `attempt_count`; an older attempt returns `409 STALE_WORKFLOW_ATTEMPT` unless it is an equivalent successful callback for an already-succeeded run, which returns `200 duplicate:true`.

AI payload:

```json
{
  "serviceMatch":"HIGH",
  "buyingIntent":"HIGH",
  "problemClarity":"HIGH",
  "urgency":"MEDIUM",
  "decisionMakerSignal":"MEDIUM",
  "requestSummary":"The company wants to automate inbound lead qualification.",
  "explicitBudgetText":null,
  "explicitTimelineText":null,
  "explicitServiceText":"automate inbound lead qualification",
  "redFlags":[],
  "confidence":0.91,
  "aiModel":"configured-model-name",
  "promptVersion":"lead-qualification-v1"
}
```

The payload must not contain `finalScore` or `finalQualificationTier`.

Other payloads:

```json
{"type":"CRM_SYNC_COMPLETED","payload":{"hubspotContactId":"123","hubspotCompanyId":"456"}}
{"type":"FOLLOW_UP_GENERATED","payload":{"subject":"Re: Your enquiry","body":"Hi Sarah, ...","aiModel":"configured-follow-up-model","promptVersion":"lead-follow-up-v1"}}
{"type":"SALES_NOTIFICATION_COMPLETED","payload":{"provider":"SLACK","messageId":"optional-id"}}
```

Equivalent callback after success: `200` with `{"accepted":true,"duplicate":true}`. A materially different fingerprint for an already-successful logical workflow returns `409 WORKFLOW_ALREADY_COMPLETED`; never overwrite the prior result. Invalid result or provider-version mismatch returns `400 INVALID_WORKFLOW_RESULT`.

## Workflow failure callback

### `POST /internal/workflows/:workflowRunId/failure`

```json
{
  "externalExecutionId":"987654",
  "attemptNumber":1,
  "errorCode":"OPENAI_TIMEOUT",
  "message":"Sanitized error summary",
  "retryable":true
}
```

`retryable` is advisory; NestJS applies the authoritative policy using the canonical error taxonomy. `attemptNumber` must equal the run's current `attempt_count`; an older attempt returns `409 STALE_WORKFLOW_ATTEMPT`. Accepted recording returns `200` with `{"accepted":true,"status":"FAILED"}`.

## Admin review and lead endpoints

```text
GET  /api/admin/reviews
GET  /api/admin/reviews/:leadId
GET  /api/admin/leads/:leadId
POST /api/admin/reviews/:leadId/decision
POST /api/admin/workflows/:workflowRunId/retry
GET  /api/admin/workflows/:workflowRunId
```

All require an active `ADMIN` session. Review decision body:

```json
{"qualificationId":"qualification-uuid","decision":"QUALIFIED","reason":"Clear commercial request despite missing budget detail."}
```

Allowed decisions are `HOT`, `QUALIFIED`, and `LOW_FIT`. Success returns `200` with `leadId`, `qualificationTier`, and `processingStatus`. The decision resolves unresolved `REVIEW_REQUIRED` flags for the reviewed qualification. A concurrent or no-longer-eligible decision returns `409 REVIEW_NOT_ALLOWED`.

Retry is allowed only for an eligible failed run and returns `202`. The request
body is empty; all workflow identity and retry authority comes from the locked
PostgreSQL row:

```json
{"workflowRunId":"workflow-run-uuid","status":"PENDING"}
```

Already successful returns `409 WORKFLOW_ALREADY_COMPLETED`; an unknown run
returns `404 WORKFLOW_NOT_FOUND`; an exhausted run returns
`409 WORKFLOW_ATTEMPT_LIMIT_REACHED`; pending, running, non-retryable, unsafe,
ambiguous, or stale-external runs return `409 CONFLICT` or the more specific
canonical conflict code where defined. The retry reuses the same logical row,
workflow version, and idempotency key.

## Exact internal context response schemas

Each context endpoint returns only these canonical fields and no raw provider payloads:

### `qualification-context`

```text
leadId, firstName, lastName, email, phone, companyName, companyWebsite,
industry, companySize, requestedService, budgetRange, timeline,
projectDescription
```

### `crm-context`

```text
leadId, firstName, lastName, email, phone, companyName, companyDomain,
requestedService, budgetRange, timeline, qualificationTier, finalScore,
requestSummary, leadSource
```

### `follow-up-context`

```text
leadId, firstName, lastName, companyName, requestedService, budgetRange,
timeline, projectDescription, requestSummary
```

### `notification-context`

```text
leadId, companyName, requestedService, finalScore, aiConfidence,
budgetRange, timeline, requestSummary, hubspotContactId,
hubspotCompanyId, internalLeadReference, workflowRunId

```

Missing lead and ineligible-state errors use the codes defined above.

## Admin response schemas

### `GET /api/admin/reviews`

Returns `200` with:

```text
items: [{leadId, companyName, requestedService, qualificationTier,
processingStatus, totalScore, aiConfidence, flags}]
```

### `GET /api/admin/reviews/:leadId`

Returns the original lead/enquiry, latest qualification, AI interpretation, confidence, deterministic score breakdown, total score, automated tier, qualification flags, and current processing state.

### `GET /api/admin/leads/:leadId`

Returns the review detail fields plus current qualification tier, processing status, workflow run history, latest follow-up draft, audit history, and latest review when present. Raw third-party provider payloads are excluded.

### `GET /api/admin/workflows/:workflowRunId`

Returns `workflowRunId`, `leadId`, `workflowType`, `workflowVersion`, `status`,
`attemptCount`, `maxAttempts`, `externalExecutionId`, `resultFingerprint`,
error fields, timestamps, `retryEligible`, and a sanitized
`retryBlockedReason`. The retry reason is an operational classification such as
`ATTEMPT_LIMIT_REACHED`, `WORKFLOW_NOT_FAILED`, `NON_RETRYABLE_FAILURE`,
`AMBIGUOUS_DELIVERY`, or `STALE_EXTERNAL_EXECUTION`; provider payloads and raw
stack traces are never returned.

### Review decision response

```json
{"leadId":"lead-uuid","qualificationTier":"QUALIFIED","processingStatus":"DOWNSTREAM_PROCESSING"}
```

The decision body requires a non-empty reason and uses only `HOT`, `QUALIFIED`, or `LOW_FIT`.

## Internal service authentication

All NestJS-to-n8n context, trigger, result, and failure requests use HMAC-SHA256 service authentication.

Headers:

```text
X-Service-Id
X-Timestamp
X-Request-Id
X-Signature
```

Signature encoding is lowercase hexadecimal. The canonical signature input is:

```text
HTTP_METHOD
REQUEST_PATH
TIMESTAMP
REQUEST_ID
SHA256_RAW_BODY
```

The lines are joined with newline characters. GET requests use SHA-256 of an empty body. Timestamp tolerance is 5 minutes and comparisons are timing-safe. Directional secrets are `NESTJS_TO_N8N_SIGNING_SECRET` and `N8N_TO_NESTJS_SIGNING_SECRET` where applicable. `attemptNumber` remains in the signed request body.
## Callback fingerprint canonicalization
Use SHA-256 over canonical JSON containing only the accepted business result. Sort object keys, preserve nulls, trim strings, normalize CRLF to LF, and sort order-insensitive arrays such as `redFlags`. Exclude externalExecutionId, request ID, timestamps, and attempt count.
`AI_QUALIFICATION_COMPLETED`: all validated interpretation fields, confidence, and sorted redFlags.
`CRM_SYNC_COMPLETED`: hubspotContactId and hubspotCompanyId.
`FOLLOW_UP_GENERATED`: normalized subject and body.
`SALES_NOTIFICATION_COMPLETED`: provider and messageId, preserving null.
Do not include transport metadata in any fingerprint. A materially different fingerprint for an already-successful logical workflow returns `409`.
