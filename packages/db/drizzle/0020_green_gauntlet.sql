CREATE TABLE "milestone_instances" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"title" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "project_tasks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_id" uuid NOT NULL,
	"title" text NOT NULL,
	"milestone_id" uuid,
	"owner_id" uuid NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"resource" text NOT NULL,
	"status" text DEFAULT 'todo' NOT NULL,
	"blocker" text DEFAULT '' NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "project_task_status" CHECK ("project_tasks"."status" in ('todo','doing','blocked','done') and ("project_tasks"."status"='blocked')=(length("project_tasks"."blocker")>0))
);
--> statement-breakpoint
CREATE TABLE "team_activity" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_id" uuid NOT NULL,
	"actor_id" uuid NOT NULL,
	"action" text NOT NULL,
	"title" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "team_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_id" uuid NOT NULL,
	"release_id" uuid NOT NULL,
	"enrollment_id" uuid NOT NULL,
	"role" text NOT NULL,
	"responsibility" text NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	CONSTRAINT "team_member_dates" CHECK ("team_members"."ended_at" is null or "team_members"."ended_at">="team_members"."started_at")
);
--> statement-breakpoint
CREATE TABLE "team_releases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"cohort_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"opens_at" timestamp with time zone NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"closes_at" timestamp with time zone NOT NULL,
	CONSTRAINT "team_window" CHECK ("team_releases"."opens_at"<"team_releases"."due_at" and "team_releases"."due_at"<="team_releases"."closes_at")
);
--> statement-breakpoint
CREATE TABLE "teams" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"release_id" uuid NOT NULL,
	"name" text NOT NULL,
	"mentor_id" uuid NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "milestone_instances" ADD CONSTRAINT "milestone_instances_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_tasks" ADD CONSTRAINT "project_tasks_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_tasks" ADD CONSTRAINT "project_tasks_milestone_id_milestone_instances_id_fk" FOREIGN KEY ("milestone_id") REFERENCES "public"."milestone_instances"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_tasks" ADD CONSTRAINT "project_tasks_owner_id_enrollments_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."enrollments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_activity" ADD CONSTRAINT "team_activity_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_activity" ADD CONSTRAINT "team_activity_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_release_id_team_releases_id_fk" FOREIGN KEY ("release_id") REFERENCES "public"."team_releases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_enrollment_id_enrollments_id_fk" FOREIGN KEY ("enrollment_id") REFERENCES "public"."enrollments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "team_release_key" ON "teams" USING btree ("id","release_id");--> statement-breakpoint
ALTER TABLE "team_members" ADD CONSTRAINT "team_members_team_id_release_id_teams_id_release_id_fk" FOREIGN KEY ("team_id","release_id") REFERENCES "public"."teams"("id","release_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_releases" ADD CONSTRAINT "team_releases_cohort_id_cohorts_id_fk" FOREIGN KEY ("cohort_id") REFERENCES "public"."cohorts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_releases" ADD CONSTRAINT "team_releases_version_id_project_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."project_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teams" ADD CONSTRAINT "teams_release_id_team_releases_id_fk" FOREIGN KEY ("release_id") REFERENCES "public"."team_releases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "teams" ADD CONSTRAINT "teams_mentor_id_user_id_fk" FOREIGN KEY ("mentor_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "team_milestone" ON "milestone_instances" USING btree ("team_id","position");--> statement-breakpoint
CREATE INDEX "team_due_tasks" ON "project_tasks" USING btree ("team_id","due_at");--> statement-breakpoint
CREATE INDEX "recent_team_activity" ON "team_activity" USING btree ("team_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "active_team_release" ON "team_members" USING btree ("enrollment_id","release_id") WHERE "team_members"."ended_at" is null;--> statement-breakpoint
CREATE INDEX "team_roster" ON "team_members" USING btree ("team_id","ended_at");--> statement-breakpoint
CREATE UNIQUE INDEX "cohort_team_release" ON "team_releases" USING btree ("cohort_id","version_id");--> statement-breakpoint
CREATE UNIQUE INDEX "team_name" ON "teams" USING btree ("release_id",lower("name"));--> statement-breakpoint
CREATE INDEX "team_mentor" ON "teams" USING btree ("mentor_id");
