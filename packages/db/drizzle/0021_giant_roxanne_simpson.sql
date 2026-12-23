CREATE TABLE "team_confirmations" (
	"proposal_id" uuid NOT NULL,
	"enrollment_id" uuid NOT NULL,
	"actor" uuid NOT NULL,
	"exception" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "private_contributions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"proposal_id" uuid NOT NULL,
	"enrollment_id" uuid NOT NULL,
	"evidence" jsonb NOT NULL,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "defence_reviews" (
	"contribution_id" uuid PRIMARY KEY NOT NULL,
	"actor" uuid NOT NULL,
	"marks" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "team_proposals" (
	"id" uuid PRIMARY KEY NOT NULL,
	"team_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"lead" uuid NOT NULL,
	"evidence" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "shared_reviews" (
	"proposal_id" uuid PRIMARY KEY NOT NULL,
	"actor" uuid NOT NULL,
	"marks" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "team_deliveries" (
	"proposal_id" uuid PRIMARY KEY NOT NULL,
	"team_id" uuid NOT NULL,
	"snapshot" jsonb NOT NULL,
	"submitted_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "team_deliveries_team_id_unique" UNIQUE("team_id")
);
--> statement-breakpoint
ALTER TABLE "team_confirmations" ADD CONSTRAINT "team_confirmations_proposal_id_team_proposals_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."team_proposals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_confirmations" ADD CONSTRAINT "team_confirmations_enrollment_id_enrollments_id_fk" FOREIGN KEY ("enrollment_id") REFERENCES "public"."enrollments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_confirmations" ADD CONSTRAINT "team_confirmations_actor_user_id_fk" FOREIGN KEY ("actor") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "private_contributions" ADD CONSTRAINT "private_contributions_proposal_id_team_deliveries_proposal_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."team_deliveries"("proposal_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "private_contributions" ADD CONSTRAINT "private_contributions_enrollment_id_enrollments_id_fk" FOREIGN KEY ("enrollment_id") REFERENCES "public"."enrollments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "defence_reviews" ADD CONSTRAINT "defence_reviews_contribution_id_private_contributions_id_fk" FOREIGN KEY ("contribution_id") REFERENCES "public"."private_contributions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "defence_reviews" ADD CONSTRAINT "defence_reviews_actor_user_id_fk" FOREIGN KEY ("actor") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_proposals" ADD CONSTRAINT "team_proposals_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_proposals" ADD CONSTRAINT "team_proposals_lead_enrollments_id_fk" FOREIGN KEY ("lead") REFERENCES "public"."enrollments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shared_reviews" ADD CONSTRAINT "shared_reviews_proposal_id_team_deliveries_proposal_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."team_deliveries"("proposal_id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "shared_reviews" ADD CONSTRAINT "shared_reviews_actor_user_id_fk" FOREIGN KEY ("actor") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_deliveries" ADD CONSTRAINT "team_deliveries_proposal_id_team_proposals_id_fk" FOREIGN KEY ("proposal_id") REFERENCES "public"."team_proposals"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "team_deliveries" ADD CONSTRAINT "team_deliveries_team_id_teams_id_fk" FOREIGN KEY ("team_id") REFERENCES "public"."teams"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "confirmation_once" ON "team_confirmations" USING btree ("proposal_id","enrollment_id");--> statement-breakpoint
CREATE UNIQUE INDEX "contribution_once" ON "private_contributions" USING btree ("proposal_id","enrollment_id");