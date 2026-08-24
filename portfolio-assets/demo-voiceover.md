# AI Lead Automation — Demo Voice-over

Target duration: approximately 75 seconds. Read at a calm, conversational pace.

This system turns a new sales enquiry into a structured, reviewable sales
process. We start with a prospective customer sharing the details of a real
business problem through a simple public form.

The request is accepted safely, then an AI model interprets the enquiry. The
final qualification decision stays deterministic and inside the application,
so the score and routing rules remain consistent and explainable.

When the request is clear, the system continues automatically: it synchronizes
the lead to the CRM, prepares a personalized follow-up draft, and notifies the
sales team in Slack. Each step is stored as a durable workflow run, so the
pipeline can recover after interruptions and every external action remains
traceable.

Uncertain requests do not disappear into an opaque automation. They enter a
human review queue with the enquiry, score, confidence, interpretation, and
flags visible together. An authorized reviewer can choose the final route and
continue the same downstream pipeline when appropriate.

The operational screens also make failure behavior explicit. A definitive
technical failure can be retried using the same logical workflow run, while an
ambiguous Slack delivery is deliberately blocked because the message may
already have arrived. That balance—automation where it is safe, human control
where it matters—is the core of AI Lead Automation.
