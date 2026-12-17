ALTER TABLE "User" ADD COLUMN "taskCalendar" BOOLEAN;
ALTER TABLE "Task" ADD COLUMN "calendarEventId" TEXT;
ALTER TABLE "Task" ADD COLUMN "calendarSig" TEXT;
ALTER TABLE "Task" ADD COLUMN "calendarUserId" TEXT;
ALTER TABLE "Task" ADD COLUMN "calendarError" TEXT;
CREATE INDEX "Task_calendarUserId_idx" ON "Task"("calendarUserId");
