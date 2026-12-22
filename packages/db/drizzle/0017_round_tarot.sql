ALTER TABLE "programs" ADD COLUMN "duration_days" integer DEFAULT 30 NOT NULL;--> statement-breakpoint
ALTER TABLE "programs" ADD CONSTRAINT "program_duration" CHECK ("programs"."duration_days">0);