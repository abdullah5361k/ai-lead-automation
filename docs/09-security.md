# Security Specification: AI Inbound Lead Qualification and Sales Routing System

## Objectives

Protect public submission endpoints from abuse, protect internal lead data and provider credentials, restrict administrative actions, and preserve an audit trail without storing unnecessary secrets.

## Authentication

The MVP has no public registration. Administrators are provisioned out of band in `admin_users` with a strong password hash. Passwords are never stored or logged in plaintext.

`POST /api/auth/login` issues an HS256 JWT admin session in an `HttpOnly` cookie named `admin_session`. The session lifetime is 8 hours and claims are `sub`, `role`, `iat`, `exp`, `iss=ai-lead-automation-api`, and `aud=ai-lead-automation-admin`. The cookie uses `HttpOnly=true`, `SameSite=Strict`, `Path=/`, and `Secure=true` in deployed HTTPS environments. There are no refresh tokens or public registration.

`POST /api/auth/logout` clears the same cookie using the same relevant attributes and returns `204 No Content`. There is no server-side refresh-token/session database in the MVP.

Calls to `/internal/*` use HMAC-SHA256 service authentication with `X-Service-Id`, `X-Timestamp`, `X-Request-Id`, and lowercase-hex `X-Signature`. The signature covers method, path, timestamp, request ID, and SHA-256 raw body joined by newlines; GET uses the empty-body hash. Timestamp tolerance is 5 minutes, comparison is timing-safe, and directional secrets are `NESTJS_TO_N8N_SIGNING_SECRET` and `N8N_TO_NESTJS_SIGNING_SECRET` where applicable.

## Authorization

Every admin endpoint requires an authenticated active user with role `ADMIN`. Deactivated users fail authorization even if an old token has not expired. Public callers cannot access internal context, callbacks, audit data, or provider identifiers.

## Input protection

- Validate every body with explicit DTO/schema validation.
- Enforce the public limits: firstName/lastName 1–100, email maximum 254 with valid syntax, phone optional maximum 50, companyName 1–200, companyWebsite maximum 500, industry 1–100, projectDescription 30–5000, and JSON body maximum 16 KB. Enum fields accept only documented values.
- Normalize email and comparison fields before duplicate logic.
- Treat all submitted text as untrusted.
- Escape text in the dashboard and Slack messages.
- Use parameterized Prisma queries.

## Browser and session protections

Because admin authentication uses an HttpOnly cookie, use `SameSite=Strict` and enforce an approved `Origin` on every state-changing admin request. Configure an explicit allowed application origin and never use wildcard CORS with credentials. A later cross-site architecture requires a specification change and a dedicated CSRF-token strategy. Apply the rate limits below and generic invalid-credential responses. Never put session tokens in URLs, local storage, or response bodies.

## Secrets and providers

OpenAI, HubSpot, Slack, n8n, database, and session-signing secrets come from environment or a secret manager. They must not be committed, embedded in frontend code, or included in fixtures. The browser never calls providers with server credentials.

## Data minimization

Send only the minimum context needed by each provider. Do not send admin credentials, unrelated leads, audit history, or service tokens to OpenAI. Slack messages contain operationally useful summaries, not unnecessary personal data.

## Callback and database security

Internal callbacks require HMAC service authentication, strict method/route validation, bounded bodies, schema validation, and `attemptNumber` validation. A known lead ID is not enough to trust a callback: NestJS validates logical run, mapped event type, current state, current attempt, provider versions, and result fingerprint before writing.

Use a dedicated database runtime user, keep migration credentials separate where practical, enforce foreign keys/check constraints, and give the frontend no direct database access. The deployed PostgreSQL instance uses managed/encrypted daily backups with minimum 7-day retention and one successful restore verification before public release. Operational targets are RPO <= 24 hours and RTO <= 4 hours; these are project targets, not a commercial SLA.

## Error and logging policy

Public errors are stable and generic. The authoritative error vocabulary is defined below and is used consistently in API responses, audit records, retry classification, and logs. Internal logs may contain correlation/workflow IDs and sanitized provider status. Never log passwords, cookies, bearer tokens, service tokens, or raw authorization headers.

## Acceptance criteria

Unauthenticated users cannot access admin/internal endpoints; inactive admins cannot act; logout clears the session cookie; secrets are absent from bundles, repository files, responses, and logs; invalid/oversized input is rejected early; callback authentication and CSRF defenses are tested.
## Rate limiting
`POST /api/leads`: 5 submissions per 10 minutes per source IP, evaluated before the general public bucket.
General unauthenticated public API: 60 requests per minute per source IP.
The lead endpoint consumes both buckets when allowed; a lead-specific denial does not consume the general bucket. `/api/auth/*`, `/api/admin/*`, `/internal/*`, `/health`, and `/ready` are excluded from the general public bucket and have their own controls where applicable.
`POST /api/auth/login`: 5 failed attempts per 15 minutes per source IP plus normalized email.
Authenticated admin API: 120 requests per minute per authenticated admin identity plus source IP.
Values remain configurable. Redis is not required for the single-instance MVP.
## Canonical error taxonomy
VALIDATION_ERROR
UNAUTHORIZED
FORBIDDEN
NOT_FOUND
CONFLICT
RATE_LIMIT_EXCEEDED
INTERNAL_ERROR
LEAD_NOT_FOUND
WORKFLOW_NOT_FOUND
REVIEW_NOT_ALLOWED
INVALID_REVIEW_DECISION
INVALID_WORKFLOW_RESULT
WORKFLOW_ALREADY_COMPLETED
STALE_WORKFLOW_ATTEMPT
WORKFLOW_DISPATCH_FAILED
WORKFLOW_STALE
WORKFLOW_ATTEMPT_LIMIT_REACHED
NETWORK_TIMEOUT
PROVIDER_RATE_LIMIT
PROVIDER_5XX
PROVIDER_AUTH_ERROR
PROVIDER_VALIDATION_ERROR
OPENAI_TIMEOUT
OPENAI_RATE_LIMIT
OPENAI_PROVIDER_ERROR
INVALID_AI_OUTPUT
HUBSPOT_TIMEOUT
HUBSPOT_RATE_LIMIT
HUBSPOT_PROVIDER_ERROR
HUBSPOT_AUTH_ERROR
SLACK_TIMEOUT
SLACK_RATE_LIMIT
SLACK_PROVIDER_ERROR
SLACK_AUTH_ERROR
INTERNAL_API_UNAVAILABLE
INTERNAL_API_AUTH_ERROR
NestJS maps provider and transport errors to this vocabulary before applying retry policy. These codes are used consistently in API responses, workflow runs, audit records, and logs. Request correlation uses a bounded `X-Request-Id` token for browser/public requests and returns the selected ID in the response; invalid optional IDs are replaced rather than rejected.
