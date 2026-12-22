CREATE TABLE "cohort_calendar" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cohort_id" uuid NOT NULL,
	"day" integer NOT NULL,
	"label" text NOT NULL,
	"workshop" boolean DEFAULT false NOT NULL,
	CONSTRAINT "positive_day" CHECK ("cohort_calendar"."day">0)
);
--> statement-breakpoint
CREATE TABLE "cohort_tracks" (
	"id" uuid PRIMARY KEY NOT NULL,
	"cohort_id" uuid NOT NULL,
	"track_id" uuid NOT NULL,
	"capacity" integer NOT NULL,
	"curriculum_id" uuid,
	"policy_id" uuid,
	CONSTRAINT "offering_capacity" CHECK ("cohort_tracks"."capacity">0)
);
--> statement-breakpoint
CREATE TABLE "cohorts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"program_id" uuid NOT NULL,
	"name" text NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"timezone" text DEFAULT 'Africa/Lagos' NOT NULL,
	"capacity" integer NOT NULL,
	"state" text DEFAULT 'draft' NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "cohort_dates" CHECK ("cohorts"."end_date">="cohorts"."start_date" and "cohorts"."timezone"='Africa/Lagos' and "cohorts"."capacity">0),
	CONSTRAINT "cohort_state" CHECK ("cohorts"."state" in ('draft','scheduled','active','completed','archived','cancelled'))
);
--> statement-breakpoint
CREATE TABLE "published_versions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"track_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"version" integer NOT NULL,
	"retired_at" timestamp with time zone,
	CONSTRAINT "version_kind" CHECK ("published_versions"."kind" in ('curriculum','policy') and "published_versions"."version">0)
);
--> statement-breakpoint
CREATE TABLE "staff_assignments" (
	"scope_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"role" text NOT NULL,
	CONSTRAINT "staff_assignments_scope_id_user_id_role_pk" PRIMARY KEY("scope_id","user_id","role"),
	CONSTRAINT "assignment_role" CHECK ("staff_assignments"."role" in ('mentor','evaluator','lead'))
);
--> statement-breakpoint
ALTER TABLE "cohort_calendar" ADD CONSTRAINT "cohort_calendar_cohort_id_cohorts_id_fk" FOREIGN KEY ("cohort_id") REFERENCES "public"."cohorts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cohort_tracks" ADD CONSTRAINT "cohort_tracks_id_access_scopes_id_fk" FOREIGN KEY ("id") REFERENCES "public"."access_scopes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cohort_tracks" ADD CONSTRAINT "cohort_tracks_cohort_id_cohorts_id_fk" FOREIGN KEY ("cohort_id") REFERENCES "public"."cohorts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cohort_tracks" ADD CONSTRAINT "cohort_tracks_track_id_tracks_id_fk" FOREIGN KEY ("track_id") REFERENCES "public"."tracks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cohort_tracks" ADD CONSTRAINT "cohort_tracks_curriculum_id_published_versions_id_fk" FOREIGN KEY ("curriculum_id") REFERENCES "public"."published_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cohort_tracks" ADD CONSTRAINT "cohort_tracks_policy_id_published_versions_id_fk" FOREIGN KEY ("policy_id") REFERENCES "public"."published_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cohorts" ADD CONSTRAINT "cohorts_program_id_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "published_versions" ADD CONSTRAINT "published_versions_track_id_tracks_id_fk" FOREIGN KEY ("track_id") REFERENCES "public"."tracks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_assignments" ADD CONSTRAINT "staff_assignments_scope_id_cohort_tracks_id_fk" FOREIGN KEY ("scope_id") REFERENCES "public"."cohort_tracks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_assignments" ADD CONSTRAINT "staff_assignments_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "calendar_cohort" ON "cohort_calendar" USING btree ("cohort_id","day");--> statement-breakpoint
CREATE UNIQUE INDEX "one_cohort_track" ON "cohort_tracks" USING btree ("cohort_id","track_id");--> statement-breakpoint
CREATE INDEX "program_cohorts" ON "cohorts" USING btree ("program_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "track_version" ON "published_versions" USING btree ("track_id","kind","version");