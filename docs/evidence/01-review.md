# Gate 01.99 Identity — review record

> **Status: prepared for review. Not accepted.** The reviewer and the decision below are left empty on purpose:
> only a person can record them, and the task ledger keeps this gate unaccepted until they do.

## Commit and build

- Checks run on: `19998c3` (2026-12-24)
- Tasks of this stage: 18, of which tested: 18
- Reproduce: `npm run verify`, or run the e2e files two at a time if memory is short

## What the gate asks for

- Work: Establish staff identity administration and one-time first admin provisioning before protected actions. Implement secure password verification and recovery, MFA enrollment/step-up, OTP challenges, sessions, CSRF, role grants and revocation. Use isolated fake adapters in tests.
- Exit evidence: BA-11. Replay, wrong purpose, wrong customer, disabled account, expired factor and cross-department denials. Lock down the first-admin path after use.
- Proof in stages.tsv: Separate user and staff paths, OTP replay, session expiry, denial, role and object access

## Operations and scenarios

- Operation ids (28): `post_auth_staff`, `post_auth_activate`, `post_auth_activation_factor`, `post_auth_challenges`, `post_auth_mfa_enroll`, `post_auth_logout`, `get_auth_me`, `post_auth_recover`, `post_auth_refresh`, `post_auth_reset`, `post_auth_sessions_id_revoke`, `get_auth_sessions`, `post_auth_verify`, `get_departments`, `post_departments`, `get_departments_id`, `get_grant_rules`, `post_grant_rules`, `get_grant_rules_id`, `post_identities`, `post_identities_id_disable`, `get_roles`, `post_roles`, `get_roles_id`, `post_roles_id_permissions`, `get_staff_roles`, `post_staff_roles`, `get_staff_roles_id`
- Scenarios named by the gate:
  - **BA-11 Permission boundaries** — External organization cannot log in; contracted field staff see assigned tasks only; technical/procurement cannot see overall margin; customer sees selling prices only.

## Tests

- `01.01` auth-staff (tested) — `tests/identity.e2e.test.cjs`
  - staff sign in: success, denial, MFA, replay, lockout
- `01.02` auth-activate (tested) — `tests/activate.e2e.test.cjs`
  - staff activation: single use, enrollment only, no session
- `01.03` auth-activation-factor (tested) — `tests/activate.e2e.test.cjs`
  - staff activation: single use, enrollment only, no session
- `01.04` auth-challenges (tested) — `tests/challenges-bound.e2e.test.cjs`
  - dispatch, quote and step_up challenges
- `01.05` auth-enroll (tested) — `tests/mfa-enroll.e2e.test.cjs`
  - post_auth_mfa_enroll binds an authenticator app
- `01.06` auth-logout (tested) — `tests/me-logout.e2e.test.cjs`
  - get_auth_me and post_auth_logout
- `01.07` auth-me (tested) — `tests/me-logout.e2e.test.cjs`
  - get_auth_me and post_auth_logout
- `01.08` auth-recover (tested) — `tests/recover.e2e.test.cjs`
  - post_auth_recover is generic and sends one secret to the phone on file
- `01.09` auth-refresh (tested) — `tests/refresh.e2e.test.cjs`
  - post_auth_refresh rotates the session once
- `01.10` auth-reset (tested) — `tests/reset.e2e.test.cjs`
  - post_auth_reset consumes the recovery secret and keeps MFA
- `01.11` auth-revoke (tested) — `tests/revoke-session.e2e.test.cjs`
  - post_auth_sessions_id_revoke revokes own sessions only
- `01.12` auth-sessions (tested) — `tests/sessions.e2e.test.cjs`
  - get_auth_sessions lists only the caller active sessions
- `01.13` auth-verify (tested) — `tests/verify.e2e.test.cjs`
  - customer login and registration code verification
- `01.14` departments (tested) — `tests/departments.e2e.test.cjs`
  - departments need an organization grant
- `01.15` grant-rules (tested) — `tests/grant-rules.e2e.test.cjs`
  - grant rules need an organization grant and a real operation
- `01.16` identities (tested) — `tests/identities.e2e.test.cjs`
  - identities: invite and disable
- `01.17` roles (tested) — `tests/roles.e2e.test.cjs`
  - roles and permission replacement
- `01.18` staff-roles (tested) — `tests/staff-roles.e2e.test.cjs`
  - staff roles: one department, no overlap, live effect

## Observed results

Run on `19998c3` (2026-12-24), Windows 11, Node 24.11, PostgreSQL 16 and Redis 7 in Docker, test files run two at a time:

| Step | Result |
|---|---|
| Guard, lint, typecheck, build, unit tests | passed: 40 of 40 unit tests |
| Database migrate and grants | ran without error |
| Integration tests | passed: 8 of 8 |
| End-to-end tests | not completed on this commit: the run was stopped for lack of memory. The last complete run is below; CI runs the whole suite on each push |

The last complete end-to-end run, on `2f91b80`, covers the whole suite and not only this stage: 182 of 182 passing, 0 failing. The reviewer should require a complete run on the commit being accepted.

## Environment

- Windows 11, Node 24.11, PostgreSQL 16 and Redis 7 in Docker, test files run two at a time
- Local, not a clean staging environment: this record does not stand in for the release candidate or live gates.

## Residual issues

- None recorded by the preparer. The reviewer adds any found.

## Rollback action

- Application: redeploy the previous image by digest (`rollback` mode of the release workflow), or `git revert` the stage's commits.
- Database: migrations are additive and never edited once applied; restore from backup (`scripts/restore.sh`) if a rollback must undo data.

## Protected logs

- Run id: ______ (CI run of the commit above; add the id, never the log)

## Agent review (a recommendation, not a decision)

- Reviewer: Independent review by the preparing agent, at the owner's request
- Recommended verdict: Accept

### Exit evidence found

- BA-11 permission boundaries: Grant rules, roles and staff roles need an organization grant; a staff member has one department with no overlap and role changes take effect live
- Replay: Staff sign-in covers replay and lockout; activation is single use and creates no session; recovery is generic and sends one secret
- Wrong purpose and wrong customer: Challenges refuse unknown purposes and bind a code to purpose, target, revision, digest and actor; a stranger's phone gets the same answer as a known one
- Disabled account: Identities test: invite and disable
- Expired factor: Refresh, reset and sessions tests
- Cross-department denial: A task of another department answers not found; staff roles allow one department
- Lock down the first admin path: The seed test shows a second admin is refused once the first exists

### Findings

- Sign-in, recovery and guest intake were limited per account but not per client address: fixed: a Redis counter limits each address, more strictly on those routes
- Production was never given MFA_KEY, so no second factor could be enrolled there: fixed in Terraform and the secrets script; the API and worker now refuse to start with a bad key
- MFA_KEY also seals push tokens and has no backup or rotation procedure; losing it locks enrolled users out: open: write the procedure before release

### Conditions to settle

- A documented backup and rotation procedure for MFA_KEY before the release gate

## Sign-off

- Reviewer: ______
- Date: ______
- Decision: ______ (accepted / not accepted)
- Notes: ______
