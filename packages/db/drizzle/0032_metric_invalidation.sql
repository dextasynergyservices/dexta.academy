-- Invalidate only the changed learner. Timed release boundaries also expire cached rows.
CREATE FUNCTION invalidate_learner_metrics() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE learner_metrics SET stale_after = '-infinity'
    WHERE enrollment_id = NEW.enrollment_id;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER reflection_metrics AFTER INSERT OR UPDATE ON lesson_reflections FOR EACH ROW EXECUTE FUNCTION invalidate_learner_metrics();
--> statement-breakpoint
CREATE TRIGGER resource_metrics AFTER INSERT OR UPDATE ON resource_progress FOR EACH ROW EXECUTE FUNCTION invalidate_learner_metrics();
--> statement-breakpoint
CREATE TRIGGER checks_metrics AFTER INSERT OR UPDATE ON check_progress FOR EACH ROW EXECUTE FUNCTION invalidate_learner_metrics();
--> statement-breakpoint
CREATE TRIGGER credit_metrics AFTER INSERT ON lesson_credits FOR EACH ROW EXECUTE FUNCTION invalidate_learner_metrics();
--> statement-breakpoint
CREATE TRIGGER override_metrics AFTER INSERT ON activity_overrides FOR EACH ROW EXECUTE FUNCTION invalidate_learner_metrics();
--> statement-breakpoint
CREATE FUNCTION invalidate_track_metrics() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME = 'cohort_tracks' THEN
    UPDATE learner_metrics SET stale_after='-infinity' WHERE scope_id=NEW.id;
  ELSE
    UPDATE learner_metrics SET stale_after='-infinity' WHERE scope_id=(SELECT scope_id FROM release_plans WHERE id=NEW.id);
  END IF;
  RETURN NEW;
END;
$$;
--> statement-breakpoint
CREATE TRIGGER curriculum_metrics AFTER UPDATE OF curriculum_id ON cohort_tracks FOR EACH ROW EXECUTE FUNCTION invalidate_track_metrics();
--> statement-breakpoint
CREATE TRIGGER release_metrics AFTER INSERT OR UPDATE ON activity_releases FOR EACH ROW EXECUTE FUNCTION invalidate_track_metrics();
--> statement-breakpoint
CREATE VIEW academic_audit_history WITH (security_barrier=true) AS
SELECT id,scope_id,actor_id,action,created_at,reason FROM audit_events
WHERE action IN ('workshop.create','workshop.reschedule','workshop.cancel','workshop.followup','support.pause','support.review','export-roster');
