CREATE TABLE "notification_preferences" (
	"recipient" uuid PRIMARY KEY NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"mention" boolean DEFAULT true NOT NULL,
	"reply" boolean DEFAULT true NOT NULL,
	"team" boolean DEFAULT true NOT NULL,
	"feedback" boolean DEFAULT true NOT NULL,
	"digest" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE TABLE "notifications" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"recipient" uuid NOT NULL,
	"scope_id" uuid NOT NULL,
	"role" text NOT NULL,
	"kind" text NOT NULL,
	"event_key" text NOT NULL,
	"room" text,
	"source" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"read_at" timestamp with time zone,
	"dispatched_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_recipient_user_id_fk" FOREIGN KEY ("recipient") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_recipient_user_id_fk" FOREIGN KEY ("recipient") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_scope_id_cohort_tracks_id_fk" FOREIGN KEY ("scope_id") REFERENCES "public"."cohort_tracks"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "notification_event" ON "notifications" USING btree ("recipient","event_key");--> statement-breakpoint
CREATE INDEX "notification_inbox" ON "notifications" USING btree ("recipient","created_at","id");--> statement-breakpoint
CREATE INDEX "notification_unread" ON "notifications" USING btree ("recipient","scope_id") WHERE "notifications"."read_at" is null;--> statement-breakpoint
CREATE INDEX "notification_pending" ON "notifications" USING btree ("created_at") WHERE "notifications"."dispatched_at" is null;