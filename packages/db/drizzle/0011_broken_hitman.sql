CREATE TABLE "lesson_credits" (
	"enrollment_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"lesson_id" uuid NOT NULL,
	"origin_enrollment" uuid NOT NULL,
	"origin_version" uuid NOT NULL,
	"origin_lesson" uuid NOT NULL,
	"reason" text NOT NULL,
	"actor" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "lesson_credits_enrollment_id_version_id_lesson_id_pk" PRIMARY KEY("enrollment_id","version_id","lesson_id")
);
--> statement-breakpoint
ALTER TABLE "lesson_credits" ADD CONSTRAINT "lesson_credits_enrollment_id_enrollments_id_fk" FOREIGN KEY ("enrollment_id") REFERENCES "public"."enrollments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lesson_credits" ADD CONSTRAINT "lesson_credits_version_id_published_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."published_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lesson_credits" ADD CONSTRAINT "lesson_credits_origin_enrollment_enrollments_id_fk" FOREIGN KEY ("origin_enrollment") REFERENCES "public"."enrollments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lesson_credits" ADD CONSTRAINT "lesson_credits_origin_version_published_versions_id_fk" FOREIGN KEY ("origin_version") REFERENCES "public"."published_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "lesson_credits" ADD CONSTRAINT "lesson_credits_actor_user_id_fk" FOREIGN KEY ("actor") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "one_lesson_credit" ON "lesson_credits" USING btree ("enrollment_id","version_id","origin_enrollment","origin_version","origin_lesson");