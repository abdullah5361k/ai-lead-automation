-- CreateEnum
CREATE TYPE "signal_level" AS ENUM ('HIGH', 'MEDIUM', 'LOW');

-- CreateEnum
CREATE TYPE "decision_maker_signal" AS ENUM ('HIGH', 'MEDIUM', 'LOW', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "qualification_flag_type" AS ENUM ('LOW_AI_CONFIDENCE', 'POTENTIAL_DUPLICATE', 'SERVICE_SELECTION_MISMATCH', 'CONFLICTING_BUDGET_INFORMATION', 'CONFLICTING_TIMELINE_INFORMATION', 'UNCLEAR_BUSINESS_CONTEXT', 'POTENTIAL_SPAM', 'NON_SALES_REQUEST', 'INVALID_AI_OUTPUT');

-- CreateEnum
CREATE TYPE "qualification_flag_severity" AS ENUM ('INFO', 'WARNING', 'REVIEW_REQUIRED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "audit_event_type" ADD VALUE 'AI_ANALYSIS_COMPLETED';
ALTER TYPE "audit_event_type" ADD VALUE 'QUALIFICATION_CALCULATED';
ALTER TYPE "audit_event_type" ADD VALUE 'QUALIFICATION_FLAG_CREATED';
ALTER TYPE "audit_event_type" ADD VALUE 'HUMAN_REVIEW_REQUESTED';

-- CreateTable
CREATE TABLE "lead_qualifications" (
    "id" UUID NOT NULL,
    "lead_id" UUID NOT NULL,
    "service_match" "signal_level" NOT NULL,
    "buying_intent" "signal_level" NOT NULL,
    "problem_clarity" "signal_level" NOT NULL,
    "urgency" "signal_level" NOT NULL,
    "decision_maker_signal" "decision_maker_signal" NOT NULL,
    "request_summary" VARCHAR(1000) NOT NULL,
    "explicit_budget_text" VARCHAR(500),
    "explicit_timeline_text" VARCHAR(500),
    "explicit_service_text" VARCHAR(500),
    "ai_confidence" DOUBLE PRECISION NOT NULL,
    "service_fit_score" SMALLINT NOT NULL,
    "budget_score" SMALLINT NOT NULL,
    "intent_score" SMALLINT NOT NULL,
    "timeline_score" SMALLINT NOT NULL,
    "company_fit_score" SMALLINT NOT NULL,
    "submission_quality_score" SMALLINT NOT NULL,
    "total_score" SMALLINT NOT NULL,
    "automated_tier" "qualification_tier" NOT NULL,
    "ai_model" VARCHAR(255) NOT NULL,
    "prompt_version" VARCHAR(255) NOT NULL,
    "qualification_rules_version" VARCHAR(255) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lead_qualifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "qualification_flags" (
    "id" UUID NOT NULL,
    "lead_id" UUID NOT NULL,
    "qualification_id" UUID,
    "type" "qualification_flag_type" NOT NULL,
    "severity" "qualification_flag_severity" NOT NULL,
    "description" TEXT NOT NULL,
    "resolved" BOOLEAN NOT NULL DEFAULT false,
    "resolved_by" UUID,
    "resolved_at" TIMESTAMPTZ(6),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "qualification_flags_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "lead_qualifications_latest_idx" ON "lead_qualifications"("lead_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "qualification_flags_unresolved_idx" ON "qualification_flags"("lead_id", "resolved");

-- AddForeignKey
ALTER TABLE "lead_qualifications" ADD CONSTRAINT "lead_qualifications_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qualification_flags" ADD CONSTRAINT "qualification_flags_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qualification_flags" ADD CONSTRAINT "qualification_flags_qualification_id_fkey" FOREIGN KEY ("qualification_id") REFERENCES "lead_qualifications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


ALTER TABLE "lead_qualifications"
  ADD CONSTRAINT "lead_qualifications_request_summary_length_check"
    CHECK (char_length("request_summary") BETWEEN 1 AND 1000),
  ADD CONSTRAINT "lead_qualifications_explicit_budget_length_check"
    CHECK ("explicit_budget_text" IS NULL OR char_length("explicit_budget_text") BETWEEN 1 AND 500),
  ADD CONSTRAINT "lead_qualifications_explicit_timeline_length_check"
    CHECK ("explicit_timeline_text" IS NULL OR char_length("explicit_timeline_text") BETWEEN 1 AND 500),
  ADD CONSTRAINT "lead_qualifications_explicit_service_length_check"
    CHECK ("explicit_service_text" IS NULL OR char_length("explicit_service_text") BETWEEN 1 AND 500),
  ADD CONSTRAINT "lead_qualifications_confidence_check"
    CHECK ("ai_confidence" >= 0 AND "ai_confidence" <= 1),
  ADD CONSTRAINT "lead_qualifications_service_score_check"
    CHECK ("service_fit_score" BETWEEN 0 AND 30),
  ADD CONSTRAINT "lead_qualifications_budget_score_check"
    CHECK ("budget_score" BETWEEN 0 AND 25),
  ADD CONSTRAINT "lead_qualifications_intent_score_check"
    CHECK ("intent_score" BETWEEN 0 AND 20),
  ADD CONSTRAINT "lead_qualifications_timeline_score_check"
    CHECK ("timeline_score" BETWEEN 0 AND 10),
  ADD CONSTRAINT "lead_qualifications_company_score_check"
    CHECK ("company_fit_score" BETWEEN 0 AND 10),
  ADD CONSTRAINT "lead_qualifications_submission_quality_score_check"
    CHECK ("submission_quality_score" BETWEEN 0 AND 5),
  ADD CONSTRAINT "lead_qualifications_total_score_check"
    CHECK ("total_score" BETWEEN 0 AND 100),
  ADD CONSTRAINT "lead_qualifications_automated_tier_check"
    CHECK ("automated_tier" <> 'UNASSESSED');
