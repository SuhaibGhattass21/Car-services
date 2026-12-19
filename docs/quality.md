# Security, CI and audit checklist

## Each push and pull request

The backend-ci workflow runs quality and infrastructure checks on every push or pull request. Both jobs should be required on main. Deployment uses a separate manual workflow with an independent review. Restrict direct pushes and protect workflow files. Keep the repository private. The deployment model has a separate one-time operator step for master credentials.

**Quality job.** Gitleaks scans Git history with redacted output. The job installs from the lockfile without lifecycle scripts, audits dependencies at high severity, checks formatting and import boundaries, checks the checksum ledger and task coverage, builds TypeScript and runs unit tests. A change to existing API declarations requires compatibility notes under docs/contracts. The contract checker verifies cross-links and positive and negative payload shapes. It cannot prove service implementation or backward compatibility. Test changed DTOs against existing clients.

**Data and runtime.** Fresh Compose PostgreSQL and Redis, role bootstrap, migrations twice, privileges, live dictionary and negative tests, application and worker E2E, dump and restore, image build and endpoint checks. The test job removes only its ephemeral GitHub runner volumes. Production and local human data are outside the test target.

**Infrastructure.** Terraform formatting, provider initialization without remote state and validation of both roots. Shell parsing checks the deployment entrypoint. Review the actual plan and effective IAM per environment. Passing terraform validate cannot confirm service quotas or live IAM behavior.

## Required implementation controls

| Area | Control and proof |
|---|---|
| Identity | Separate contact, login, registration, initial fee and quote OTP purposes. Bind the verified number, request ID and revision, expire challenges, limit attempts and invalidate on success. Test replay, changed phone, expired code and account enumeration. |
| Staff | Hash passwords using a reviewed password library, use MFA for privileged roles, rotate sessions and revoke them on disablement. Use Secure, HttpOnly and appropriate SameSite cookies, CSRF checks on browser writes, and a precise origin allow-list. Verify contractor access expires on reassignment. |
| Authorization | Default deny. Derive actor from session, then check operation, active department, assignment, owner link, state and distinct approvers. Reject changes to actor, cost, approval or state through general metadata endpoints. Enforce the same visibility in exports and downloads. |
| Boundaries | Validate request size, JSON shape, scalar ranges and ID format. Reject unknown properties. Use parameterized queries and explicit sort/projection allow-lists. Rate-limit by endpoint plus identity, device or verified number. Tune shared-IP thresholds by observed mobile traffic. |
| Evidence | Clean status before attachment, size/type and actual-content checks, private signed delivery and retained revisions. Test wrong job, file substitution after signature and old download grants. Keep secrets, location, phone and content out of logs. |
| Money | Use a replay key and exact version check for every write. Test two independent role votes, duplicate receipt, existing deposit, revised quote and linked outstanding balance. Reconcile an unknown payout before retry. |
| Worker | Commit event and business record together. Test crash after persistence, duplicate delivery, Redis outage, reconnection and provider timeout. A retry cannot create a second charge, corrective order or signature. |
| Operational safety | Track failure rate, queue age, worker count, database headroom, location freshness, missed updates, migration outcome, backup age and failed release. Alarm owners must demonstrate real receipt. |

The sample lookup is public. Business authorization, distributed throttling, real job workers and provider integrations are future tasks. Do not expose additional endpoints until these controls cover their dependencies. The application security target is stricter than the sample's limited surface.

## Review decisions

- **Tested** means an actual behavior was observed with a named check against this source revision. Record known gaps. A generated file, table or matching operation name does not establish behavior.
- **Blocked** means the relevant step has been attempted and needs a specific prerequisite. State a reproducible failure, owner and next action. Prevent the affected release.
- **Accepted** requires independent human evidence and all dependent steps. A passing static validator verifies the structure of evidence only. Production authorization remains with the nominated operator.
- **Deferred** belongs to the policy register. No live override or hardcoded fallback can activate a deferred value.

## Practical test budget

Use the cheapest test that reproduces the defect. For a pure rule run one named unit test. For state, grant, database or cross-record behavior run the affected integration case against PostgreSQL and a denial test. For a changed caller or queue contract exercise a full HTTP or worker path. Run the complete suite once before review. Keep generated load and fault injection out of routine pushes. Run representative scale, old-client compatibility, recovery and rollback in isolated staging at release candidate time.

Proposed engineering exercise from PRD page 26 uses 10,000 customers, 20,000 jobs, 100,000 payments or allocations, 50 sessions initially and 250 for growth. Observe p95, request errors and saturation for 30 minutes. Measure telemetry separately. Targets remain proposals. Never report measured numbers without the workload, hardware and raw evidence.

## Evidence needed to unlock production

The task ledger, reviewer files and release manifest must agree. Keep an explicit handler-to-test mapping for each implemented operation in its evidence record. Confirm the registered API surface against OpenAPI and all 22 acceptance scenarios before 11.99. A reviewer must inspect the evidence and protect the environment. The script rejects missing records, incomplete earlier tasks and missing review documentation. It cannot judge the truth of written approval, security posture or live operator authority.
