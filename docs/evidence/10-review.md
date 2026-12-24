# Gate 10.99 Support — review record

> **Status: prepared for review. Not accepted.** The reviewer and the decision below are left empty on purpose:
> only a person can record them, and the task ledger keeps this gate unaccepted until they do.

## Commit and build

- Checks run on: `19998c3` (2026-12-24)
- Tasks of this stage: 17, of which tested: 17
- Reproduce: `npm run verify`, or run the e2e files two at a time if memory is short

## What the gate asks for

- Work: Callback timing, provider-specific warranty, CRM follow-up, notification fanout, reports, exports, expense and settlement. Complete real adapters for approved services.
- Exit evidence: BA-13, 17, 20 to 22. Internal edits send no milestone. Recheck report visibility at download. Reconcile job and partner amounts.
- Proof in stages.tsv: 14-day callback, provider claim, ledgers, D04, accountant and redacted analytics

## Operations and scenarios

- Operation ids (42): `post_exports`, `get_exports_id_status`, `get_claims`, `post_claims`, `get_claims_id`, `post_claims_id_decide`, `post_claims_id_review`, `get_jobs_id_callback_window`, `get_jobs_id_warranties`, `get_support_cases`, `post_support_cases`, `get_support_cases_id`, `post_support_cases_id_assess`, `post_support_cases_id_close`, `get_support_cases_id_customer_view`, `post_support_cases_id_resolve`, `get_surveys`, `get_surveys_id`, `post_surveys_id_respond`, `get_warranties`, `post_warranties`, `get_warranties_id`, `get_expenses`, `post_expenses`, `get_expenses_id`, `post_expenses_id_approve`, `post_expenses_id_dispute`, `post_expenses_id_void`, `get_settlements`, `post_settlements`, `get_settlements_id`, `post_settlements_id_approve`, `post_settlements_id_pay`, `post_settlements_id_reverse`, `get_devices`, `post_devices_register`, `post_devices_id_unregister`, `post_jobs_id_milestones`, `get_jobs_id_timeline`, `get_me_notifications`, `post_notifications_id_read`, `get_reports_report`
- Scenarios named by the gate:
  - **BA-13 Closure and after-sales** — Complete QC/payment/handover, request feedback and start separate 14-day priority callback; recurring related issue prioritized without free repair or general warranty promise. Reopen only via D04.
  - **BA-17 Customer progress** — Internal state change alone sends no milestone notification. Operations approved publication sends customer-safe notification; internal feedback and unpublished ETA are excluded.
  - **BA-20 Restricted reports and field roles** — Field engineer assists OTP account setup; technician and driver see authorized functions; customer cannot retrieve operations-only feedback, including via API/export.
  - **BA-21 Non-job purchases** — Company equipment purchase uses authorized internal purchase/expense, not customer quote; job purchases still require approved quote/deposit/PO and job-specific quantity controls.
  - **BA-22 Supporting scope** — Finance can export approved accountant-ready data; HR records onboarding, certification and training; no payroll, general recruitment, marketing/referral or software development department module.

## Tests

- `10.01` exports (tested) — `tests/evidence-exports.e2e.test.cjs`
  - exports: ask for a report file and follow its status
- `10.02` claims (tested) — `tests/quality-claims.e2e.test.cjs`
  - claims: raise, review and decide against provider terms
- `10.03` jobs-callback-window (tested) — `tests/quality-callback-window.e2e.test.cjs`
  - callback window: the owner sees the 14-day priority period
- `10.04` jobs-warranties (tested) — `tests/quality-job-warranties.e2e.test.cjs`
  - job warranties: the owner reads recorded provider coverage
- `10.05` support-cases (tested) — `tests/quality-support-cases.e2e.test.cjs`
  - support cases: open, assess, resolve, close and customer view
- `10.06` surveys (tested) — `tests/quality-surveys.e2e.test.cjs`
  - surveys: a voluntary answer, once, from the job owner
- `10.07` warranties (tested) — `tests/quality-warranties.e2e.test.cjs`
  - warranties: record documented provider coverage
