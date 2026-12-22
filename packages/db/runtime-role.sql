-- Run as migration owner after creating a separate, non-owner dexta_runtime role.
GRANT USAGE ON SCHEMA public TO dexta_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON "user",session,account,two_factor,verification TO dexta_runtime;
GRANT SELECT ON access_scopes TO dexta_runtime;
GRANT INSERT (id,kind,label), UPDATE (label) ON access_scopes TO dexta_runtime;
GRANT SELECT, INSERT, UPDATE ON programs,tracks TO dexta_runtime;
GRANT SELECT, INSERT, UPDATE ON cohorts,cohort_tracks TO dexta_runtime;
GRANT SELECT, INSERT, UPDATE(retired_at) ON published_versions TO dexta_runtime;
GRANT SELECT, INSERT ON content_manifests TO dexta_runtime;
GRANT SELECT, INSERT, UPDATE(removed_at) ON release_team_members TO dexta_runtime;
GRANT SELECT, INSERT ON lesson_checks TO dexta_runtime;
GRANT SELECT, INSERT, UPDATE(state,updated_at) ON check_progress TO dexta_runtime;
GRANT SELECT, INSERT ON lesson_credits,migration_mappings,learning_notices,release_plans,activity_overrides TO dexta_runtime;
GRANT SELECT, INSERT, UPDATE ON activity_releases,resource_progress,lesson_reflections TO dexta_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON content_drafts TO dexta_runtime;
GRANT SELECT, INSERT, UPDATE ON enrollments TO dexta_runtime;
GRANT SELECT, INSERT, DELETE ON staff_assignments,cohort_calendar TO dexta_runtime;
GRANT SELECT, INSERT, UPDATE ON profiles,role_grants,invitations,email_outbox,stored_objects TO dexta_runtime;
GRANT SELECT, INSERT ON idempotency_keys,email_deliveries,email_suppressions TO dexta_runtime;
GRANT INSERT ON audit_events TO dexta_runtime;
GRANT SELECT, INSERT ON mfa_proofs TO dexta_runtime;
GRANT DELETE ON stored_objects TO dexta_runtime;
GRANT INSERT ON used_email_proofs TO dexta_runtime;

GRANT SELECT, INSERT, UPDATE ON assessment_versions,assessment_keys,rubric_versions TO dexta_runtime;

GRANT SELECT,INSERT,UPDATE(revision,answers,disclosure,submitted_at,earned) ON assessment_attempts TO dexta_runtime;
GRANT SELECT,INSERT,UPDATE ON assessment_reviews TO dexta_runtime;
GRANT SELECT,INSERT ON assessment_results,assessment_outbox TO dexta_runtime;

GRANT SELECT,INSERT ON skill_verifications,grade_snapshots,ranking_policies TO dexta_runtime;
GRANT SELECT,INSERT,UPDATE ON ranking_privacy TO dexta_runtime;
GRANT SELECT,INSERT,UPDATE,DELETE ON ranking_projection TO dexta_runtime;
