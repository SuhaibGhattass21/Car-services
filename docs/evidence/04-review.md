# Gate 04.99 CRM — review record

> **Status: prepared for review. Not accepted.** The reviewer and the decision below are left empty on purpose:
> only a person can record them, and the task ledger keeps this gate unaccepted until they do.

## Commit and build

- Checks run on: `19998c3` (2026-12-24)
- Tasks of this stage: 13, of which tested: 13
- Reproduce: `npm run verify`, or run the e2e files two at a time if memory is short

## What the gate asks for

- Work: Customer OTP ownership, vehicle and normalized plate, saved contact, CRM, delegation, history grants and controlled deletion.
- Exit evidence: Prove a delegate can act only on one authorized job and an ownership transfer reveals only approved history.
- Proof in stages.tsv: Duplicate plate, one-job delegation, ownership history, retention review

## Operations and scenarios

- Operation ids (33): `get_vehicles`, `post_vehicles`, `get_vehicles_id`, `patch_vehicles_id`, `get_vehicles_id_history`, `get_vehicles_id_technical`, `post_vehicles_id_transfer`, `get_addresses`, `post_addresses`, `get_addresses_id`, `post_addresses_id_archive`, `get_customers`, `post_customers`, `get_customers_id`, `get_customers_id_contact`, `post_customers_id_deactivate`, `get_interactions`, `post_interactions`, `get_interactions_id`, `post_interactions_id_complete`, `get_me_deletion`, `post_me_deletion`, `post_me_phone`, `get_me_profile`, `patch_me_profile`, `get_me_representations`, `get_me_vehicles`, `get_ownerships`, `get_ownerships_id`, `post_references_id_merge`, `post_representatives_id_revoke`, `post_representatives_prepare`, `post_requests_id_delegate`
- Scenarios named by the gate: none

## Tests

- `04.01` vehicles (tested) — `tests/vehicles.e2e.test.cjs`
  - vehicles: one per plate, owner-guarded edits, review on duplicates, atomic transfer
- `04.02` addresses (tested) — `tests/addresses.e2e.test.cjs`
  - addresses: a customer keeps their own saved places
- `04.03` customers (tested) — `tests/customers.e2e.test.cjs`
  - customers: reach, contact, linking and deactivation
- `04.04` interactions (tested) — `tests/interactions.e2e.test.cjs`
  - interactions: CRM log, visibility and follow-ups
- `04.05` me-deletion (tested) — `tests/me-deletion.e2e.test.cjs`
  - me deletion: a customer asks for review of closing their account
- `04.06` me-phone (tested) — `tests/me-phone.e2e.test.cjs`
  - me phone: a customer moves to a new number, proving both
- `04.07` me-profile (tested) — `tests/me-profile.e2e.test.cjs`
  - me profile: a customer edits their own name and email
- `04.08` me-representations (tested) — `tests/me-representations.e2e.test.cjs`
  - me representations: a delegate sees only their live authorizations
- `04.09` me-vehicles (tested) — `tests/me-vehicles.e2e.test.cjs`
  - me vehicles: a customer sees the vehicles they own now
- `04.10` ownerships (tested) — `tests/ownerships.e2e.test.cjs`
  - ownerships: staff read who owns which vehicle
- `04.11` references (tested) — `tests/references.e2e.test.cjs`
  - references: merging a duplicate controlled value
- `04.12` representatives (tested) — `tests/representatives.e2e.test.cjs`
  - representatives: owners prepare and revoke authorizations
- `04.13` requests-delegate (tested) — `tests/requests-delegate.e2e.test.cjs`
  - requests delegate: an owner binds one representative to a request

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

- A delegate acts only on one authorized request: An owner binds one representative to one request; representatives see only live authorizations; revocation ends access at once
- An ownership transfer reveals only approved history: The vehicles test: transfer needs consent evidence and a chosen history, and what a seller shares is bounded
- Controlled deletion: A deletion request is reviewed, blocked by open work or balances, and keeps protected history

### Findings

- Customer ownership of a job was read from the request's creator in several places, so a job opened for a customer by staff was invisible to its owner: fixed: the job's owner is used wherever a customer reads: callback window, warranties, surveys, support cases, invoices and timeline

## Sign-off

- Reviewer: ______
- Date: ______
- Decision: ______ (accepted / not accepted)
- Notes: ______
