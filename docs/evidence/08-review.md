# Gate 08.99 Parts — review record

> **Status: prepared for review. Not accepted.** The reviewer and the decision below are left empty on purpose:
> only a person can record them, and the task ledger keeps this gate unaccepted until they do.

## Commit and build

- Checks run on: `19998c3` (2026-12-24)
- Tasks of this stage: 6, of which tested: 6
- Reproduce: `npm run verify`, or run the e2e files two at a time if memory is short

## What the gate asks for

- Work: Complete sourcing adapter, availability and holds. Separate job PO and internal purchases. Implement line movements, issue balance, returns and substitutions. Wire workshop consumption and safe resume.
- Exit evidence: BA-06, 21. Test changed cost despite unchanged selling price. Concurrent issues must never exceed receipts.
- Proof in stages.tsv: Cost approval, missing quantity, substitution, receipt, return, issue and hold

## Operations and scenarios

- Operation ids (26): `post_purchases_id_revise`, `get_purchases`, `post_purchases`, `get_purchases_id`, `post_purchases_id_authorize`, `post_purchases_id_cancel`, `post_purchases_id_close`, `get_purchases_id_manager_view`, `post_purchases_id_order`, `get_consumptions`, `post_consumptions`, `get_consumptions_id`, `get_movements`, `get_movements_id`, `get_part_requests`, `post_part_requests`, `get_part_requests_id`, `post_part_requests_id_availability`, `post_part_requests_id_cancel`, `get_purchase_lines`, `get_purchase_lines_id`, `get_purchase_lines_id_balance`, `post_purchase_lines_id_movements`, `get_supplier_offers`, `post_supplier_offers`, `get_supplier_offers_id`
- Scenarios named by the gate:
  - **BA-06 Procurement gate** — Purchase blocked until customer approval, required deposit and approved PO. Over-cost purchase and substitution require designated fresh approvals.
  - **BA-21 Non-job purchases** — Company equipment purchase uses authorized internal purchase/expense, not customer quote; job purchases still require approved quote/deposit/PO and job-specific quantity controls.

## Tests

- `08.01` purchases (tested) — `tests/purchases.e2e.test.cjs`
  - purchases: Procurement buys for jobs and the company, the manager authorizes
- `08.02` consumptions (tested) — `tests/consumptions.e2e.test.cjs`
  - consumptions: technicians record what they used, checked against issued stock
- `08.03` movements (tested) — `tests/movements.e2e.test.cjs`
  - movements: Procurement reads receipts, issues and returns within the reach of the purchase
- `08.04` part-requests (tested) — `tests/part-requests.e2e.test.cjs`
  - part requests: technicians ask, Procurement confirms availability and holds work
- `08.05` purchase-lines (tested) — `tests/purchase-lines.e2e.test.cjs`
  - purchase lines: balances and the movements that change them
- `08.06` supplier-offers (tested) — `tests/supplier-offers.e2e.test.cjs`
  - supplier offers: Procurement records nonbinding offers for a part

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

- BA-06 procurement gate: A job purchase needs the accepted quotation, verified deposits and an approved order; each is revalidated at order time
- BA-21 non-job purchases: An internal purchase is a company expense and cannot be charged to a job
- A changed cost despite an unchanged selling price: Authorization refuses COST_OVERRUN and QTY_OVERRUN against the customer-approved quote line
- Concurrent issues never exceed receipts: Added in this review: six simultaneous issues against two units let exactly two through

### Findings

- Nothing tested concurrent issues, though the movement transaction already serializes on the purchase: added: the test holds the code to it

## Sign-off

- Reviewer: ______
- Date: ______
- Decision: ______ (accepted / not accepted)
- Notes: ______
