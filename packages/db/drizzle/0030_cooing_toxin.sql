ALTER TABLE "workshop_attendance" ADD COLUMN "retrospective" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_tracks" ADD COLUMN "summary" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_tracks" ADD COLUMN "assignment_id" uuid;--> statement-breakpoint
ALTER TABLE "workshop_tracks" ADD COLUMN "followup_revision" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "workshop_tracks" ADD CONSTRAINT "workshop_tracks_assignment_id_assessment_versions_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."assessment_versions"("id") ON DELETE no action ON UPDATE no action;