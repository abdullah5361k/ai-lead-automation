# AI Qualification Specification: AI Inbound Lead Qualification and Sales Routing System

## Boundary

OpenAI interprets the submitted context. NestJS validates the output, checks contradictions, calculates the score, and owns the final tier.

## Input

The model receives only the qualification context from NestJS: contact, company, requested service, selected budget/timeline, and original project description. It must not receive credentials, unrelated leads, or internal audit history.

## Structured output

The required schema is:

```json
{
  "serviceMatch":"HIGH|MEDIUM|LOW",
  "buyingIntent":"HIGH|MEDIUM|LOW",
  "problemClarity":"HIGH|MEDIUM|LOW",
  "urgency":"HIGH|MEDIUM|LOW",
  "decisionMakerSignal":"HIGH|MEDIUM|LOW|UNKNOWN",
  "requestSummary":"string",
  "explicitBudgetText":"string|null",
  "explicitTimelineText":"string|null",
  "explicitServiceText":"string|null",
  "redFlags":["POSSIBLE_BUDGET_CONFLICT|POSSIBLE_TIMELINE_CONFLICT|POSSIBLE_SERVICE_MISMATCH|UNCLEAR_BUSINESS_CONTEXT|POSSIBLE_NON_SALES_REQUEST|POSSIBLE_SPAM"],
  "confidence":0.0,
  "aiModel":"string",
  "promptVersion":"string"
}
```

The model must not return `finalScore` or `finalQualificationTier`. `UNKNOWN` is allowed only for `decisionMakerSignal`; `serviceMatch`, `buyingIntent`, `problemClarity`, and `urgency` must be `HIGH`, `MEDIUM`, or `LOW`. Unknown or unsupported enum values, missing fields, out-of-range confidence, overlong summaries, and invalid JSON fail validation.

## Prompt rules

The prompt instructs the model to use only supplied context, distinguish explicit evidence from inference, use `UNKNOWN` only where the output schema explicitly permits `UNKNOWN`, preserve possible contradictions as advisory flags, keep summaries concise, and return exact enum values. A prompt change requires a new `promptVersion`.

## Retries: schema versus transport

These budgets are independent.

### Transport attempts

Network failures, timeouts, temporary provider errors, and rate limits may use up to four transport attempts with bounded backoff. A transport attempt happens because no usable provider response was received.

### Schema attempts

A schema attempt is consumed only after a successful provider response fails structured-output validation. The maximum is two successful provider responses that fail schema validation. Network and transport retries do not consume schema attempts.

Example:

```text
timeout -> transport retry -> successful but schema-invalid response -> schema attempt 1
another successful but schema-invalid response -> schema attempt 2 exhausted
```

The timeout does not consume a schema attempt. A second successful but invalid response exhausts the schema budget. When exhausted, the logical qualification run fails with stable error `INVALID_AI_OUTPUT`; it is not converted to `LOW_FIT` and does not create a valid qualification result.

## Deterministic scoring and flags

NestJS maps the validated interpretation into the 100-point model in `02-business-rules.md`. Any validated confidence below `0.70` creates `LOW_AI_CONFIDENCE` with severity `REVIEW_REQUIRED` and forces `NEEDS_REVIEW`. Contradictions and other flags are mapped using the deterministic rules in `02-business-rules.md`; AI red flags are advisory and do not directly set score or tier. The score breakdown, model, prompt version, and rules version are persisted in a new `lead_qualifications` row. Historical rows are not overwritten.

NestJS/application configuration and the workflow version are authoritative for `aiModel` and `promptVersion`. Values returned by the qualification workflow must match the configured expected versions; mismatches fail with `400 INVALID_WORKFLOW_RESULT`. Provider-supplied version metadata is not blindly trusted.

## Privacy

Send the minimum necessary context. Do not store hidden chain-of-thought or provider secrets. Store only the bounded output and operational metadata needed to explain the decision.

