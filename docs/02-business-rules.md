# Business Rules: AI Inbound Lead Qualification and Sales Routing System

## Decision ownership

```text
AI                 = interpretation and extraction
NestJS             = validation, scoring, policy, and state transitions
n8n                 = orchestration and provider calls
PostgreSQL         = source of truth
```

n8n must not calculate the final score, choose the final tier, or directly mutate canonical business state.

## Normalization and duplicate detection

Before duplicate checking or persistence:

- canonical email is trimmed and lowercased;
- the project description used for duplicate detection is Unicode-normalized consistently, trimmed, collapsed to one space for consecutive whitespace, lowercased, encoded as UTF-8, and hashed with SHA-256;
- the original submitted project description is preserved separately;
- the company domain is derived by trimming the input, temporarily adding `https://` when no scheme is present, accepting only HTTP/HTTPS semantics, lowercasing the hostname, stripping leading `www.`, stripping a trailing dot, and discarding path, query, and fragment.

An exact duplicate matches an existing lead whose `created_at` is greater than or equal to `current_time - 24 hours` on all three values:

```text
normalized email
requested service
normalized project description hash
```

An exact duplicate creates no new lead or qualification run. The system records an audit event and returns the existing ID.

Potential duplicates for the MVP are:

- the same normalized email with a different request within 30 days; or
- the same normalized company domain, requested service, and project-description hash within 30 days with a different email.

These create a `POTENTIAL_DUPLICATE` flag with severity `WARNING` and do not block processing unless another rule requires review. No fuzzy or semantic duplicate similarity is used.

Exact duplicate creation is serialized with a PostgreSQL transaction-level advisory lock derived from `normalizedEmail + requestedService + projectDescriptionHash`. Inside the same transaction, NestJS obtains the lock, checks the 24-hour window, and either returns the existing lead or creates the lead and required local records. Prisma may use parameterized raw PostgreSQL only where necessary for the advisory lock. Redis is not used.

## Score model

| Factor | Maximum | Rule |
|---|---:|---|
| Service fit | 30 | `HIGH=30`, `MEDIUM=15`, `LOW=0` |
| Budget fit | 25 | `ABOVE_15000=25`, `FROM_7500_TO_15000=25`, `FROM_3000_TO_7500=20`, `FROM_1000_TO_3000=10`, `UNDER_1000=3`, `NOT_SURE=10` |
| Buying intent | 20 | `HIGH=20`, `MEDIUM=12`, `LOW=4` |
| Timeline | 10 | `WITHIN_2_WEEKS=10`, `FROM_2_TO_6_WEEKS=10`, `FROM_1_TO_3_MONTHS=7`, `FLEXIBLE=4` |
| Company fit | 10 | The shipped Company Fit matrix is `10 / 8 / 5 / 2 / 0`: 10 when the business email domain matches normalized `companyDomain`; 8 for a commercial request with a company domain and a nonmatching non-personal email domain; 5 for a recognized free/personal email with a valid commercial need; 2 for limited or uncertain business context that is not confirmed non-sales/spam; and 0 for confirmed non-sales/spam or clearly non-commercial, invalid, or unrelated requests. `companySize` receives 0 direct points. |
| Submission quality | 5 | Derived from `problemClarity`: `HIGH=5`, `MEDIUM=3`, `LOW=1` |

The score is an integer from 0 through 100. The form enums above are discrete values, not numeric intervals parsed at runtime. `urgency` and `decisionMakerSignal` are informational and contribute zero points. Unknown information is not automatically rejection.

## Tier and review rules

```text
80–100 -> HOT
65–79  -> QUALIFIED
45–64  -> NEEDS_REVIEW
0–44   -> LOW_FIT
```

Any successfully validated AI qualification with confidence below `0.70`, a material budget/timeline contradiction, a service-description mismatch, an invalid interpretation, or a `REVIEW_REQUIRED` flag overrides `HOT`/`QUALIFIED` to `NEEDS_REVIEW`. Confidence at or above `0.70` permits the normal deterministic rules to continue, but contradictions and other review-required rules still take precedence.

## Processing status completion rules

`qualificationTier` and `processingStatus` are separate fields.

