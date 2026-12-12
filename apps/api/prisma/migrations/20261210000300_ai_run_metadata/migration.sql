ALTER TABLE "AgentRun"
  ADD COLUMN "startedAt" TIMESTAMPTZ(3),
  ADD COLUMN "provider" TEXT,
  ADD COLUMN "model" TEXT,
  ADD COLUMN "actorId" TEXT,
  ADD COLUMN "latencyMs" INTEGER,
  ADD COLUMN "errorCode" TEXT,
  ADD COLUMN "tokenUsage" JSONB;
