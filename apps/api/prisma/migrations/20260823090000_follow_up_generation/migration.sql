-- CreateTable
CREATE TABLE "follow_up_drafts" (
    "id" UUID NOT NULL,
    "lead_id" UUID NOT NULL,
    "workflow_run_id" UUID NOT NULL,
    "subject" VARCHAR(120) NOT NULL,
    "body" TEXT NOT NULL,
    "ai_model" VARCHAR(255) NOT NULL,
    "prompt_version" VARCHAR(255) NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "follow_up_drafts_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "follow_up_drafts_workflow_run_id_key" ON "follow_up_drafts"("workflow_run_id");

-- AddForeignKey
ALTER TABLE "follow_up_drafts" ADD CONSTRAINT "follow_up_drafts_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "follow_up_drafts" ADD CONSTRAINT "follow_up_drafts_workflow_run_id_fkey" FOREIGN KEY ("workflow_run_id") REFERENCES "workflow_runs"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Prisma does not express these scalar CHECK constraints in the schema DSL.
ALTER TABLE "follow_up_drafts"
  ADD CONSTRAINT "follow_up_drafts_subject_length_check"
    CHECK (char_length("subject") BETWEEN 1 AND 120),
  ADD CONSTRAINT "follow_up_drafts_body_length_check"
    CHECK (char_length("body") BETWEEN 1 AND 4000);
