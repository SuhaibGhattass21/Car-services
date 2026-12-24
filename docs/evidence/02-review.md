# Gate 02.99 Control — review record

> **Status: prepared for review. Not accepted.** The reviewer and the decision below are left empty on purpose:
> only a person can record them, and the task ledger keeps this gate unaccepted until they do.

## Commit and build

- Checks run on: `19998c3` (2026-12-24)
- Tasks of this stage: 10, of which tested: 10
- Reproduce: `npm run verify`, or run the e2e files two at a time if memory is short

## What the gate asks for

- Work: Implement request identity, idempotency, transaction context and audit first. Then task claims, manager review, dependencies, votes, private storage and outbox. Outbox worker claims committed rows in short batches, retries by key, handles failed delivery and exposes backlog.
- Exit evidence: BA-03, BA-10 authorization, BA-12, BA-14. Race two claimants. Prove repeated delivery is safe and an unauthorized media read fails.
- Proof in stages.tsv: Deduplication, atomic transitions, manager return, dual control, private assets, retryable outbox

## Operations and scenarios

- Operation ids (30): `get_tasks`, `get_tasks_id`, `post_tasks_id_cancel`, `post_tasks_id_claim`, `post_tasks_id_parallel`, `post_tasks_id_reassign`, `post_tasks_id_route`, `post_tasks_id_submit`, `get_approvals`, `post_approvals`, `get_approvals_id`, `get_exception_records`, `post_exception_records`, `get_exception_records_id`, `post_exception_records_id_apply`, `post_records_id_archive`, `patch_records_id_metadata`, `get_transitions`, `get_transitions_id`, `get_attachments`, `post_attachments`, `get_attachments_id`, `get_audit_events`, `get_audit_events_id`, `post_files_start`, `get_files_id_access`, `post_files_id_complete`, `get_files_id_status`, `get_records_id_version`, `post_sync_field`
- Scenarios named by the gate:
  - **BA-03 Department transfer** — Employee claims eligible task, submits; manager approves; route to next queue once. Rejection returns to queue with reason and manager notification.
  - **BA-10 Refund / adjustment** — Finance manager and Super Admin independently approve; original financial record remains visible and history reconciles.
  - **BA-12 Version / history** — Approved quote unaffected by later configuration change; completed checklist retains version; critical evidence replacement preserves original.
  - **BA-14 Offline conflict** — Field captures evidence offline; on synchronization conflicting server status is not silently changed. Review preserves evidence and current job integrity.

## Tests

- `02.01` tasks (tested) — `tests/tasks.e2e.test.cjs`
  - tasks: exclusive claims, evidence, manager decisions
- `02.02` approvals (tested) — `tests/approvals.e2e.test.cjs`
  - approvals: immutable votes on one revision, capacity decided by the server
- `02.03` exception-records (tested) — `tests/exception-records.e2e.test.cjs`
  - exception records: overrides need reasons, independent votes, and apply once
- `02.04` records (tested) — `tests/records.e2e.test.cjs`
  - records: allow-listed directory edits and guarded archiving
- `02.05` transitions (tested) — `tests/transitions.e2e.test.cjs`
  - transitions: read-only history, reached by who made the change
- `02.06` attachments (tested) — `tests/attachments.e2e.test.cjs`
  - attachments: visibility widens reach step by step
- `02.07` audit-events (tested) — `tests/audit-events.e2e.test.cjs`
  - audit events: Super Admin reads history with secrets hidden
- `02.08` files (tested) — `tests/files.e2e.test.cjs`
  - files: grants, verified completion, quarantine, clean-only access
- `02.09` records (tested) — `tests/record-versions.e2e.test.cjs`
  - record versions: only where the caller could already read or change the record
- `02.10` sync (tested) — `tests/sync.e2e.test.cjs`
  - sync: offline evidence is replayed against assigned tasks only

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

- Race two claimants: The tasks test fires two claims at once and exactly one wins
- Repeated delivery is safe: Every write takes an idempotency key and replays its receipt; notifications and exports are made once under their keys, shown by crash and replay tests
- An unauthorized media read fails: Files answer 403 without a grant and 404 to others; downloads are clean-only; attachment visibility widens step by step
- BA-03, BA-10 authorization, BA-12, BA-14: Transitions, approvals with independent votes, record versions and offline sync tests

### Findings

- The outbox worker the gate asks for did not exist: built in task 10.17: claims in short batches, retries by key with growing pauses, parks failures, replays by hand
- The worker exposed no backlog: fixed in this review: due, waiting, parked and the age of the oldest due event, with npm run outbox-backlog
- The backlog raises no alert: open: monitoring belongs to the release gate

### Conditions to settle

- An alert on a growing outbox backlog before the release gate

## Sign-off

- Reviewer: ______
- Date: ______
- Decision: ______ (accepted / not accepted)
- Notes: ______
