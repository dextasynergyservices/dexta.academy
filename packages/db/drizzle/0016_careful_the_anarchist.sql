CREATE TABLE "ranking_policies" (
	"scope_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"included" jsonb NOT NULL,
	"enabled" boolean NOT NULL,
	"reason" text NOT NULL,
	"actor" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "ranking_policies_scope_id_version_id_revision_pk" PRIMARY KEY("scope_id","version_id","revision")
);
--> statement-breakpoint
CREATE TABLE "grade_snapshots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"enrollment_id" uuid NOT NULL,
	"policy_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"sources" jsonb NOT NULL,
	"breakdown" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ranking_privacy" (
	"enrollment_id" uuid PRIMARY KEY NOT NULL,
	"hidden" boolean NOT NULL,
	"alias" uuid DEFAULT gen_random_uuid() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ranking_projection" (
	"scope_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"window" text NOT NULL,
	"entries" jsonb NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	CONSTRAINT "ranking_projection_scope_id_version_id_window_pk" PRIMARY KEY("scope_id","version_id","window")
);
--> statement-breakpoint
CREATE TABLE "skill_verifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"result_id" uuid NOT NULL,
	"enrollment_id" uuid NOT NULL,
	"skill" text NOT NULL,
	"level" integer NOT NULL,
	"revision" integer NOT NULL,
	"reviewer" uuid NOT NULL,
	"notes" text NOT NULL,
	"next_action" text NOT NULL,
	"reason" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ranking_policies" ADD CONSTRAINT "ranking_policies_scope_id_cohort_tracks_id_fk" FOREIGN KEY ("scope_id") REFERENCES "public"."cohort_tracks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ranking_policies" ADD CONSTRAINT "ranking_policies_version_id_published_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."published_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ranking_policies" ADD CONSTRAINT "ranking_policies_actor_user_id_fk" FOREIGN KEY ("actor") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grade_snapshots" ADD CONSTRAINT "grade_snapshots_enrollment_id_enrollments_id_fk" FOREIGN KEY ("enrollment_id") REFERENCES "public"."enrollments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grade_snapshots" ADD CONSTRAINT "grade_snapshots_policy_id_published_versions_id_fk" FOREIGN KEY ("policy_id") REFERENCES "public"."published_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grade_snapshots" ADD CONSTRAINT "grade_snapshots_version_id_published_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."published_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ranking_privacy" ADD CONSTRAINT "ranking_privacy_enrollment_id_enrollments_id_fk" FOREIGN KEY ("enrollment_id") REFERENCES "public"."enrollments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ranking_projection" ADD CONSTRAINT "ranking_projection_scope_id_cohort_tracks_id_fk" FOREIGN KEY ("scope_id") REFERENCES "public"."cohort_tracks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ranking_projection" ADD CONSTRAINT "ranking_projection_version_id_published_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."published_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "skill_verifications" ADD CONSTRAINT "skill_verifications_result_id_assessment_results_id_fk" FOREIGN KEY ("result_id") REFERENCES "public"."assessment_results"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "skill_verifications" ADD CONSTRAINT "skill_verifications_enrollment_id_enrollments_id_fk" FOREIGN KEY ("enrollment_id") REFERENCES "public"."enrollments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "skill_verifications" ADD CONSTRAINT "skill_verifications_reviewer_user_id_fk" FOREIGN KEY ("reviewer") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "grades_by_student" ON "grade_snapshots" USING btree ("enrollment_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "verification_revision" ON "skill_verifications" USING btree ("enrollment_id","skill","revision");
--> statement-breakpoint
CREATE FUNCTION invalidate_track_rankings() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid;
BEGIN
 IF TG_TABLE_NAME IN ('enrollments','ranking_policies','role_grants') THEN target := NEW.scope_id;
 ELSIF TG_TABLE_NAME='profiles' THEN
  FOR target IN SELECT scope_id FROM enrollments WHERE user_id=NEW.user_id ORDER BY scope_id LOOP
   PERFORM pg_advisory_xact_lock(hashtextextended(target::text,4));
   DELETE FROM ranking_projection WHERE scope_id=target;
  END LOOP;
  RETURN NEW;
 ELSIF TG_TABLE_NAME='ranking_privacy' THEN SELECT scope_id INTO target FROM enrollments WHERE id=NEW.enrollment_id;
 ELSIF TG_TABLE_NAME='assessment_results' THEN SELECT a.scope_id INTO target FROM assessment_attempts x JOIN assessment_versions a ON a.id=x.assessment_id WHERE x.id=NEW.attempt_id;
 ELSIF TG_TABLE_NAME='activity_releases' THEN SELECT scope_id INTO target FROM assessment_versions WHERE id=NEW.id;
 END IF;
 IF target IS NOT NULL THEN
  PERFORM pg_advisory_xact_lock(hashtextextended(target::text,4));
  DELETE FROM ranking_projection WHERE scope_id=target;
 END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER rank_members AFTER INSERT OR UPDATE OF state ON enrollments FOR EACH ROW EXECUTE FUNCTION invalidate_track_rankings();
--> statement-breakpoint
CREATE TRIGGER rank_grants AFTER INSERT OR UPDATE OF suspended_at,revoked_at ON role_grants FOR EACH ROW EXECUTE FUNCTION invalidate_track_rankings();
--> statement-breakpoint
CREATE TRIGGER rank_profiles AFTER UPDATE OF disabled_at ON profiles FOR EACH ROW EXECUTE FUNCTION invalidate_track_rankings();
--> statement-breakpoint
CREATE TRIGGER rank_rules AFTER INSERT ON ranking_policies FOR EACH ROW EXECUTE FUNCTION invalidate_track_rankings();
--> statement-breakpoint
CREATE TRIGGER rank_privacy AFTER INSERT OR UPDATE ON ranking_privacy FOR EACH ROW EXECUTE FUNCTION invalidate_track_rankings();
--> statement-breakpoint
CREATE TRIGGER rank_scores AFTER INSERT ON assessment_results FOR EACH ROW EXECUTE FUNCTION invalidate_track_rankings();
--> statement-breakpoint
CREATE TRIGGER rank_release AFTER UPDATE ON activity_releases FOR EACH ROW EXECUTE FUNCTION invalidate_track_rankings();
