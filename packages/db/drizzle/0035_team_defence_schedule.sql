ALTER TABLE "teams" ADD COLUMN "defence_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "teams" ADD COLUMN "defence_revision" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
CREATE INDEX "team_defence_schedule" ON "teams" USING btree ("defence_at","id") WHERE "teams"."defence_at" is not null;--> statement-breakpoint
ALTER TABLE "teams" ADD CONSTRAINT "team_defence_revision" CHECK ("teams"."defence_revision" >= 0);