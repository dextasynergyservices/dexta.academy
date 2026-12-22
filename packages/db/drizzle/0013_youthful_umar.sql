CREATE TABLE "check_progress" (
	"check_id" uuid NOT NULL,
	"enrollment_id" uuid NOT NULL,
	"state" text NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "check_progress_check_id_enrollment_id_pk" PRIMARY KEY("check_id","enrollment_id"),
	CONSTRAINT "check_status" CHECK ("check_progress"."state" in ('submitted','pending-review','passed','failed'))
);
--> statement-breakpoint
CREATE TABLE "lesson_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"release_id" uuid NOT NULL,
	"assessment_version" uuid NOT NULL,
	"criterion" text NOT NULL,
	CONSTRAINT "check_criterion" CHECK ("lesson_checks"."criterion" in ('submitted','passed'))
);
--> statement-breakpoint
ALTER TABLE "check_progress" ADD CONSTRAINT "check_progress_check_id_lesson_checks_id_fk" FOREIGN KEY ("check_id") REFERENCES "public"."lesson_checks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "check_progress" ADD CONSTRAINT "check_progress_enrollment_id_enrollments_id_fk" FOREIGN KEY ("enrollment_id") REFERENCES "public"."enrollments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lesson_checks" ADD CONSTRAINT "lesson_checks_release_id_release_plans_id_fk" FOREIGN KEY ("release_id") REFERENCES "public"."release_plans"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "pinned_check" ON "lesson_checks" USING btree ("release_id","assessment_version");