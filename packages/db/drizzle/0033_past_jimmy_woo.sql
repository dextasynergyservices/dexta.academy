CREATE TABLE "certificates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"decision_id" uuid NOT NULL,
	"actor" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revoked_at" timestamp with time zone,
	"revoked_by" uuid,
	"reason" text,
	"document" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "graduation_decisions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"enrollment_id" uuid NOT NULL,
	"review_id" uuid NOT NULL,
	"actor" uuid NOT NULL,
	"snapshot" jsonb NOT NULL,
	"reason" text NOT NULL,
	"revision" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "job_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"job" text NOT NULL,
	"window_at" timestamp with time zone NOT NULL,
	"lease" uuid NOT NULL,
	"expires_at" timestamp with time zone NOT NULL,
	"status" text NOT NULL,
	"processed" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "job_status" CHECK ("job_runs"."status" in ('running','done','failed'))
);
--> statement-breakpoint
CREATE TABLE "outcome_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"enrollment_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"actor" uuid NOT NULL,
	"marks" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "repository_bindings" (
	"assignment_id" uuid PRIMARY KEY NOT NULL,
	"installation" text NOT NULL,
	"repository" text NOT NULL,
	"full_name" text NOT NULL
);
--> statement-breakpoint
CREATE TABLE "talent_cases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"decision_id" uuid NOT NULL,
	"scope_id" uuid NOT NULL,
	"reviewer" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "talent_reviews" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"case_id" uuid NOT NULL,
	"actor" uuid NOT NULL,
	"revision" integer NOT NULL,
	"review" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "webhook_deliveries" (
	"id" uuid PRIMARY KEY NOT NULL,
	"repository" text NOT NULL,
	"installation" text NOT NULL,
	"full_name" text NOT NULL,
	"sha" text NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_decision_id_graduation_decisions_id_fk" FOREIGN KEY ("decision_id") REFERENCES "public"."graduation_decisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_actor_user_id_fk" FOREIGN KEY ("actor") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "certificates" ADD CONSTRAINT "certificates_revoked_by_user_id_fk" FOREIGN KEY ("revoked_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "graduation_decisions" ADD CONSTRAINT "graduation_decisions_enrollment_id_enrollments_id_fk" FOREIGN KEY ("enrollment_id") REFERENCES "public"."enrollments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "graduation_decisions" ADD CONSTRAINT "graduation_decisions_review_id_outcome_reviews_id_fk" FOREIGN KEY ("review_id") REFERENCES "public"."outcome_reviews"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "graduation_decisions" ADD CONSTRAINT "graduation_decisions_actor_user_id_fk" FOREIGN KEY ("actor") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outcome_reviews" ADD CONSTRAINT "outcome_reviews_enrollment_id_enrollments_id_fk" FOREIGN KEY ("enrollment_id") REFERENCES "public"."enrollments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outcome_reviews" ADD CONSTRAINT "outcome_reviews_actor_user_id_fk" FOREIGN KEY ("actor") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "repository_bindings" ADD CONSTRAINT "repository_bindings_assignment_id_project_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."project_assignments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "talent_cases" ADD CONSTRAINT "talent_cases_decision_id_graduation_decisions_id_fk" FOREIGN KEY ("decision_id") REFERENCES "public"."graduation_decisions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "talent_cases" ADD CONSTRAINT "talent_cases_scope_id_access_scopes_id_fk" FOREIGN KEY ("scope_id") REFERENCES "public"."access_scopes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "talent_cases" ADD CONSTRAINT "talent_cases_reviewer_user_id_fk" FOREIGN KEY ("reviewer") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "talent_reviews" ADD CONSTRAINT "talent_reviews_case_id_talent_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."talent_cases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "talent_reviews" ADD CONSTRAINT "talent_reviews_actor_user_id_fk" FOREIGN KEY ("actor") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "valid_certificate" ON "certificates" USING btree ("decision_id") WHERE "certificates"."revoked_at" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "decision_revision" ON "graduation_decisions" USING btree ("enrollment_id","revision");--> statement-breakpoint
CREATE UNIQUE INDEX "job_window" ON "job_runs" USING btree ("job","window_at");--> statement-breakpoint
CREATE UNIQUE INDEX "outcome_revision" ON "outcome_reviews" USING btree ("enrollment_id","revision");--> statement-breakpoint
CREATE INDEX "installed_repository" ON "repository_bindings" USING btree ("installation","repository");--> statement-breakpoint
CREATE UNIQUE INDEX "assigned_case" ON "talent_cases" USING btree ("decision_id","reviewer");--> statement-breakpoint
CREATE INDEX "case_access" ON "talent_cases" USING btree ("reviewer","scope_id");--> statement-breakpoint
CREATE UNIQUE INDEX "talent_revision" ON "talent_reviews" USING btree ("case_id","revision");--> statement-breakpoint
CREATE INDEX "observed_commit" ON "webhook_deliveries" USING btree ("installation","repository","sha");