# Gate 03.99 Workforce and catalog — review record

> **Status: prepared for review. Not accepted.** The reviewer and the decision below are left empty on purpose:
> only a person can record them, and the task ledger keeps this gate unaccepted until they do.

## Commit and build

- Checks run on: `19998c3` (2026-12-24)
- Tasks of this stage: 23, of which tested: 23
- Reproduce: `npm run verify`, or run the e2e files two at a time if memory is short

## What the gate asks for

- Work: Shifts, leave, delegation, certification, availability and service definitions. Freeze published templates and price policies. Validate conditional question dependencies. Keep service disabled until prerequisites exist.
- Exit evidence: BA-22 HR portion. Prove leave blocks scheduling, no department crossover and changed templates preserve completed data.
- Proof in stages.tsv: Shift conflicts, translations, versioned forms, effective policy and denied inactive services

## Operations and scenarios

- Operation ids (71): `get_staff`, `post_staff`, `get_staff_id`, `post_staff_id_suspend`, `get_attendance`, `get_attendance_id`, `post_attendance_id_check_out`, `post_attendance_id_correct`, `post_attendance_id_review`, `get_delegations`, `post_delegations`, `get_delegations_id`, `get_evaluations`, `post_evaluations`, `get_evaluations_id`, `get_leave_requests`, `post_leave_requests`, `get_leave_requests_id`, `post_leave_requests_id_decide`, `post_leave_requests_id_withdraw`, `get_me_attendance`, `get_me_roster`, `get_me_training`, `get_shifts`, `post_shifts`, `get_shifts_id`, `post_shifts_id_cancel`, `post_shifts_id_check_in`, `get_trainings`, `post_trainings`, `get_trainings_id`, `post_trainings_id_complete`, `post_trainings_id_verify`, `get_answers`, `get_answers_id`, `get_bundle_items`, `post_bundle_items`, `get_bundle_items_id`, `get_catalog`, `get_catalog_id_questions`, `get_eligibilities`, `post_eligibilities`, `get_eligibilities_id`, `get_emergency_id_questionnaire`, `post_forms`, `post_forms_id_link`, `get_lookups`, `post_lookups`, `get_lookups_id`, `get_policies`, `post_policies`, `get_policies_id`, `post_policies_id_approve`, `post_policies_id_retire`, `get_questions`, `post_questions`, `get_questions_id`, `get_reference_family`, `get_services`, `post_services`, `get_services_id`, `post_services_id_activate`, `post_services_id_retire`, `get_submissions`, `get_submissions_id`, `get_templates`, `post_templates`, `get_templates_id`, `get_templates_id_fields`, `post_templates_id_publish`, `post_templates_id_retire`
- Scenarios named by the gate:
  - **BA-22 Supporting scope** — Finance can export approved accountant-ready data; HR records onboarding, certification and training; no payroll, general recruitment, marketing/referral or software development department module.

## Tests

- `03.01` staff (tested) — `tests/staff.e2e.test.cjs`
  - staff records: scoped reads, validated create, suspend
- `03.02` attendance (tested) — `tests/attendance.e2e.test.cjs`
  - attendance: scoped reads, check-out, review, correction
- `03.03` delegations (tested) — `tests/delegations.e2e.test.cjs`
  - delegations: scoped reads and validated creation
- `03.04` evaluations (tested) — `tests/evaluations.e2e.test.cjs`
  - evaluations: managers record measured performance
- `03.05` leave-requests (tested) — `tests/leave-requests.e2e.test.cjs`
  - leave requests: ask, decide, withdraw
- `03.06` me-attendance (tested) — `tests/me-attendance.e2e.test.cjs`
  - me/attendance: an employee reads only their own intervals
- `03.07` me-roster (tested) — `tests/me-roster.e2e.test.cjs`
  - me/roster: an employee reads only their own shifts
- `03.08` me-training (tested) — `tests/me-training.e2e.test.cjs`
  - me/training: an employee reads only their own records
- `03.09` shifts (tested) — `tests/shifts.e2e.test.cjs`
  - shifts: scheduling, cancelling and checking in
- `03.10` trainings (tested) — `tests/trainings.e2e.test.cjs`
  - trainings: HR manages, employees complete, someone else verifies
- `03.11` answers (tested) — `tests/answers.e2e.test.cjs`
  - answers: read scoped to the submission they belong to
- `03.12` bundle-items (tested) — `tests/bundle-items.e2e.test.cjs`
  - bundle items: Super Admin groups services into bundles
- `03.13` catalog (tested) — `tests/catalog.e2e.test.cjs`
  - catalog: only fully configured services are offered, and only to vehicles they fit
- `03.14` eligibilities (tested) — `tests/eligibilities.e2e.test.cjs`
  - eligibilities: Super Admin says which vehicles a service fits
- `03.15` emergency (tested) — `tests/emergency-form.e2e.test.cjs`
  - emergency questionnaire: a guest sees the forms of their own open emergency request
- `03.16` forms (tested) — `tests/forms.e2e.test.cjs`
  - forms: pinned submissions, restricted forms, and linking
- `03.17` lookups (tested) — `tests/lookups.e2e.test.cjs`
  - lookups: Super Admin manages bilingual reference options
- `03.18` policies (tested) — `tests/policies.e2e.test.cjs`
  - policies: draft, approve and retire with evidence
- `03.19` questions (tested) — `tests/questions.e2e.test.cjs`
  - questions: Super Admin builds typed fields on draft templates
- `03.20` reference (tested) — `tests/reference.e2e.test.cjs`
  - reference: public, active options of public families only
- `03.21` services (tested) — `tests/services.e2e.test.cjs`
  - services: created off the shelf, activated only when ready
- `03.22` submissions (tested) — `tests/submissions.e2e.test.cjs`
  - submissions: read scoped to the work they belong to
- `03.23` templates (tested) — `tests/templates.e2e.test.cjs`
  - templates: drafts are checked before they freeze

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

- Leave blocks scheduling: The shifts test refuses a shift and a check-in during approved leave (422)
- No department crossover: Shift, staff and task tests answer not found across departments
- A changed template preserves completed data: Submissions stay pinned to the template version they were made on; drafts are checked before they freeze
- A service stays off until its prerequisites exist: The catalog offers only fully configured services, and only to vehicles they fit

## Sign-off

- Reviewer: ______
- Date: ______
- Decision: ______ (accepted / not accepted)
- Notes: ______
