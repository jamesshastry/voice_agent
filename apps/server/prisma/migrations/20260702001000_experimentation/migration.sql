-- CreateTable
CREATE TABLE "ExperimentRun" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "mode" TEXT NOT NULL,
    "manifest" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "completedAt" TIMESTAMP(3),

    CONSTRAINT "ExperimentRun_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExperimentTurnMetric" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "scenario" TEXT NOT NULL,
    "arm" TEXT NOT NULL,
    "turnIndex" INTEGER NOT NULL,
    "sampleIndex" INTEGER NOT NULL,
    "path" TEXT NOT NULL,
    "events" TEXT NOT NULL,
    "metrics" TEXT NOT NULL,
    "audioPath" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ExperimentTurnMetric_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ListeningVote" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "scenario" TEXT NOT NULL,
    "turnIndex" INTEGER NOT NULL,
    "armA" TEXT NOT NULL,
    "armB" TEXT NOT NULL,
    "winner" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ListeningVote_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ExperimentTurnMetric_runId_scenario_arm_idx" ON "ExperimentTurnMetric"("runId", "scenario", "arm");

-- CreateIndex
CREATE INDEX "ExperimentTurnMetric_scenario_arm_idx" ON "ExperimentTurnMetric"("scenario", "arm");

-- CreateIndex
CREATE INDEX "ListeningVote_runId_scenario_idx" ON "ListeningVote"("runId", "scenario");

-- AddForeignKey
ALTER TABLE "ExperimentTurnMetric" ADD CONSTRAINT "ExperimentTurnMetric_runId_fkey" FOREIGN KEY ("runId") REFERENCES "ExperimentRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ListeningVote" ADD CONSTRAINT "ListeningVote_runId_fkey" FOREIGN KEY ("runId") REFERENCES "ExperimentRun"("id") ON DELETE CASCADE ON UPDATE CASCADE;
