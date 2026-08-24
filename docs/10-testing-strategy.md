# Testing Strategy: AI Inbound Lead Qualification and Sales Routing System

## Objective

Prove that the happy path and the important failure paths preserve business invariants: duplicates, ambiguity, provider failures, retries, callbacks, human review, and authorization.

## Test layers

### Unit

Test exact canonicalization/hash/domain rules, advisory-lock duplicate safety, every deterministic score mapping, threshold mapping, unconditional confidence override, contradiction/flag mappings, processing transitions, canonical result fingerprints per callback type, attempt/stale-callback handling, retry classification, provider-version validation, and DTO/schema validation.

### Integration

Use PostgreSQL and Prisma against a disposable database. Test Prisma Migrate, foreign keys, unique idempotency keys, unique `follow_up_drafts.workflow_run_id`, nullable relationships, score bounds, advisory-lock concurrent submissions, transactional state changes, and persisted-run reconciliation.

### API and workflow contract

Verify method, route, HMAC/cookie authentication, Origin enforcement, status, response body, error code, exact context/admin schemas, and redaction for every endpoint in `05-api-contracts.md`. Mock n8n/providers to test valid callbacks, invalid mappings, stale attempts, provider-version mismatches, equivalent duplicates, conflicting `409` callbacks, and canonical fingerprints.

### End-to-end

Exercise the public API through final processing with mocked OpenAI, HubSpot, Slack, and n8n boundaries.

### Security

Test unauthenticated access, inactive admins, HS256/8-hour cookie claims, logout, SameSite/Origin defense, all configured rate limits, public payload limits, secret redaction, HMAC signatures/timestamp tolerance, and internal service authentication.

## Acceptance matrix

| Scenario | Expected result |
|---|---|
| New valid submission | `201`, `{id, accepted:true, duplicate:false}` |
| Exact duplicate within 24 hours | `200`, existing ID, `duplicate:true` |
| Same email but different request within 30 days | New lead plus `POTENTIAL_DUPLICATE` `WARNING` |
| Invalid input | `400 VALIDATION_ERROR` |
| Deterministic score 92 | `HOT` |
| Deterministic score 70 | `QUALIFIED` |
| Score 55 | `NEEDS_REVIEW` + `WAITING_FOR_REVIEW` |
| Confidence 0.69 with high score | `LOW_AI_CONFIDENCE` `REVIEW_REQUIRED` and `NEEDS_REVIEW` |
| Low-fit result | `LOW_FIT` + `COMPLETED` |
| HOT qualification | `DOWNSTREAM_PROCESSING` + one `CRM_SYNC` run; later CRM success creates follow-up and notification runs |
| Required downstream failure | Tier retained; status `FAILED` |
| Recovered downstream success | Status `COMPLETED` |
| Review QUALIFIED | Append review; `DOWNSTREAM_PROCESSING` |
| Review LOW_FIT | Append review; `COMPLETED` |
| Concurrent review decision | `409`; first wins |
| Equivalent result callback at current attempt or equivalent old success | `200`, `duplicate:true`, no duplicate side effect |
| Conflicting completed callback | `409`, no overwrite, no automatic retry |
| Callback 5xx/network failure | Bounded transport retry allowed |
| AI timeout then valid output | Transport retry only; no schema-attempt consumption |
| Two successful invalid AI outputs | `INVALID_AI_OUTPUT`; no qualification result and no `LOW_FIT` |
| Manual retry of failed run | Same workflowRunId/idempotency key; incremented attempt; new external ID |
| Manual retry of successful run | `409`; no replay |
| Logout | `204`; cookie cleared |

## Invariants

Assert that scores stay 0–100; completed reviews use only allowed decisions and have reasons; resolved flags have an admin resolver and timestamp; logical workflow keys and follow-up drafts are unique; callback event mappings and attempt numbers are enforced; conflicting callbacks do not modify completed results; public responses never expose internal state; `final_score` remains the latest automated score after human review; HOT/QUALIFIED completion requires all three downstream workflow types to succeed; `PENDING` runs are recoverable after restart; Slack is not asserted exactly-once.

## Migration and release checks

Create a clean PostgreSQL database, apply Prisma Migrate migrations, generate the client, seed only safe test data, run the full suite, verify backup/restore before public release, and verify that no test uses production provider secrets or mutates production data. A milestone is not complete until relevant tests and migration checks pass.

