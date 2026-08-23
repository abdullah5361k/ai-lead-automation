-- CreateEnum
CREATE TYPE "admin_role" AS ENUM ('ADMIN');

-- CreateEnum
CREATE TYPE "human_decision" AS ENUM ('HOT', 'QUALIFIED', 'LOW_FIT');

-- CreateTable
CREATE TABLE "admin_users" (
    "id" UUID NOT NULL,
    "email" VARCHAR(254) NOT NULL,
    "password_hash" TEXT NOT NULL,
    "role" "admin_role" NOT NULL DEFAULT 'ADMIN',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "admin_users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lead_reviews" (
    "id" UUID NOT NULL,
    "lead_id" UUID NOT NULL,
    "qualification_id" UUID NOT NULL,
    "automated_tier" "qualification_tier" NOT NULL,
    "calculated_score" SMALLINT NOT NULL,
    "human_decision" "human_decision" NOT NULL,
    "reviewer_id" UUID NOT NULL,
    "reason" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lead_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "admin_users_email_key" ON "admin_users"("email");

-- CreateIndex
CREATE INDEX "lead_reviews_lead_created_idx" ON "lead_reviews"("lead_id", "created_at" DESC);

-- CreateIndex
CREATE INDEX "lead_reviews_qualification_created_idx" ON "lead_reviews"("qualification_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "lead_reviews_qualification_id_key" ON "lead_reviews"("qualification_id");

-- AddForeignKey
ALTER TABLE "qualification_flags" ADD CONSTRAINT "qualification_flags_resolved_by_fkey" FOREIGN KEY ("resolved_by") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_reviews" ADD CONSTRAINT "lead_reviews_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "leads"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_reviews" ADD CONSTRAINT "lead_reviews_qualification_id_fkey" FOREIGN KEY ("qualification_id") REFERENCES "lead_qualifications"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_reviews" ADD CONSTRAINT "lead_reviews_reviewer_id_fkey" FOREIGN KEY ("reviewer_id") REFERENCES "admin_users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
