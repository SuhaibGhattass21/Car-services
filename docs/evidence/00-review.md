# Gate 00.99 Foundation — review record

> **Status: prepared for review. Not accepted.** The reviewer and the decision below are left empty on purpose:
> only a person can record them, and the task ledger keeps this gate unaccepted until they do.

## Commit and build

- Checks run on: `19998c3` (2026-12-24)
- Tasks of this stage: 1, of which tested: 1
- Reproduce: `npm run verify`, or run the e2e files two at a time if memory is short

## What the gate asks for

- Work: Fresh checkout, install, database setup, two migration passes, grants, lookup, probe, baseline contract check and restore. Create private repo and rules.
- Exit evidence: Local test output, clean CI including container build and restore, reviewed baseline risks. A missing remote run keeps this gate open.
- Proof in stages.tsv: Fresh checkout, repeat migrations, HTTP/worker checks, grants and recovery

## Operations and scenarios

- Operation ids (1): `get_catalog_lookups`
- Scenarios named by the gate: none

## Tests

- `00.01` catalog (tested) — `tests/e2e.test.cjs`
  - real HTTP, PostgreSQL and cursor projection
  - BullMQ probe and isolated worker readiness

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
- Recommended verdict: Accept with conditions

### Exit evidence found

- Fresh checkout, install, database setup, two migration passes, grants and restore: CI run 51597941431: isolated databases, bootstrap, migrate twice, grants and the restore drill all passed
- Container build: Same run: the image was built and both services answered readiness; the security run 51597941480 scanned the image and found nothing fixable at high or critical severity
- Baseline contract check: spec/verify.py passes in CI (5057 references, 28 payload examples, 177 transitions, 124 rule mappings, 22 scenarios)
- Reviewed baseline risks: docs/evidence/database-audit.md

### Findings

- Before this review the backend CI had never passed: 60 runs since 21 December failed, at the contract check and at the secret scan, so nothing after those steps had ever run: fixed: the contract check reads columns added by later migrations; one published test vector allow-listed by fingerprint
- The gate asks for a private repository; the repository is now public, changed by the owner during this review: open: owner decision. The history was scanned clean (214 commits)
- Branch protection, required checks and private vulnerability reporting cannot be verified from the repository: open: owner to enable
- Ten Dependabot pull requests are open, mostly major upgrades (NestJS 12, TypeScript 7, Node 26) raised one package at a time: mitigated: updates are now grouped and runtime majors held back; the open pull requests should be closed or rebased

### Conditions to settle

- The owner confirms the repository stays public, or makes it private again
- Branch protection requires the backend-ci and security checks

## Sign-off

- Reviewer: ______
- Date: ______
- Decision: ______ (accepted / not accepted)
- Notes: ______
