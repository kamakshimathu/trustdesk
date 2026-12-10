ALTER TABLE "ToolAction"
  ADD COLUMN "requestedBy" TEXT,
  ADD COLUMN "executedBy" TEXT,
  ADD COLUMN "sourceDraftId" TEXT,
  ADD COLUMN "policyBasis" TEXT,
  ADD COLUMN "lastExecutionAttemptAt" TIMESTAMPTZ(3),
  ADD COLUMN "lastExecutionFailure" TEXT;

CREATE INDEX "ToolAction_sourceDraftId_idx" ON "ToolAction" ("sourceDraftId");

ALTER TABLE "ToolAction"
  ADD CONSTRAINT "ToolAction_sourceDraftId_fkey"
  FOREIGN KEY ("sourceDraftId") REFERENCES "DraftReply" ("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "ToolAction"
  ADD CONSTRAINT "ToolAction_executed_has_result"
  CHECK ("status" <> 'executed' OR (
    "result" IS NOT NULL AND jsonb_typeof("result") = 'object' AND "executedAt" IS NOT NULL
  ))
  NOT VALID;
