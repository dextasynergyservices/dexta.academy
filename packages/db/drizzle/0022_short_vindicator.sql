CREATE TABLE "chat_channels" (
	"id" text PRIMARY KEY NOT NULL,
	"latest" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "chat_markers" (
	"channel_id" text NOT NULL,
	"user_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"muted" boolean DEFAULT false NOT NULL,
	CONSTRAINT "chat_markers_channel_id_user_id_pk" PRIMARY KEY("channel_id","user_id"),
	CONSTRAINT "marker_position" CHECK ("chat_markers"."position">=0)
);
--> statement-breakpoint
CREATE TABLE "chat_messages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"channel_id" text NOT NULL,
	"author_id" uuid NOT NULL,
	"client_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"body" text NOT NULL,
	"reply_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "message_length" CHECK (length("chat_messages"."body") between 1 and 2000)
);
--> statement-breakpoint
ALTER TABLE "chat_markers" ADD CONSTRAINT "chat_markers_channel_id_chat_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."chat_channels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_markers" ADD CONSTRAINT "chat_markers_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_channel_id_chat_channels_id_fk" FOREIGN KEY ("channel_id") REFERENCES "public"."chat_channels"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "chat_messages" ADD CONSTRAINT "chat_messages_author_id_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "chat_dedup" ON "chat_messages" USING btree ("channel_id","author_id","client_id");--> statement-breakpoint
CREATE UNIQUE INDEX "chat_order" ON "chat_messages" USING btree ("channel_id","position");--> statement-breakpoint
CREATE INDEX "chat_rate" ON "chat_messages" USING btree ("author_id","created_at");