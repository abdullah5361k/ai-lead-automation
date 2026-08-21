This repository contains an AI-powered inbound lead qualification
and sales-routing system.

Before implementing any feature, read the relevant files under /docs.

Source-of-truth order:

1. docs/01-product-spec.md
2. docs/02-business-rules.md
3. docs/03-architecture.md
4. relevant domain specification
5. existing code

Do not invent missing business requirements.

If requirements conflict or an important decision is unspecified,
stop and report the ambiguity instead of making a product decision.

Implementation rules:

- TypeScript only
- NestJS backend
- Next.js frontend
- PostgreSQL is the system of record
- n8n is orchestration, not the source of truth
- business scoring logic belongs in NestJS
- OpenAI performs interpretation, not final qualification decisions
- external integrations must use adapters/services
- secrets must come from environment variables
- write tests for business-critical logic
- run lint, typecheck and relevant tests before completing a task
