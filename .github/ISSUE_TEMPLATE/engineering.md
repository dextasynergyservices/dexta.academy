---

name: Engineering task
about: Link one original specification task to its requirements and verification
---

## Scope

- Task ID, source section, requirement IDs and priority
- Prerequisites and acceptance conditions
- UI IDs and reference screens, or the reason this is integration only
- Role, grant, track and resource scope
- Assigned owner and independent reviewer

## Verification

- Expected result and observed result for each acceptance condition
- Viewport, theme, locale, input method, zoom and reduced motion
- Loading, empty, restricted, closed, offline, failure, retry and confirmed outcomes as applicable
- Negative access, stale or duplicate requests, revocation and safe cache behavior
- Local commands, exit status and private redacted evidence paths
- Security, migration, rollback, contract and locale impact
- Branch, SHA, PR, static checks, reviewer decision and lead approval

## Example mapping

P2-E02-T02 covers UI-AUTH-004 under AUTH-01 and AUTH-05. Check the lead Cohorts screen with an assigned engineering scope. Preview a malformed CSV row, retry a valid invitation, check expiry and verify that an unassigned scope is denied. Record each result separately in PROGRESS.md.
