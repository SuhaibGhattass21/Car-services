# Gate 07.99 Repair — review record

> **Status: prepared for review. Not accepted.** The reviewer and the decision below are left empty on purpose:
> only a person can record them, and the task ledger keeps this gate unaccepted until they do.

## Commit and build

- Checks run on: `19998c3` (2026-12-24)
- Tasks of this stage: 15, of which tested: 15
- Reproduce: `npm run verify`, or run the e2e files two at a time if memory is short

## What the gate asks for

- Work: Workshop scheduling, diagnosis, technical review and private feedback. Implement Finance pricing, publication, exact-version owner OTP and authorization. Prepare nonbinding supplier response port where required. Keep repairs blocked until all gates exist.
- Exit evidence: BA-04, 05, 12, 19, 20. Demonstrate stale version failure, no margin leakage and rejection of work beyond approved scope.
- Proof in stages.tsv: Scheduling conflict, non-invasive diagnosis, offer version OTP, add-on, rejection

## Operations and scenarios

- Operation ids (51): `get_diagnoses`, `post_diagnoses`, `get_diagnoses_id`, `get_diagnoses_id_cost`, `post_diagnoses_id_decide`, `post_diagnoses_id_revise`, `post_diagnoses_id_submit`, `get_diagnoses_id_technical_review`, `get_compatibilities`, `post_compatibilities`, `get_compatibilities_id`, `get_jobs_id_sourcing`, `get_partners_availability`, `get_providers`, `post_providers`, `get_providers_id`, `get_providers_id_commercial`, `get_repair_logs`, `post_repair_logs`, `get_repair_logs_id`, `get_reservations`, `post_reservations`, `get_reservations_id`, `post_reservations_id_cancel`, `post_reservations_id_release`, `get_resources`, `post_resources`, `get_resources_id`, `post_work_orders_id_assign`, `get_work_orders_id_feedback`, `post_work_orders_id_feedback`, `get_work_orders_id_specification`, `post_work_orders_id_transition`, `post_jobs_id_estimate_inputs`, `get_jobs_id_estimates`, `get_jobs_id_quote_revisions`, `post_jobs_id_quotes`, `get_quotations`, `get_quotations_id`, `post_quotations_id_accept`, `get_quotations_id_customer_view`, `post_quotations_id_decline`, `post_quotations_id_discount`, `post_quotations_id_expire`, `post_quotations_id_invalidate`, `get_quotations_id_publication`, `post_quotations_id_publish`, `post_quotations_id_review`, `post_quotations_id_submit`, `get_quote_lines`, `get_quote_lines_id`
- Scenarios named by the gate:
  - **BA-04 Repair authorization** — No repair until precise active quote is published, registered customer OTP approves its exact version and required payment conditions hold; invalid/stale OTP fails. Free non-invasive diagnosis may precede quote.
  - **BA-05 Add-on and linked job** — New cost within service uses add-on quote. New service creates linked job with separate quote/invoice. Prevent affected unauthorized work.
  - **BA-12 Version / history** — Approved quote unaffected by later configuration change; completed checklist retains version; critical evidence replacement preserves original.
  - **BA-19 Towing versus repair** — Customer accepts disclosed transport charge before movement, then separately approves final repair scope by in-app OTP after diagnosis. No repair authorization inferred from tow approval.
  - **BA-20 Restricted reports and field roles** — Field engineer assists OTP account setup; technician and driver see authorized functions; customer cannot retrieve operations-only feedback, including via API/export.

## Tests

- `07.01` diagnoses (tested) — `tests/workshop-diagnoses.e2e.test.cjs`
  - diagnoses: write, review and decide findings
- `07.02` compatibilities (tested) — `tests/workshop-compatibilities.e2e.test.cjs`
  - compatibilities: the supplier and vehicle make index
- `07.03` jobs-sourcing (tested) — `tests/workshop-job-sourcing.e2e.test.cjs`
  - jobs sourcing: supplier offers that price a job
- `07.04` partners (tested) — `tests/workshop-partners.e2e.test.cjs`
  - partners: search available capabilities without prices
- `07.05` providers (tested) — `tests/workshop-providers.e2e.test.cjs`
  - providers: the directory and its commercial side
- `07.06` repair-logs (tested) — `tests/workshop-repair-logs.e2e.test.cjs`
  - repair logs: record and read what was done on a work order
- `07.07` reservations (tested) — `tests/workshop-reservations.e2e.test.cjs`
  - reservations: book, read, cancel and release workshop resources
- `07.08` resources (tested) — `tests/workshop-resources.e2e.test.cjs`
  - resources: add and read workshop bays, technicians and tools
- `07.09` work-orders (tested) — `tests/workshop-work-orders.e2e.test.cjs`
  - work orders: assign, feedback, specification and transitions
- `07.10` jobs-estimate-inputs (tested) — `tests/quotes-estimate-inputs.e2e.test.cjs`
  - estimate inputs: route approved scope and costs to Finance
- `07.11` jobs-estimates (tested) — `tests/quotes-estimates.e2e.test.cjs`
  - estimates: validated findings Finance prices a job from
- `07.12` jobs-quote-revisions (tested) — `tests/quotes-revisions.e2e.test.cjs`
  - quote revisions: the quotation history of a job without its costs
- `07.13` jobs-quotes (tested) — `tests/quotes-create.e2e.test.cjs`
  - quotes: Finance freezes a priced draft from authorized inputs
- `07.14` quotations (tested) — `tests/quotations.e2e.test.cjs`
  - quotations: review, publish, discount, expire, invalidate, accept and decline
- `07.15` quote-lines (tested) — `tests/quote-lines.e2e.test.cjs`
  - quote lines: Finance reads lines, cost only for organization scope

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

- BA-04 no repair before the exact approval: A quotation is accepted only with a code bound to its exact revision and digest; a stale or wrongly bound code is refused
- Stale version failure: Quotation changes answer 412 on a stale version
- No margin leakage: Quote lines show cost to organization scope only; quote revisions never carry costs
- BA-19 a tow approval is not a repair approval: Added in this review: a code issued for dispatch is refused for a quotation
- BA-20 restricted feedback: Added in this review: a unique marker written as private feedback appears in no customer or general answer and only in the designated report

### Findings

- A repair log, the record of work done, could be written against a work order that was not yet authorized or started: fixed: a pending order refuses with NOT_AUTHORIZED and an authorized one with NOT_STARTED; the tests prove nothing is left behind
- BA-19 and BA-20 had no test though the code met them: added

## Sign-off

- Reviewer: ______
- Date: ______
- Decision: ______ (accepted / not accepted)
- Notes: ______
