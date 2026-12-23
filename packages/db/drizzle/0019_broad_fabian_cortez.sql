CREATE TABLE "project_assignments" (
	"id" uuid PRIMARY KEY NOT NULL,
	"version_id" uuid NOT NULL,
	"enrollment_id" uuid NOT NULL,
	"mentor_id" uuid NOT NULL
);
--> statement-breakpoint
CREATE TABLE "project_outbox" (
	"submission_id" uuid PRIMARY KEY NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"delivered_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "project_revision_requests" (
	"submission_id" uuid PRIMARY KEY NOT NULL,
	"actor" uuid NOT NULL,
	"feedback" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "project_submissions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"assignment_id" uuid NOT NULL,
	"attempt" integer NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"evidence" jsonb NOT NULL,
	"submitted_at" timestamp with time zone,
	CONSTRAINT "positive_project_revision" CHECK ("project_submissions"."attempt">0 and "project_submissions"."revision">0)
);
--> statement-breakpoint
ALTER TABLE "project_assignments" ADD CONSTRAINT "project_assignments_id_activity_releases_id_fk" FOREIGN KEY ("id") REFERENCES "public"."activity_releases"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_assignments" ADD CONSTRAINT "project_assignments_version_id_project_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."project_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_assignments" ADD CONSTRAINT "project_assignments_enrollment_id_enrollments_id_fk" FOREIGN KEY ("enrollment_id") REFERENCES "public"."enrollments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_assignments" ADD CONSTRAINT "project_assignments_mentor_id_user_id_fk" FOREIGN KEY ("mentor_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_outbox" ADD CONSTRAINT "project_outbox_submission_id_project_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."project_submissions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_revision_requests" ADD CONSTRAINT "project_revision_requests_submission_id_project_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."project_submissions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_revision_requests" ADD CONSTRAINT "project_revision_requests_actor_user_id_fk" FOREIGN KEY ("actor") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_submissions" ADD CONSTRAINT "project_submissions_assignment_id_project_assignments_id_fk" FOREIGN KEY ("assignment_id") REFERENCES "public"."project_assignments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "assigned_project_once" ON "project_assignments" USING btree ("enrollment_id","version_id");--> statement-breakpoint
CREATE INDEX "project_mentor" ON "project_assignments" USING btree ("mentor_id","id");--> statement-breakpoint
CREATE UNIQUE INDEX "project_attempt" ON "project_submissions" USING btree ("assignment_id","attempt");
--> statement-breakpoint
CREATE FUNCTION protect_project_submission() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.submitted_at IS NOT NULL OR NEW.revision <> OLD.revision + 1 OR
    (NEW.submitted_at IS NOT NULL AND NEW.evidence IS DISTINCT FROM OLD.evidence) THEN
   RAISE EXCEPTION 'Immutable project submission';
 END IF;
 RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER project_submission_guard BEFORE UPDATE ON project_submissions
FOR EACH ROW EXECUTE FUNCTION protect_project_submission();
