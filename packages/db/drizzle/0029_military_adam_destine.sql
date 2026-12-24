CREATE TABLE "workshop_attendance" (
	"workshop_id" uuid NOT NULL,
	"enrollment_id" uuid NOT NULL,
	"status" text NOT NULL,
	"evidence" text NOT NULL,
	"checked_in_at" timestamp with time zone,
	"confirmed_by" uuid,
	"recorded_by" uuid NOT NULL,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	CONSTRAINT "workshop_attendance_workshop_id_enrollment_id_pk" PRIMARY KEY("workshop_id","enrollment_id"),
	CONSTRAINT "attendance_status" CHECK ("workshop_attendance"."status" in ('pending','present','absent','excused','proposed','equivalent') and "workshop_attendance"."revision">0 and ("workshop_attendance"."status" in ('pending','proposed'))=("workshop_attendance"."confirmed_by" is null) and ("workshop_attendance"."status" not in ('proposed','equivalent') or length(trim("workshop_attendance"."evidence"))>0))
);
--> statement-breakpoint
ALTER TABLE "workshop_attendance" ADD CONSTRAINT "workshop_attendance_workshop_id_workshops_id_fk" FOREIGN KEY ("workshop_id") REFERENCES "public"."workshops"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_attendance" ADD CONSTRAINT "workshop_attendance_enrollment_id_enrollments_id_fk" FOREIGN KEY ("enrollment_id") REFERENCES "public"."enrollments"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_attendance" ADD CONSTRAINT "workshop_attendance_confirmed_by_user_id_fk" FOREIGN KEY ("confirmed_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "workshop_attendance" ADD CONSTRAINT "workshop_attendance_recorded_by_user_id_fk" FOREIGN KEY ("recorded_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "attendance_history" ON "workshop_attendance" USING btree ("enrollment_id","workshop_id");