CREATE TABLE "programs" (
	"id" uuid PRIMARY KEY NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"archived_at" timestamp with time zone,
	CONSTRAINT "program_code_format" CHECK ("programs"."code" ~ '^[A-Z][A-Z0-9_-]{1,31}$')
);
--> statement-breakpoint
CREATE TABLE "tracks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"program_id" uuid NOT NULL,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"archived_at" timestamp with time zone,
	"competencies" text[] NOT NULL,
	CONSTRAINT "track_code_format" CHECK ("tracks"."code" ~ '^[A-Z][A-Z0-9_-]{1,31}$')
);
--> statement-breakpoint
ALTER TABLE "programs" ADD CONSTRAINT "programs_id_access_scopes_id_fk" FOREIGN KEY ("id") REFERENCES "public"."access_scopes"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "tracks" ADD CONSTRAINT "tracks_program_id_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "program_code" ON "programs" USING btree ("code");--> statement-breakpoint
CREATE UNIQUE INDEX "track_code" ON "tracks" USING btree ("program_id","code");