CREATE TABLE "deliverable_specs" (
	"version_id" uuid NOT NULL,
	"position" integer NOT NULL,
	"spec" jsonb NOT NULL,
	CONSTRAINT "deliverable_specs_version_id_position_pk" PRIMARY KEY("version_id","position"),
	CONSTRAINT "spec_position" CHECK ("deliverable_specs"."position">0)
);
--> statement-breakpoint
CREATE TABLE "project_versions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"definition_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"state" text DEFAULT 'draft' NOT NULL,
	"rubric_id" uuid NOT NULL,
	"body" jsonb NOT NULL,
	"author" uuid NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "project_lifecycle" CHECK ("project_versions"."state" in ('draft','published','retired') and "project_versions"."version">0 and "project_versions"."revision">0)
);
--> statement-breakpoint
CREATE TABLE "project_definitions" (
	"id" uuid PRIMARY KEY NOT NULL,
	"program_id" uuid NOT NULL
);
--> statement-breakpoint
ALTER TABLE "deliverable_specs" ADD CONSTRAINT "deliverable_specs_version_id_project_versions_id_fk" FOREIGN KEY ("version_id") REFERENCES "public"."project_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_versions" ADD CONSTRAINT "project_versions_definition_id_project_definitions_id_fk" FOREIGN KEY ("definition_id") REFERENCES "public"."project_definitions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_versions" ADD CONSTRAINT "project_versions_rubric_id_rubric_versions_id_fk" FOREIGN KEY ("rubric_id") REFERENCES "public"."rubric_versions"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_versions" ADD CONSTRAINT "project_versions_author_user_id_fk" FOREIGN KEY ("author") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "project_definitions" ADD CONSTRAINT "project_definitions_program_id_programs_id_fk" FOREIGN KEY ("program_id") REFERENCES "public"."programs"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "project_edition" ON "project_versions" USING btree ("definition_id","version");--> statement-breakpoint
CREATE UNIQUE INDEX "project_draft" ON "project_versions" USING btree ("definition_id") WHERE "project_versions"."state"='draft';--> statement-breakpoint
CREATE INDEX "project_program" ON "project_definitions" USING btree ("program_id","id");
--> statement-breakpoint
CREATE FUNCTION guard_project_version() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.revision <> OLD.revision + 1 OR
     (NEW.id, NEW.definition_id, NEW.version, NEW.author) IS DISTINCT FROM
     (OLD.id, OLD.definition_id, OLD.version, OLD.author) OR
     OLD.state = 'retired' OR
     (OLD.state = 'published' AND NEW.state <> 'retired') OR
     (OLD.state = 'draft' AND NEW.state = 'retired') OR
     (NEW.state <> 'draft' AND (NEW.body, NEW.rubric_id) IS DISTINCT FROM (OLD.body, OLD.rubric_id)) THEN
    RAISE EXCEPTION 'Invalid project version transition';
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER project_version_guard BEFORE UPDATE ON project_versions
FOR EACH ROW EXECUTE FUNCTION guard_project_version();
