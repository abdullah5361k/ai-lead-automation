# Product Specification: AI Inbound Lead Qualification and Sales Routing System

## Purpose

This system captures inbound B2B service enquiries, qualifies them with structured AI interpretation plus deterministic business rules, routes them to the appropriate sales path, and preserves state for human review and recovery.

## Problem and goals

A service company currently relies on people to read each enquiry, decide whether it is relevant, update the CRM, notify sales, and draft a response. The system reduces this repetitive work while keeping decisions auditable.

The MVP must:

- validate and normalize inbound enquiries;
- prevent exact duplicates;
- persist canonical state in PostgreSQL;
- use AI for bounded interpretation, not final decisions;
- calculate score and tier in NestJS;
- route qualified leads to HubSpot, a follow-up draft, and Slack;
- send uncertain leads to human review;
- preserve qualification, workflow, and audit history;
- recover safely from provider failures and duplicate callbacks.

## Non-goals

Mass prospecting, scraping, LinkedIn/WhatsApp/voice automation, automatic email sending, multi-CRM abstraction, RAG, multi-agent orchestration, and public exposure of internal lead state are out of scope.

## Actors

- **Prospect:** submits the public lead form.
- **Administrator:** authenticates to the internal dashboard, reviews uncertain leads, and retries eligible failed workflows.
- **NestJS:** owns validation, persistence, scoring, state transitions, authentication, authorization, and callback decisions.
- **n8n:** orchestrates provider calls and reports results; it does not own business rules.

## Lead form

Required fields: `firstName`, `lastName`, `email`, `companyName`, `companyWebsite`, `industry`, `companySize`, `requestedService`, `budgetRange`, `timeline`, and `projectDescription`.

Optional field: `phone`.

The backend is authoritative for validation. Frontend validation is only a usability aid.

## Public acknowledgement contract

New lead: `201 Created`.

```json
{
  "id": "lead-uuid",
  "accepted": true,
  "duplicate": false
}
```

Exact duplicate within 24 hours: `200 OK`.

```json
{
  "id": "existing-lead-uuid",
  "accepted": true,
  "duplicate": true
}
```

The public response never exposes `processingStatus`, `qualificationTier`, score, AI output, flags, workflow IDs, or provider identifiers. A duplicate may already be complete or failed, so a fixed public status would be misleading.

## Qualification outcomes

```text
80–100 -> HOT
65–79  -> QUALIFIED
45–64  -> NEEDS_REVIEW
0–44   -> LOW_FIT
```

`UNASSESSED` is the initial state before valid qualification. Any successfully validated AI qualification with confidence below `0.70` forces `NEEDS_REVIEW` even when the raw score is high. Material contradictions and other review-required rules also force `NEEDS_REVIEW`.

## Routing

| Tier | Route |
|---|---|
| `HOT` | CRM sync, follow-up draft, sales notification |
| `QUALIFIED` | CRM sync, follow-up draft, sales notification |
| `NEEDS_REVIEW` | Internal human review queue |
| `LOW_FIT` | Persist and complete without normal downstream side effects |

For `HOT` and `QUALIFIED`, `CRM_SYNC`, `FOLLOW_UP_GENERATION`, and `SALES_NOTIFICATION` are all required before the lead becomes complete. NestJS creates and dispatches these logical runs; n8n does not trigger other n8n application workflows.

## Human review

The queue shows the original enquiry, latest AI interpretation, score breakdown, confidence, flags, and current processing state. An administrator may choose `HOT`, `QUALIFIED`, or `LOW_FIT` and must provide a reason. Automated recommendations and scores remain historical records. When a human review completes, unresolved `REVIEW_REQUIRED` flags for that qualification are resolved by the reviewing administrator and remain auditable.

## Success criteria

A valid lead can be accepted or deduplicated, processed asynchronously, routed or reviewed, and recovered from transient failure without inconsistent records or duplicate provider side effects. The system can explain what was submitted, what AI interpreted, how the score was calculated, who made a decision, and which workflow attempts occurred.

