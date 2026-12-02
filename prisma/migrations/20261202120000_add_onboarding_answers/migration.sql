-- Adds a nullable column only: no existing data changes.
ALTER TABLE "User" ADD COLUMN "onboardingAnswers" JSONB;
