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
GRANT SELECT, INSERT ON project_definitions,deliverable_specs TO dexta_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON project_versions TO dexta_runtime;
GRANT SELECT,INSERT ON project_assignments,project_revision_requests,project_outbox TO dexta_runtime;
GRANT SELECT,INSERT,UPDATE(evidence,revision,submitted_at) ON project_submissions TO dexta_runtime;
GRANT SELECT, INSERT ON team_releases, milestone_instances, team_activity TO dexta_runtime;
GRANT SELECT, INSERT, UPDATE(mentor_id, revision) ON teams TO dexta_runtime;
GRANT SELECT, INSERT, UPDATE(ended_at) ON team_members TO dexta_runtime;
GRANT SELECT, INSERT, UPDATE(status, blocker, revision, owner_id) ON project_tasks TO dexta_runtime;
GRANT SELECT, INSERT ON team_proposals, team_confirmations, team_deliveries, private_contributions, shared_reviews, defence_reviews TO dexta_runtime;
GRANT SELECT, INSERT, UPDATE(latest) ON chat_channels TO dexta_runtime;
GRANT SELECT, INSERT ON chat_messages TO dexta_runtime;
GRANT SELECT, INSERT, UPDATE(position, muted) ON chat_markers TO dexta_runtime;
GRANT SELECT,INSERT,UPDATE(resolved) ON discussion_threads TO dexta_runtime;
GRANT SELECT,INSERT,UPDATE(body,revision,verified_by,deleted) ON discussion_posts TO dexta_runtime;
GRANT SELECT,INSERT ON discussion_revisions,moderation_actions TO dexta_runtime;
GRANT SELECT,INSERT,UPDATE(status,revision) ON moderation_reports TO dexta_runtime;
GRANT SELECT,INSERT,UPDATE(report_id,restricted) ON channel_restrictions TO dexta_runtime;
GRANT SELECT,INSERT,UPDATE(blocked) ON direct_blocks TO dexta_runtime;
GRANT SELECT,INSERT ON chat_attachments TO dexta_runtime;
GRANT SELECT, INSERT, UPDATE(read_at, dispatched_at) ON notifications TO dexta_runtime;
GRANT SELECT, INSERT, UPDATE ON notification_preferences TO dexta_runtime;
GRANT SELECT, INSERT, UPDATE(review,reviewed_at,revision,publisher,published_at,reason) ON project_recommendations TO dexta_runtime;
GRANT SELECT, INSERT, UPDATE(moderator,decision,reason,decided_at) ON peer_observations TO dexta_runtime;

-- Recent operational activity. The runtime cannot read reasons, actors, targets or change payloads.
GRANT SELECT (scope_id,action,created_at) ON audit_events TO dexta_runtime;
