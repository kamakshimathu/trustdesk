ALTER TYPE "RunStatus" ADD VALUE 'partially_completed';

ALTER TABLE "EvalRun"
  ADD COLUMN "dataset" TEXT NOT NULL DEFAULT 'official',
  ADD COLUMN "datasetRevision" TEXT,
  ADD COLUMN "provider" TEXT,
  ADD COLUMN "model" TEXT,
  ADD COLUMN "mode" TEXT,
  ADD COLUMN "processedCases" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "completedCases" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "requestCount" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "durationMs" INTEGER,
  ADD COLUMN "failureCode" TEXT,
  ADD COLUMN "tokenUsage" JSONB;

CREATE UNIQUE INDEX "EvalRun_single_active_idx" ON "EvalRun" ((true))
  WHERE "status" IN ('queued', 'running');

ALTER TABLE "EvalResult" ADD COLUMN "officialCaseId" TEXT;
UPDATE "EvalResult" SET "officialCaseId" = "caseId";
ALTER TABLE "EvalResult"
  ADD CONSTRAINT "EvalResult_officialCaseId_fkey"
  FOREIGN KEY ("officialCaseId") REFERENCES "EvalCase"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "EvalResult" DROP CONSTRAINT "EvalResult_caseId_fkey";
CREATE INDEX "EvalResult_officialCaseId_idx" ON "EvalResult" ("officialCaseId");
