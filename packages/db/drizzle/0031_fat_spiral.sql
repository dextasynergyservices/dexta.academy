CREATE TABLE "learner_metrics" (
	"enrollment_id" uuid PRIMARY KEY NOT NULL,
	"scope_id" uuid NOT NULL,
	"measured_at" timestamp with time zone DEFAULT now() NOT NULL,
	"stale_after" timestamp with time zone NOT NULL,
	"metrics" jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "support_cases" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"enrollment_id" uuid NOT NULL,
	"trigger_kind" text NOT NULL,
	"evidence_at" timestamp with time zone NOT NULL,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"state" text DEFAULT 'open' NOT NULL,
	"plan" text DEFAULT '' NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"actor_id" uuid,
	CONSTRAINT "support_state" CHECK ("support_cases"."state" in ('open','acknowledged','resolved'))
);
--> statement-breakpoint
CREATE TABLE "support_pauses" (
	"enrollment_id" uuid PRIMARY KEY NOT NULL,
	"until" timestamp with time zone NOT NULL,
	"actor_id" uuid NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL
);
--> statement-breakpoint
ALTER TABLE "learner_metrics" ADD CONSTRAINT "learner_metrics_enrollment_id_enrollments_id_fk" FOREIGN KEY ("enrollment_id") REFERENCES "public"."enrollments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "learner_metrics" ADD CONSTRAINT "learner_metrics_scope_id_cohort_tracks_id_fk" FOREIGN KEY ("scope_id") REFERENCES "public"."cohort_tracks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "support_cases" ADD CONSTRAINT "support_cases_enrollment_id_enrollments_id_fk" FOREIGN KEY ("enrollment_id") REFERENCES "public"."enrollments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "support_cases" ADD CONSTRAINT "support_cases_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "support_pauses" ADD CONSTRAINT "support_pauses_enrollment_id_enrollments_id_fk" FOREIGN KEY ("enrollment_id") REFERENCES "public"."enrollments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "support_pauses" ADD CONSTRAINT "support_pauses_actor_id_user_id_fk" FOREIGN KEY ("actor_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "metrics_refresh" ON "learner_metrics" USING btree ("scope_id","stale_after");--> statement-breakpoint
CREATE UNIQUE INDEX "risk_trigger" ON "support_cases" USING btree ("enrollment_id","trigger_kind","evidence_at");--> statement-breakpoint
CREATE INDEX "support_by_state" ON "support_cases" USING btree ("enrollment_id","state");