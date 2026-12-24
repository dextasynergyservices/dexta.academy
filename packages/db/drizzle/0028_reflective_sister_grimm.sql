CREATE TABLE "workshop_tracks" (
	"workshop_id" uuid NOT NULL,
	"scope_id" uuid NOT NULL,
	CONSTRAINT "workshop_tracks_workshop_id_scope_id_pk" PRIMARY KEY("workshop_id","scope_id")
);
--> statement-breakpoint
CREATE TABLE "workshops" (
	"id" uuid PRIMARY KEY NOT NULL,
	"cohort_id" uuid NOT NULL,
	"planned_day" integer,
	"title" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"facilitator" text NOT NULL,
	"location" text NOT NULL,
	"remote" boolean NOT NULL,
	"agenda" text NOT NULL,
	"cancelled" boolean DEFAULT false NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "workshop_window" CHECK ("workshops"."starts_at"<"workshops"."ends_at" and "workshops"."revision">0 and "workshops"."planned_day">0)
);
--> statement-breakpoint
ALTER TABLE "workshop_tracks" ADD CONSTRAINT "workshop_tracks_workshop_id_workshops_id_fk" FOREIGN KEY ("workshop_id") REFERENCES "public"."workshops"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_tracks" ADD CONSTRAINT "workshop_tracks_scope_id_cohort_tracks_id_fk" FOREIGN KEY ("scope_id") REFERENCES "public"."cohort_tracks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshops" ADD CONSTRAINT "workshops_cohort_id_cohorts_id_fk" FOREIGN KEY ("cohort_id") REFERENCES "public"."cohorts"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "workshop_scope" ON "workshop_tracks" USING btree ("scope_id","workshop_id");--> statement-breakpoint
CREATE INDEX "workshop_calendar" ON "workshops" USING btree ("cohort_id","starts_at");