CREATE TABLE "release_team_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"release_id" uuid NOT NULL,
	"team_id" uuid NOT NULL,
	"team_name" text NOT NULL,
	"enrollment_id" uuid NOT NULL,
	"removed_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "activity_overrides" ADD COLUMN "team_member_id" uuid;--> statement-breakpoint
ALTER TABLE "release_team_members" ADD CONSTRAINT "release_team_members_release_id_activity_releases_id_fk" FOREIGN KEY ("release_id") REFERENCES "public"."activity_releases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "release_team_members" ADD CONSTRAINT "release_team_members_enrollment_id_enrollments_id_fk" FOREIGN KEY ("enrollment_id") REFERENCES "public"."enrollments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "one_active_release_team" ON "release_team_members" USING btree ("release_id","enrollment_id") WHERE "release_team_members"."removed_at" is null;--> statement-breakpoint
CREATE INDEX "release_team_scope" ON "release_team_members" USING btree ("release_id","team_id");--> statement-breakpoint
ALTER TABLE "activity_overrides" ADD CONSTRAINT "activity_overrides_team_member_id_release_team_members_id_fk" FOREIGN KEY ("team_member_id") REFERENCES "public"."release_team_members"("id") ON DELETE no action ON UPDATE no action;