-- Scheduled Vyris Bots (additive): schedule fields on Bot, and a run log with saved proposals.
ALTER TABLE "Bot" ADD COLUMN "scheduleKind" TEXT,
ADD COLUMN "scheduleHour" INTEGER,
ADD COLUMN "scheduleDay" INTEGER,
ADD COLUMN "scheduleTask" TEXT,
ADD COLUMN "lastRunAt" TIMESTAMP(3);

CREATE TABLE "BotRun" (
    "id" TEXT NOT NULL,
    "botId" TEXT NOT NULL,
    "workspaceId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "status" TEXT NOT NULL,
    "reply" TEXT NOT NULL,
    "actions" JSONB NOT NULL DEFAULT '[]',
    "handled" JSONB NOT NULL DEFAULT '{}',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "BotRun_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "BotRun_botId_createdAt_idx" ON "BotRun"("botId", "createdAt");
CREATE INDEX "BotRun_userId_createdAt_idx" ON "BotRun"("userId", "createdAt");

ALTER TABLE "BotRun" ADD CONSTRAINT "BotRun_botId_fkey" FOREIGN KEY ("botId") REFERENCES "Bot"("id") ON DELETE CASCADE ON UPDATE CASCADE;
