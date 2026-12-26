CREATE TABLE "LiveSession" (
    "id" TEXT NOT NULL,
    "runId" TEXT,
    "arm" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "participant" TEXT NOT NULL,
    "order" INTEGER,
    "roomName" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RESERVED',
    "sessionSeconds" INTEGER NOT NULL,
    "workerRegion" TEXT NOT NULL,
    "reservedMicros" INTEGER NOT NULL,
    "costMicros" INTEGER,
    "recordingOptIn" BOOLEAN NOT NULL DEFAULT false,
    "endReason" TEXT,
    "transcript" TEXT,
    "metrics" TEXT,
    "rating" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "endedAt" TIMESTAMP(3),

    CONSTRAINT "LiveSession_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "LiveSession_roomName_key" ON "LiveSession"("roomName");
CREATE INDEX "LiveSession_participant_createdAt_idx" ON "LiveSession"("participant", "createdAt");
CREATE INDEX "LiveSession_provider_createdAt_idx" ON "LiveSession"("provider", "createdAt");
CREATE INDEX "LiveSession_status_createdAt_idx" ON "LiveSession"("status", "createdAt");

ALTER TABLE "LiveSession" ADD CONSTRAINT "LiveSession_runId_fkey"
    FOREIGN KEY ("runId") REFERENCES "ExperimentRun"("id") ON DELETE SET NULL ON UPDATE CASCADE;
