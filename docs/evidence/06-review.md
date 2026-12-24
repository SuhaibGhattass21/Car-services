# Gate 06.99 Field — review record

> **Status: prepared for review. Not accepted.** The reviewer and the decision below are left empty on purpose:
> only a person can record them, and the task ledger keeps this gate unaccepted until they do.

## Commit and build

- Checks run on: `19998c3` (2026-12-24)
- Tasks of this stage: 21, of which tested: 21
- Reproduce: `npm run verify`, or run the e2e files two at a time if memory is short

## What the gate asks for

- Work: District and personnel eligibility, dispatch attempts, failed attendance, fleet, separate transport consent, fresh handover evidence, source-bound telemetry, offline conflict handling and incident routing.
- Exit evidence: BA-07, 14, 16, 18 and transport portion of 19. Test device loss, delayed pins, wrong district and two distinct signers.
- Proof in stages.tsv: District, offline conflict, separate GPS, transfer, signing and failed tow

## Operations and scenarios

- Operation ids (61): `post_jobs_id_dispatch`, `get_delays`, `post_delays`, `get_delays_id`, `get_dispatches`, `get_dispatches_id`, `post_dispatches_id_status`, `get_districts`, `post_districts`, `get_districts_id`, `get_districts_id_eligible`, `get_field_assignments`, `get_field_assignments_id_brief`, `get_field_assignments_id_work`, `get_field_reports`, `post_field_reports`, `get_field_reports_id`, `post_field_reports_id_tow_decision`, `get_fleet_events`, `post_fleet_events`, `get_fleet_events_id`, `get_fleet_units`, `post_fleet_units`, `get_fleet_units_id`, `get_team_members`, `post_team_members`, `get_team_members_id`, `get_teams`, `post_teams`, `get_teams_id`, `post_teams_id_availability`, `post_teams_id_district`, `post_teams_id_members`, `get_custodies`, `get_custodies_id`, `post_custodies_id_handovers`, `get_field_legs`, `get_fleet_map`, `get_handovers`, `get_handovers_id`, `get_handovers_id_packet`, `post_handovers_id_sign`, `post_handovers_id_submit`, `get_handovers_id_summary`, `post_handovers_id_verify`, `post_jobs_id_custody`, `get_jobs_id_handovers`, `get_jobs_id_location`, `get_legs`, `post_legs`, `get_legs_id`, `post_legs_id_transition`, `get_signatures`, `get_signatures_id`, `post_track_sources_id_authorize`, `get_tracking`, `post_tracking`, `get_tracking_id`, `post_tracking_id_end`, `get_tracking_id_positions`, `post_tracking_id_positions`
- Scenarios named by the gate:
  - **BA-07 Dual handover** — Customer/app and field employee sign independently; administration verifies condition including interior/belongings/keys and fresh pin; documented missing-location exception; missing signature requires dual approvals.
  - **BA-14 Offline conflict** — Field captures evidence offline; on synchronization conflicting server status is not silently changed. Review preserves evidence and current job integrity.
  - **BA-16 Technical and district dispatch** — Operations logs verification where required, critical flag and readiness; only a qualified available team allocated to request district can be dispatched. No cross-district fallback.
  - **BA-18 GPS telemetry** — During authorized activity, both field unit and customer-vehicle locations update with source/time; stale/unavailable readings clearly labeled. Handovers require independent fresh pin or authorized logged exception.
  - **BA-19 Towing versus repair** — Customer accepts disclosed transport charge before movement, then separately approves final repair scope by in-app OTP after diagnosis. No repair authorization inferred from tow approval.

## Tests

- `06.01` jobs-dispatch (tested) — `tests/dispatch-create.e2e.test.cjs`
  - dispatch: Operations sends a local, qualified, on-shift team to a job
- `06.02` delays (tested) — `tests/dispatch-delays.e2e.test.cjs`
  - delays: Operations documents what held a job up, within its reach
- `06.03` dispatches (tested) — `tests/dispatch-status.e2e.test.cjs`
  - dispatches: the crew moves a dispatch along, Operations reads and steps in
- `06.04` districts (tested) — `tests/dispatch-districts.e2e.test.cjs`
  - districts: SA defines districts, Operations finds the teams free to go
- `06.05` field (tested) — `tests/dispatch-field.e2e.test.cjs`
  - field: the crew sees their own assignments, brief and authorized work
- `06.06` field-reports (tested) — `tests/dispatch-field-reports.e2e.test.cjs`
  - field reports: inspectors file findings, Operations decides on towing
- `06.07` fleet-events (tested) — `tests/dispatch-fleet-events.e2e.test.cjs`
  - fleet events: Fleet records fuel, maintenance and breakdowns
- `06.08` fleet-units (tested) — `tests/dispatch-fleet-units.e2e.test.cjs`
  - fleet units: Fleet keeps the register of service vehicles
- `06.09` team-members (tested) — `tests/dispatch-team-members.e2e.test.cjs`
  - team members: Operations rosters staff onto teams
- `06.10` teams (tested) — `tests/dispatch-teams.e2e.test.cjs`
  - teams: Operations builds, moves and staffs field teams
- `06.11` custodies (tested) — `tests/custody-custodies.e2e.test.cjs`
  - custody: custodies and the handover drafts that move a vehicle
- `06.12` field (tested) — `tests/custody-field-legs.e2e.test.cjs`
  - field legs: the crew sees their own journeys
- `06.13` fleet (tested) — `tests/custody-fleet-map.e2e.test.cjs`
  - fleet map: units with freshness
- `06.14` handovers (tested) — `tests/custody-handovers.e2e.test.cjs`
  - handovers: seal, sign and verify
- `06.15` jobs-custody (tested) — `tests/custody-job-custody.e2e.test.cjs`
  - jobs custody: attach a job to the vehicle chain
- `06.16` jobs-handovers (tested) — `tests/custody-job-handovers.e2e.test.cjs`
  - jobs handovers: a job lists its packets
- `06.17` jobs-location (tested) — `tests/custody-job-location.e2e.test.cjs`
  - jobs location: last known position of the job vehicle
- `06.18` legs (tested) — `tests/custody-legs.e2e.test.cjs`
  - legs: plan, read and move a leg
- `06.19` signatures (tested) — `tests/custody-signatures.e2e.test.cjs`
  - signatures: read who confirmed a packet
- `06.20` track-sources (tested) — `tests/custody-track-sources.e2e.test.cjs`
  - track sources: approve tracking of a vehicle or unit
- `06.21` tracking (tested) — `tests/custody-tracking.e2e.test.cjs`
  - tracking: bind, report, read and end a position source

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

- BA-07 dual handover, two distinct signers: Both the customer side and the field side must sign, the verifier cannot be a signer, and an unauthorized representative is refused
- Delayed pins: A handover needs a fresh pin or an approved exception
- Wrong district: Dispatch sends only a local, qualified, on-shift team
- Device loss, BA-14 offline conflict: Offline evidence replays only against assigned tasks; a revoked device cannot change business state
- BA-18 source-bound telemetry: Tracking binds to an authorized source and ends when the vehicle is returned
- Transport portion of BA-19: Legs, fee offers and their own acceptance are separate from repair approval

## Sign-off

- Reviewer: ______
- Date: ______
- Decision: ______ (accepted / not accepted)
- Notes: ______
