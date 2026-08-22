-- CreateEnum
CREATE TYPE "qualification_tier" AS ENUM ('UNASSESSED', 'HOT', 'QUALIFIED', 'NEEDS_REVIEW', 'LOW_FIT');

-- CreateEnum
CREATE TYPE "processing_status" AS ENUM ('RECEIVED', 'PROCESSING', 'WAITING_FOR_REVIEW', 'DOWNSTREAM_PROCESSING', 'COMPLETED', 'FAILED');

-- CreateEnum
CREATE TYPE "requested_service" AS ENUM ('AI_AUTOMATION', 'API_INTEGRATION', 'INTERNAL_SYSTEM', 'AI_PRODUCT_FEATURE', 'OTHER');

-- CreateEnum
CREATE TYPE "budget_range" AS ENUM ('UNDER_1000', 'FROM_1000_TO_3000', 'FROM_3000_TO_7500', 'FROM_7500_TO_15000', 'ABOVE_15000', 'NOT_SURE');

-- CreateEnum
CREATE TYPE "timeline" AS ENUM ('WITHIN_2_WEEKS', 'FROM_2_TO_6_WEEKS', 'FROM_1_TO_3_MONTHS', 'FLEXIBLE');

-- CreateEnum
CREATE TYPE "company_size" AS ENUM ('SOLO', 'FROM_2_TO_10', 'FROM_11_TO_50', 'FROM_51_TO_200', 'FROM_201_TO_1000', 'ABOVE_1000', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "workflow_type" AS ENUM ('LEAD_QUALIFICATION', 'CRM_SYNC', 'FOLLOW_UP_GENERATION', 'SALES_NOTIFICATION');

-- CreateEnum
CREATE TYPE "workflow_status" AS ENUM ('PENDING', 'RUNNING', 'SUCCEEDED', 'FAILED');

-- CreateEnum
CREATE TYPE "audit_actor_type" AS ENUM ('SYSTEM');

-- CreateEnum
CREATE TYPE "audit_event_type" AS ENUM ('LEAD_CREATED', 'EXACT_DUPLICATE_DETECTED');

-- CreateTable
CREATE TABLE "leads" (
    "id" UUID NOT NULL,
    "first_name" VARCHAR(100) NOT NULL,
    "last_name" VARCHAR(100) NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "phone" VARCHAR(50),
    "company_name" VARCHAR(200) NOT NULL,
    "company_website" VARCHAR(500) NOT NULL,
    "company_domain" VARCHAR(255) NOT NULL,
    "industry" VARCHAR(100) NOT NULL,
    "company_size" "company_size" NOT NULL,
    "requested_service" "requested_service" NOT NULL,
    "budget_range" "budget_range" NOT NULL,
    "timeline" "timeline" NOT NULL,
    "project_description" TEXT NOT NULL,
    "project_description_hash" VARCHAR(64) NOT NULL,
    "qualification_tier" "qualification_tier" NOT NULL DEFAULT 'UNASSESSED',
    "processing_status" "processing_status" NOT NULL DEFAULT 'RECEIVED',
    "final_score" SMALLINT,
    "hubspot_contact_id" VARCHAR(255),
    "hubspot_company_id" VARCHAR(255),
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "leads_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "workflow_runs" (
    "id" UUID NOT NULL,
    "lead_id" UUID NOT NULL,
    "workflow_type" "workflow_type" NOT NULL,
    "workflow_version" VARCHAR(100) NOT NULL,
    "status" "workflow_status" NOT NULL,
    "idempotency_key" VARCHAR(255) NOT NULL,
    "result_fingerprint" VARCHAR(64),
    "external_execution_id" VARCHAR(255),
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "started_at" TIMESTAMPTZ(6),
    "completed_at" TIMESTAMPTZ(6),
    "last_error_code" VARCHAR(100),
    "last_error_message" TEXT,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "workflow_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "lead_id" UUID,
    "actor_type" "audit_actor_type" NOT NULL,
    "actor_id" UUID,
    "event_type" "audit_event_type" NOT NULL,
    "metadata" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "leads_email_idx" ON "leads"("email");

-- CreateIndex
CREATE INDEX "leads_company_domain_idx" ON "leads"("company_domain");

-- CreateIndex
CREATE INDEX "leads_qualification_tier_idx" ON "leads"("qualification_tier");

-- CreateIndex
CREATE INDEX "leads_processing_status_idx" ON "leads"("processing_status");

-- CreateIndex
CREATE INDEX "leads_created_at_idx" ON "leads"("created_at");

-- CreateIndex
CREATE INDEX "leads_exact_duplicate_lookup_idx" ON "leads"("email", "requested_service", "project_description_hash", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "workflow_runs_idempotency_key_key" ON "workflow_runs"("idempotency_key");

-- CreateIndex
CREATE INDEX "workflow_runs_lead_id_workflow_type_status_idx" ON "workflow_runs"("lead_id", "workflow_type", "status");

-- CreateIndex
CREATE INDEX "audit_logs_lead_id_created_at_idx" ON "audit_logs"("lead_id", "created_at");

-- AddForeignKey
ALTER TABLE "workflow_runs" ADD CONSTRAINT "workflow_runs_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Prisma does not express this scalar CHECK constraint in the schema DSL.
ALTER TABLE "leads" ADD CONSTRAINT "leads_final_score_check" CHECK ("final_score" IS NULL OR ("final_score" >= 0 AND "final_score" <= 100));
