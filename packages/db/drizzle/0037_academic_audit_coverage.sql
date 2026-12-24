-- Keep private payloads outside the reporting role. Legacy academic exports shared the roster action.
CREATE OR REPLACE VIEW academic_audit_history WITH (security_barrier=true) AS
SELECT id,scope_id,actor_id,
CASE WHEN action='export-roster' AND reason='Synthetic academic CSV' THEN 'export-academic' ELSE action END AS action,
created_at,
CASE WHEN reason ~* '(password|passphrase|secret|credential|token|authorization|bearer|api[ _-]?key|answer[ _-]?key|rationale|recruit|hiring|talent|private key|://|[a-z0-9_+=/-]{32,})'
 THEN '[redacted]' ELSE reason END AS reason
FROM audit_events
WHERE action IN ('workshop.create','workshop.reschedule','workshop.cancel','workshop.followup','attendance.record',
 'support.pause','support.review','support.resume','export-roster','export-academic',
 'graduation.review','graduation.publish','certificate.issue','certificate.revoke','certificate.reissue','ranking.policy');
--> statement-breakpoint
CREATE INDEX audit_recent_operations ON audit_events (created_at DESC,id DESC)
WHERE action IN ('workshop.create','workshop.reschedule','workshop.cancel','workshop.followup','attendance.record',
 'support.pause','support.review','support.resume','export-roster','export-academic',
 'graduation.review','graduation.publish','certificate.issue','certificate.revoke','certificate.reissue','ranking.policy');