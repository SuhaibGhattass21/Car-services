# Gate 09.99 Acceptance — review record

> **Status: prepared for review. Not accepted.** The reviewer and the decision below are left empty on purpose:
> only a person can record them, and the task ledger keeps this gate unaccepted until they do.

## Commit and build

- Checks run on: `19998c3` (2026-12-24)
- Tasks of this stage: 14, of which tested: 14
- Reproduce: `npm run verify`, or run the e2e files two at a time if memory is short

## What the gate asks for

- Work: Independent QC and corrective work, versioned invoices, charge allocation, cash settlement, adjustments, release preview, locked return, delivery retry and closure.
- Exit evidence: BA-08 to 10. Race new linked work with return. Every critical defect and unpaid applicable balance blocks return.
- Proof in stages.tsv: Critical failure, corrective idempotency, noncritical consent, shared settlement and handover

## Operations and scenarios

- Operation ids (39): `post_work_orders_id_qc`, `get_work_orders_id_qc_result`, `get_custodies_id_release_check`, `get_deliveries`, `post_deliveries`, `get_deliveries_id`, `post_deliveries_id_outcome`, `post_jobs_id_release`, `get_me_cases`, `get_qc_items`, `get_qc_items_id`, `get_qc_reports`, `get_qc_reports_id`, `post_qc_reports_id_decide`, `post_qc_reports_id_disclose`, `post_qc_reports_id_route`, `get_release_exceptions_id_summary`, `get_release_exceptions`, `get_release_exceptions_id`, `post_release_exceptions_id_respond`, `get_adjustments`, `post_adjustments`, `get_adjustments_id`, `post_adjustments_id_apply`, `get_allocations`, `get_allocations_id`, `get_cash_batches`, `post_cash_batches`, `get_cash_batches_id`, `post_cash_batches_id_settle`, `get_cash_batches_id_summary`, `get_invoice_lines`, `get_invoice_lines_id`, `get_invoices`, `get_invoices_id`, `post_invoices_id_issue`, `get_invoices_id_receipt`, `get_invoices_id_summary`, `post_jobs_id_invoices`
- Scenarios named by the gate:
  - **BA-08 QC failure** — Approved QC failure opens corrective order once, routes to Operations for workshop selection and requires repeat independent QC; no safety-critical release; non-critical issue only with technical, operations and customer approval.
  - **BA-09 Full settlement** — Partial verified payments reduce balance; duplicate transaction cannot double credit. No shared vehicle release while applicable linked-job balance is outstanding.
  - **BA-10 Refund / adjustment** — Finance manager and Super Admin independently approve; original financial record remains visible and history reconciles.

## Tests

- `09.01` work-orders (tested) — `tests/quality-qc.e2e.test.cjs`
  - work order qc: independent inspections and their results
- `09.02` custodies (tested) — `tests/quality-release-check.e2e.test.cjs`
  - custody release check: what blocks a vehicle from going home
- `09.03` deliveries (tested) — `tests/quality-deliveries.e2e.test.cjs`
  - deliveries: plan the hand-back of a vehicle and record how it went
- `09.04` jobs-release (tested) — `tests/quality-job-release.e2e.test.cjs`
  - job release: a finished job without custody is released after QC and settlement
- `09.05` me-cases (tested) — `tests/quality-me-cases.e2e.test.cjs`
  - me cases: a customer lists only their own support cases
- `09.06` qc-items (tested) — `tests/quality-qc-items.e2e.test.cjs`
  - qc items: the result for each criterion of an inspection
- `09.07` qc-reports (tested) — `tests/quality-qc-reports.e2e.test.cjs`
  - qc reports: read, decide, disclose and route inspections
- `09.08` release-exceptions (tested) — `tests/quality-release-exceptions.e2e.test.cjs`
  - release exceptions: disclose to the owner, who accepts or declines
- `09.09` adjustments (tested) — `tests/payments-adjustments.e2e.test.cjs`
  - adjustments: refunds, credits and debits need two independent approvals
- `09.10` allocations (tested) — `tests/payments-allocations.e2e.test.cjs`
  - allocations: how verified funds were applied to charges
- `09.11` cash-batches (tested) — `tests/payments-cash-batches.e2e.test.cjs`
  - cash batches: daily cash handed in and settled
- `09.12` invoice-lines (tested) — `tests/payments-invoice-lines.e2e.test.cjs`
  - invoice lines: the approved charges an invoice was built from
- `09.13` invoices (tested) — `tests/payments-invoices.e2e.test.cjs`
  - invoices: issue, revise, summary and receipt
- `09.14` jobs-invoices (tested) — `tests/payments-job-invoices.e2e.test.cjs`
  - job invoices: build a draft from accepted charges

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
- Recommended verdict: Accept after the fix in this review; it was not acceptable before

### Exit evidence found

- BA-08 QC failure: A confirmed failure creates one corrective order per failed report, repeated decisions included
- BA-09 full settlement: Verified money is allocated to charges; invoices are versioned; cash batches settle
- BA-10 refund and adjustment: A refund, credit or debit needs two independent approvals
- Every critical defect and unpaid applicable balance blocks return: Fixed and tested in this review (see the finding)
- Race new linked work with return: Fixed and tested in this review: four races keep the invariant that a vehicle never goes home with new linked work open

### Findings

- BLOCKER: verifying a return handover, the moment a vehicle leaves custody, never applied the release rules. The job release endpoint refuses jobs in custody and leaves them to the return, and the release check was advisory, so a vehicle could leave with a failed critical inspection, open work, a hold or an unpaid invoice (BR-DEL-02, BR-QAC-05): fixed: the return is refused with RELEASE_BLOCKED while any live job on the custody is blocked; the test fails without the fix

## Sign-off

- Reviewer: ______
- Date: ______
- Decision: ______ (accepted / not accepted)
- Notes: ______
