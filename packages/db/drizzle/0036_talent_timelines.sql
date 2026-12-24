CREATE TABLE "talent_timelines" (
	"case_id" uuid PRIMARY KEY NOT NULL,
	"entries" jsonb NOT NULL,
	"prior_revision" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "timeline_prior_revision" CHECK ("talent_timelines"."prior_revision" >= 0)
);
--> statement-breakpoint
ALTER TABLE "talent_timelines" ADD CONSTRAINT "talent_timelines_case_id_talent_cases_id_fk" FOREIGN KEY ("case_id") REFERENCES "public"."talent_cases"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE FUNCTION protect_talent_timelines() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Talent evidence is immutable';
END
$$;
--> statement-breakpoint
CREATE TRIGGER immutable_talent_timeline BEFORE UPDATE OR DELETE ON talent_timelines
FOR EACH ROW EXECUTE FUNCTION protect_talent_timelines();
