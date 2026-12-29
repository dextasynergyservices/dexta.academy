CREATE TABLE "grading_assignments" (
	"grant_id" uuid NOT NULL,
	"track_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"enabled" boolean NOT NULL,
	CONSTRAINT "grading_assignments_grant_id_track_id_pk" PRIMARY KEY("grant_id","track_id")
);
--> statement-breakpoint
CREATE TABLE "business_policies" (
	"revision" integer PRIMARY KEY NOT NULL,
	"body" jsonb NOT NULL,
	"author" uuid NOT NULL,
	"reason" text NOT NULL,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "cohorts" ADD COLUMN "business_revision" integer;--> statement-breakpoint
ALTER TABLE "grading_assignments" ADD CONSTRAINT "grading_assignments_grant_id_role_grants_id_fk" FOREIGN KEY ("grant_id") REFERENCES "public"."role_grants"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "grading_assignments" ADD CONSTRAINT "grading_assignments_track_id_tracks_id_fk" FOREIGN KEY ("track_id") REFERENCES "public"."tracks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "business_policies" ADD CONSTRAINT "business_policies_author_user_id_fk" FOREIGN KEY ("author") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "cohorts" ADD CONSTRAINT "cohorts_business_revision_business_policies_revision_fk" FOREIGN KEY ("business_revision") REFERENCES "public"."business_policies"("revision") ON DELETE no action ON UPDATE no action;