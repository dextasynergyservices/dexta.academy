-- Run as migration owner after creating a separate, non-owner dexta_runtime role.
GRANT USAGE ON SCHEMA public TO dexta_runtime;
GRANT SELECT, INSERT, UPDATE, DELETE ON "user",session,account,two_factor,verification TO dexta_runtime;
GRANT SELECT ON access_scopes TO dexta_runtime;
GRANT SELECT, INSERT, UPDATE ON profiles,role_grants,invitations,email_outbox,stored_objects TO dexta_runtime;
GRANT SELECT, INSERT ON idempotency_keys,email_deliveries,email_suppressions TO dexta_runtime;
GRANT INSERT ON audit_events TO dexta_runtime;
GRANT SELECT, INSERT ON mfa_proofs TO dexta_runtime;
GRANT DELETE ON stored_objects TO dexta_runtime;
GRANT INSERT ON used_email_proofs TO dexta_runtime;