- `10.08` expenses (tested) — `tests/finance-expenses.e2e.test.cjs`
  - expenses: record, dispute, approve and void incurred costs
- `10.09` settlements (tested) — `tests/finance-settlements.e2e.test.cjs`
  - settlements: match, approve, pay and reverse partner payments
- `10.10` devices (tested) — `tests/evidence-devices.e2e.test.cjs`
  - devices: revocable push destinations tied to a session
- `10.11` jobs-milestones (tested) — `tests/evidence-milestones.e2e.test.cjs`
  - milestones: publish a safe update and queue one notification
- `10.12` jobs-timeline (tested) — `tests/evidence-timeline.e2e.test.cjs`
  - timeline: owner and representative read published milestones
- `10.13` me-notifications (tested) — `tests/evidence-my-notifications.e2e.test.cjs`
  - my notifications: a customer reads only their delivered messages
- `10.14` notifications (tested) — `tests/evidence-notifications.e2e.test.cjs`
  - notifications: a customer marks their own message read
- `10.15` reports (tested) — `tests/evidence-reports.e2e.test.cjs`
  - reports: allow-listed aggregates within the caller reach
- `10.16` export-worker (tested) — `tests/evidence-export-worker.e2e.test.cjs`
  - export worker: build, publish and guard the files of queued exports
- `10.17` notification-worker (tested) — `tests/evidence-notification-worker.e2e.test.cjs`
  - notification worker: deliver announced milestones once, safely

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

- The approved category family for expenses is not named in the specifications. `expense_category` is used (`EXPENSE_CATEGORY_FAMILY`).
- Exportable reports and management report keys are chosen from the sources the specifications name; confirm the two lists.
- The closing outcome of a support case, its assessment notes and the dispute and void reasons of expenses are kept in audit events because their tables have no column.
- Provider references of delivered notifications are kept in audit events for the same reason.
- No storage provider is activated: exports fail with `storage_unavailable` until one is. No push provider is activated: only in-app messages are made.
- The PDF writer shows Latin text only; other scripts print as `?`. The spreadsheet keeps every character.
- SMS and WhatsApp delivery are not built: the specifications do not say which customers receive them.
- Settlement reversal uses the exception action `reverse_settlement`; confirm the name.
- Export rows are capped at 50,000 and the download window is 24 hours: both are proposed values.

## Rollback action

- Application: redeploy the previous image by digest (`rollback` mode of the release workflow), or `git revert` the stage's commits.
- Database: migrations are additive and never edited once applied; restore from backup (`scripts/restore.sh`) if a rollback must undo data.

## Protected logs

- Run id: ______ (CI run of the commit above; add the id, never the log)

## Agent review (a recommendation, not a decision)

- Reviewer: Independent review by the preparing agent, at the owner's request
- Recommended verdict: Accept with conditions

### Exit evidence found

- BA-13 closure and after-sales: The 14-day priority window starts at the verified return or at closure and is shown apart from warranty; recurring issues are assessed without granting free work
- BA-17 internal edits send no milestone: Only a published milestone queues a notification, once; late tasks tell no customer (tested)
- Recheck report visibility at download: A download needs the requester and both the export and the report's read grant at that moment; a revoked user is refused
- BA-20, BA-21: Restricted feedback and internal purchases (see gates 07 and 08)
- BA-22 accountant exports: Invoices, payments, adjustments and expenses export as private files within the requester's reach
- Reconcile job and partner amounts: Added in this review: payables outstanding, job costs and unallocated advances, with a reversed payment settling nothing

### Findings

- Nothing reconciled job costs with partner payables: added as three allow-listed reports
- Exports, push messages and SMS depend on providers that are not approved or built: open: exports fail with a clear reason and only in-app messages are made until providers are activated
- Several values are assumptions: the expense category family, the exportable and report keys, the reversal action name, a 24-hour download window and a 50,000-row cap: open: owner to confirm

### Conditions to settle

- Approve and activate a storage provider
- Approve a push provider and decide whether SMS and WhatsApp are required
- Confirm the assumed values

## Sign-off

- Reviewer: ______
- Date: ______
- Decision: ______ (accepted / not accepted)
- Notes: ______
