CREATE TABLE "workshop_reflections" (
	"workshop_id" uuid NOT NULL,
	"enrollment_id" uuid NOT NULL,
	"body" text NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "workshop_reflections_enrollment_id_workshop_id_pk" PRIMARY KEY("enrollment_id","workshop_id"),
	CONSTRAINT "reflection_valid" CHECK ("workshop_reflections"."revision">0 and length(trim("workshop_reflections"."body")) between 1 and 1000)
);
--> statement-breakpoint
ALTER TABLE "workshop_reflections" ADD CONSTRAINT "workshop_reflections_workshop_id_workshops_id_fk" FOREIGN KEY ("workshop_id") REFERENCES "public"."workshops"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_reflections" ADD CONSTRAINT "workshop_reflections_enrollment_id_enrollments_id_fk" FOREIGN KEY ("enrollment_id") REFERENCES "public"."enrollments"("id") ON DELETE no action ON UPDATE no action;