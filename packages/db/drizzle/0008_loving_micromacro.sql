CREATE TABLE "activity_releases" (
	"id" uuid PRIMARY KEY NOT NULL,
	"opens_at" timestamp with time zone NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"closes_at" timestamp with time zone NOT NULL,
	"attempts" integer NOT NULL,
	"published" boolean DEFAULT false NOT NULL,
	"manual_close" boolean DEFAULT false NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"reason" text,
	CONSTRAINT "release_window" CHECK ("activity_releases"."opens_at"<="activity_releases"."due_at" and "activity_releases"."due_at"<="activity_releases"."closes_at" and "activity_releases"."opens_at"<"activity_releases"."closes_at" and "activity_releases"."attempts">0)
);
--> statement-breakpoint
CREATE TABLE "migration_mappings" (
	"id" uuid PRIMARY KEY NOT NULL,
	"scope_id" uuid NOT NULL,
	"source" uuid NOT NULL,
	"target" uuid NOT NULL,
	"mapping" jsonb NOT NULL,
	"reason" text NOT NULL,
	"actor" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "learning_notices" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"scope_id" uuid NOT NULL,
	"enrollment_id" uuid,
	"kind" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "activity_overrides" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"release_id" uuid NOT NULL,
	"enrollment_id" uuid NOT NULL,
	"opens_at" timestamp with time zone NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"closes_at" timestamp with time zone NOT NULL,
	"attempts" integer NOT NULL,
	"reason" text NOT NULL,
	"revision" integer NOT NULL,
	CONSTRAINT "override_window" CHECK ("activity_overrides"."opens_at"<="activity_overrides"."due_at" and "activity_overrides"."due_at"<="activity_overrides"."closes_at" and "activity_overrides"."opens_at"<"activity_overrides"."closes_at" and "activity_overrides"."attempts">0)
);
--> statement-breakpoint
CREATE TABLE "release_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"scope_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"lesson_id" uuid NOT NULL,
	"rules" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "resource_progress" (
	"enrollment_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"lesson_id" uuid NOT NULL,
	"resource_id" uuid NOT NULL,
	"visited_at" timestamp with time zone,
	"confirmed_at" timestamp with time zone,
	"revision" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "resource_progress_enrollment_id_version_id_resource_id_pk" PRIMARY KEY("enrollment_id","version_id","resource_id")
);
--> statement-breakpoint
CREATE TABLE "lesson_reflections" (
	"enrollment_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"lesson_id" uuid NOT NULL,
	"reflection" text NOT NULL,
	"blocker" text NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lesson_reflections_enrollment_id_version_id_lesson_id_pk" PRIMARY KEY("enrollment_id","version_id","lesson_id")
);
--> statement-breakpoint
ALTER TABLE "activity_releases" ADD CONSTRAINT "activity_releases_id_release_plans_id_fk" FOREIGN KEY ("id") REFERENCES "public"."release_plans"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "migration_mappings" ADD CONSTRAINT "migration_mappings_scope_id_cohort_tracks_id_fk" FOREIGN KEY ("scope_id") REFERENCES "public"."cohort_tracks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "migration_mappings" ADD CONSTRAINT "migration_mappings_source_published_versions_id_fk" FOREIGN KEY ("source") REFERENCES "public"."published_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "migration_mappings" ADD CONSTRAINT "migration_mappings_target_published_versions_id_fk" FOREIGN KEY ("target") REFERENCES "public"."published_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "migration_mappings" ADD CONSTRAINT "migration_mappings_actor_user_id_fk" FOREIGN KEY ("actor") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learning_notices" ADD CONSTRAINT "learning_notices_scope_id_cohort_tracks_id_fk" FOREIGN KEY ("scope_id") REFERENCES "public"."cohort_tracks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learning_notices" ADD CONSTRAINT "learning_notices_enrollment_id_enrollments_id_fk" FOREIGN KEY ("enrollment_id") REFERENCES "public"."enrollments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_overrides" ADD CONSTRAINT "activity_overrides_release_id_activity_releases_id_fk" FOREIGN KEY ("release_id") REFERENCES "public"."activity_releases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "activity_overrides" ADD CONSTRAINT "activity_overrides_enrollment_id_enrollments_id_fk" FOREIGN KEY ("enrollment_id") REFERENCES "public"."enrollments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "release_plans" ADD CONSTRAINT "release_plans_scope_id_cohort_tracks_id_fk" FOREIGN KEY ("scope_id") REFERENCES "public"."cohort_tracks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "release_plans" ADD CONSTRAINT "release_plans_version_id_published_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."published_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resource_progress" ADD CONSTRAINT "resource_progress_enrollment_id_enrollments_id_fk" FOREIGN KEY ("enrollment_id") REFERENCES "public"."enrollments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "resource_progress" ADD CONSTRAINT "resource_progress_version_id_published_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."published_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lesson_reflections" ADD CONSTRAINT "lesson_reflections_enrollment_id_enrollments_id_fk" FOREIGN KEY ("enrollment_id") REFERENCES "public"."enrollments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lesson_reflections" ADD CONSTRAINT "lesson_reflections_version_id_published_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."published_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "learning_notices_scope" ON "learning_notices" USING btree ("scope_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "override_revision" ON "activity_overrides" USING btree ("release_id","enrollment_id","revision");--> statement-breakpoint
CREATE UNIQUE INDEX "plan_lesson" ON "release_plans" USING btree ("scope_id","version_id","lesson_id");