CREATE TABLE "peer_observations" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"team_id" uuid NOT NULL,
	"author" uuid NOT NULL,
	"subject" uuid NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"moderator" uuid,
	"decision" text,
	"reason" text,
	"decided_at" timestamp with time zone,
	CONSTRAINT "peer_scope" CHECK ("peer_observations"."author"<>"peer_observations"."subject" and length("peer_observations"."body") between 3 and 1500 and "peer_observations"."decision" in ('verified','dismissed'))
);
--> statement-breakpoint
CREATE TABLE "project_recommendations" (
	"submission_id" uuid PRIMARY KEY NOT NULL,
	"reviewer" uuid NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"review" jsonb NOT NULL,
	"reviewed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"publisher" uuid,
	"published_at" timestamp with time zone,
	"reason" text,
	CONSTRAINT "project_separation" CHECK ("project_recommendations"."reviewer"<>"project_recommendations"."publisher" and "project_recommendations"."revision">0 and ("project_recommendations"."publisher" is null)=("project_recommendations"."published_at" is null))
);
--> statement-breakpoint
ALTER TABLE "peer_observations" ADD CONSTRAINT "peer_observations_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "peer_observations" ADD CONSTRAINT "peer_observations_author_enrollments_id_fk" FOREIGN KEY ("author") REFERENCES "public"."enrollments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "peer_observations" ADD CONSTRAINT "peer_observations_subject_enrollments_id_fk" FOREIGN KEY ("subject") REFERENCES "public"."enrollments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "peer_observations" ADD CONSTRAINT "peer_observations_moderator_user_id_fk" FOREIGN KEY ("moderator") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_recommendations" ADD CONSTRAINT "project_recommendations_submission_id_project_submissions_id_fk" FOREIGN KEY ("submission_id") REFERENCES "public"."project_submissions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_recommendations" ADD CONSTRAINT "project_recommendations_reviewer_user_id_fk" FOREIGN KEY ("reviewer") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_recommendations" ADD CONSTRAINT "project_recommendations_publisher_user_id_fk" FOREIGN KEY ("publisher") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "peer_once" ON "peer_observations" USING btree ("team_id","author","subject");--> statement-breakpoint
CREATE INDEX "peer_queue" ON "peer_observations" USING btree ("team_id","created_at");