- New accepted lead: `UNASSESSED` + `RECEIVED`.
- Qualification dispatched or running: `PROCESSING`.
- Qualification failure: `FAILED`; tier remains unchanged.
- Valid final `LOW_FIT`: `COMPLETED`.
- Lead requiring human review: `WAITING_FOR_REVIEW`.
- HOT or QUALIFIED while any required downstream workflow is incomplete: `DOWNSTREAM_PROCESSING`.
- Required downstream workflows are `CRM_SYNC`, `FOLLOW_UP_GENERATION`, and `SALES_NOTIFICATION`.
- After every required workflow succeeds: `COMPLETED`.
- If a required downstream workflow fails: `FAILED`; tier remains unchanged.
- After successful recovery and completion of all required workflows: `COMPLETED`.

Therefore `qualificationTier = HOT` with `processingStatus = FAILED` is valid.

## Human review transitions

Only a lead in `WAITING_FOR_REVIEW` is eligible for the normal decision endpoint. The first successful decision wins; a concurrent second decision returns `409`.

- `LOW_FIT`: final tier `LOW_FIT`, status `COMPLETED`.
- `HOT` or `QUALIFIED`: selected final tier, status `DOWNSTREAM_PROCESSING`, and the three required logical runs are created or resumed by NestJS. After a human review completes, unresolved `REVIEW_REQUIRED` flags associated with the reviewed qualification are marked resolved by the current administrator with the current timestamp. `INFO` and `WARNING` flags remain historical.

Human decisions are appended to `lead_reviews`; old records are not edited.

## Workflow and follow-up rules

NestJS creates one logical `LEAD_QUALIFICATION` run for each accepted non-duplicate lead. Each logical run uses the unique idempotency key:

```text
lead:{leadId}:{workflowType}:{workflowVersion}
```

Retries reuse the same `workflowRunId` and idempotency key and increment the attempt number. A deliberate future requalification or regeneration is a new logical operation with a new workflow run identity and a new workflow version for the idempotency key.

After `AI_QUALIFICATION_COMPLETED` is accepted, NestJS creates a `CRM_SYNC` run only for `HOT` or `QUALIFIED`. `NEEDS_REVIEW` creates no normal downstream run and `LOW_FIT` completes. After `CRM_SYNC_COMPLETED` is accepted, NestJS idempotently creates `FOLLOW_UP_GENERATION` and `SALES_NOTIFICATION` runs and dispatches persisted runs after the transaction commits. n8n does not trigger other n8n application workflows.

Follow-up output is stored as exactly one internal draft per logical workflow run; automatic sending is out of scope.
## Flag mapping and lifecycle
AI red flags are advisory. NestJS verifies them against the canonical lead context and maps them deterministically.
`POSSIBLE_BUDGET_CONFLICT` becomes `CONFLICTING_BUDGET_INFORMATION` with `REVIEW_REQUIRED` only when explicit extracted budget contradicts the structured budget.
`POSSIBLE_TIMELINE_CONFLICT` becomes `CONFLICTING_TIMELINE_INFORMATION` with `REVIEW_REQUIRED` only when explicit extracted timeline materially contradicts the structured timeline.
`POSSIBLE_SERVICE_MISMATCH` becomes `SERVICE_SELECTION_MISMATCH` with `REVIEW_REQUIRED` only when described work clearly conflicts with the selected service.
`UNCLEAR_BUSINESS_CONTEXT` becomes `UNCLEAR_BUSINESS_CONTEXT` with `REVIEW_REQUIRED` when automatic company fit cannot be determined safely.
`POSSIBLE_NON_SALES_REQUEST` becomes `NON_SALES_REQUEST` with `WARNING` and `LOW_FIT` only when `serviceMatch=LOW`, `buyingIntent=LOW`, and confidence is at least `0.70`; otherwise it produces `NEEDS_REVIEW`.
`POSSIBLE_SPAM` becomes `POTENTIAL_SPAM` with `WARNING` and `LOW_FIT` only when the submission is clearly semantic spam with confidence at least `0.70`; otherwise it does not independently force `LOW_FIT`.
NestJS creates `LOW_AI_CONFIDENCE` with severity `REVIEW_REQUIRED` whenever confidence is below `0.70`. `INVALID_AI_OUTPUT` is a technical workflow failure and never creates a valid qualification result.
When human review completes, all unresolved `REVIEW_REQUIRED` flags for that qualification are marked resolved with the reviewing administrator and current timestamp. `INFO` and `WARNING` flags remain historical and do not block the completed human decision.
## Final score semantics
`leads.final_score` is the latest accepted deterministic automated score for the lead's current qualification. Human review does not alter it. A deliberate future requalification may update it while historical `lead_qualifications` rows preserve prior scores.
