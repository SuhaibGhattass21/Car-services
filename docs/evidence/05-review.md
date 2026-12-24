# Gate 05.99 Conversion — review record

> **Status: prepared for review. Not accepted.** The reviewer and the decision below are left empty on purpose:
> only a person can record them, and the task ledger keeps this gate unaccepted until they do.

## Commit and build

- Checks run on: `19998c3` (2026-12-24)
- Tasks of this stage: 39, of which tested: 39
- Reproduce: `npm run verify`, or run the e2e files two at a time if memory is short

## What the gate asks for

- Work: Use S01 and S02. Implement emergency and scheduled intake, triage and appointments. Model accepted fee, conditional deposit and payment verification before job creation. Complete holds, cancellations, reclassification, linked jobs and work-order shell.
- Exit evidence: BA-01, 02, 05, 15. Race verification with conversion. One job per request. A new service receives a separate linked job.
- Proof in stages.tsv: Guest OTP, fee, deposit, hold, conversion and cancellation with no double posting

## Operations and scenarios

- Operation ids (64): `post_emergency`, `post_emergency_id_contact`, `post_emergency_id_evidence`, `post_emergency_id_resend`, `get_appointments`, `get_appointments_id`, `post_appointments_id_complete`, `post_appointments_id_confirm`, `post_appointments_id_reschedule`, `post_call_center_emergencies`, `get_fee_components`, `get_fee_components_id`, `get_fee_offers`, `get_fee_offers_id`, `post_fee_offers_id_accept`, `post_fee_offers_id_decline`, `post_fee_offers_id_publish`, `post_fee_offers_id_review`, `get_fee_offers_id_summary`, `get_job_holds`, `get_job_holds_id`, `post_job_holds_id_clear`, `get_jobs`, `post_jobs_id_close`, `get_jobs_id`, `get_jobs_id_documents`, `post_jobs_id_hold`, `post_jobs_id_linked`, `post_jobs_id_reclassify`, `post_jobs_id_reopen`, `get_jobs_id_service_report`, `post_jobs_id_terminate`, `post_jobs_id_work_orders`, `get_me_jobs`, `get_me_requests`, `get_request_items`, `get_request_items_id`, `get_requests`, `post_requests`, `get_requests_id_appointment`, `post_requests_id_appointments`, `post_requests_id_cancel`, `post_requests_id_classify`, `post_requests_id_confirm`, `get_requests_id_conversion`, `post_requests_id_decide`, `get_requests_id`, `get_requests_id_items`, `get_requests_id_offer`, `post_requests_id_offers`, `post_requests_id_payment_proof`, `get_requests_id_status`, `post_requests_id_triage`, `post_requests_id_verify_contact`, `get_triages`, `get_triages_id`, `get_work_orders`, `get_work_orders_id`, `get_payments`, `post_payments`, `get_payments_id`, `post_payments_id_allocate`, `get_payments_id_status`, `post_payments_id_verify`
- Scenarios named by the gate:
  - **BA-01 Guest request** — Phone-verified emergency guest can submit and OTP-accept only initial dispatch fees. Required deposit must be verified before dispatch; later repairs/signatures require registered authentication.
  - **BA-02 Required deposit not verified** — Request stays on hold, alert Operations after configured time, no automatic dispatch or automatic cancellation.
  - **BA-05 Add-on and linked job** — New cost within service uses add-on quote. New service creates linked job with separate quote/invoice. Prevent affected unauthorized work.
  - **BA-15 Emergency intake** — Emergency/breakdown form captures all 10 groups; applicable diagnostic Unknown/N/A accepted and photos optional. Missing essential contact, vehicle or location prevents dispatch. Other services use conditional forms.

## Tests

- `05.01` emergency (tested) — `tests/emergency.e2e.test.cjs`
  - emergency: guest intake, phone proof and request-only capability
- `05.02` appointments (tested) — `tests/appointments.e2e.test.cjs`
  - appointments: Operations confirms, completes and reschedules visits
- `05.03` call-center (tested) — `tests/call-center.e2e.test.cjs`
  - call center: staff log an emergency for a caller
- `05.04` fee-components (tested) — `tests/fee-components.e2e.test.cjs`
  - fee components: staff read the disclosed charge items of an offer
- `05.05` fee-offers (tested) — `tests/fee-offers.e2e.test.cjs`
  - fee offers: propose, review, publish, then accept or decline
- `05.06` job-holds (tested) — `tests/job-holds.e2e.test.cjs`
  - job holds: staff read blockers and the owning department clears them
- `05.07` jobs (tested) — `tests/jobs.e2e.test.cjs`
  - jobs: staff page the jobs they reach
- `05.08` jobs-close (tested) — `tests/jobs-close.e2e.test.cjs`
  - jobs close: a released job closes after its own checks
- `05.09` jobs-detail (tested) — `tests/jobs.e2e.test.cjs`
  - jobs: staff page the jobs they reach
- `05.10` jobs-documents (tested) — `tests/jobs-documents.e2e.test.cjs`
  - jobs documents: an owner sees released documents as ids
- `05.11` jobs-hold (tested) — `tests/jobs-hold.e2e.test.cjs`
  - jobs hold: a department places an independent blocker
- `05.12` jobs-linked (tested) — `tests/jobs-linked.e2e.test.cjs`
  - jobs linked: a later service becomes a linked request
- `05.13` jobs-reclassify (tested) — `tests/jobs-reclassify.e2e.test.cjs`
  - jobs reclassify: one item changes service and affected quotes reopen
- `05.14` jobs-reopen (tested) — `tests/jobs-reopen.e2e.test.cjs`
  - jobs reopen: a closed job reopens with an applied authorization
- `05.15` jobs-service-report (tested) — `tests/jobs-service-report.e2e.test.cjs`
  - jobs service report: an owner reads what was done on released work
- `05.16` jobs-terminate (tested) — `tests/jobs-terminate.e2e.test.cjs`
  - jobs terminate: a confirmed or active job is stopped
- `05.17` jobs-work-orders (tested) — `tests/jobs-work-orders.e2e.test.cjs`
  - jobs work orders: pending work is planned on an item
- `05.18` me-jobs (tested) — `tests/jobs-me-jobs.e2e.test.cjs`
  - me jobs: a customer lists only their own jobs
- `05.19` me-requests (tested) — `tests/jobs-me-requests.e2e.test.cjs`
  - me requests: a customer lists only their own requests
- `05.20` request-items (tested) — `tests/jobs-request-items.e2e.test.cjs`
  - request items: staff read the services chosen on a request
- `05.21` requests (tested) — `tests/jobs-requests.e2e.test.cjs`
  - requests: intake by customers, representatives and call center, and the staff list
- `05.22` requests-appointment (tested) — `tests/jobs-request-appointment.e2e.test.cjs`
  - request appointment: a customer reads the visit time of their own request
- `05.23` requests-appointments (tested) — `tests/jobs-request-appointments.e2e.test.cjs`
  - request appointments: the preferred visit time is recorded on an open request
- `05.24` requests-cancel (tested) — `tests/jobs-request-cancel.e2e.test.cjs`
  - request cancel: an open request is cancelled by its owner or Operations before a job exists
- `05.25` requests-classify (tested) — `tests/jobs-request-classify.e2e.test.cjs`
  - request classify: Customer Service saves the intake and hands a submitted request to review
- `05.26` requests-confirm (tested) — `tests/jobs-request-confirm.e2e.test.cjs`
  - request confirm: Operations converts a request into one job once every gate is satisfied
- `05.27` requests-conversion (tested) — `tests/jobs-request-conversion.e2e.test.cjs`
  - request conversion: Operations and Finance see whether a request can become a job and what blocks it
- `05.28` requests-decide (tested) — `tests/jobs-request-decide.e2e.test.cjs`
  - request decide: Operations accepts a reviewed request for fees or declines it with a reason
- `05.29` requests-detail (tested) — `tests/jobs-request-detail.e2e.test.cjs`
  - request detail: staff read one request in their reach
- `05.30` requests-items (tested) — `tests/jobs-request-items-of.e2e.test.cjs`
  - request items: the owner, a representative and staff in reach list the services on a request
- `05.31` requests-offer (tested) — `tests/jobs-request-offer.e2e.test.cjs`
  - request offer: the owner reads the fee currently published on their request
- `05.32` requests-offers (tested) — `tests/jobs-request-offers.e2e.test.cjs`
  - request offers: Operations drafts the next fee offer with every charge disclosed
- `05.33` requests-payment-proof (tested) — `tests/jobs-request-payment-proof.e2e.test.cjs`
  - payment proof: a verified guest reports the deposit transfer and Finance review is queued
- `05.34` requests-status (tested) — `tests/jobs-request-status.e2e.test.cjs`
  - request status: a customer or a capability-holding guest reads where a request stands
- `05.35` requests-triage (tested) — `tests/jobs-request-triage.e2e.test.cjs`
  - request triage: Operations records the contact outcome, hazard flag and notes
- `05.36` requests-verify-contact (tested) — `tests/jobs-request-verify-contact.e2e.test.cjs`
  - verify contact: staff record that a request contact was verified, by hand or by phone code
- `05.37` triages (tested) — `tests/jobs-triages.e2e.test.cjs`
  - triages: staff list and read the caller triage of the requests they reach
- `05.38` work-orders (tested) — `tests/jobs-work-orders-read.e2e.test.cjs`
  - work orders: staff list and read the executable scope of the jobs they reach
- `05.39` payments (tested) — `tests/payments-settle.e2e.test.cjs`
  - payments settle: Finance verifies or rejects a transfer and allocates verified money to charges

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

- BA-01 guest emergency: A guest proves a phone and holds a capability limited to their own request
- BA-02 deposit not verified: The request stays on hold and conversion is blocked; nothing dispatches or cancels by itself
- BA-05 add-on and linked job: A later service becomes a separate linked request and job
- BA-15 emergency intake: Call-center staff log an emergency for a caller
- Race verification with conversion, one job per request: The conversion test fires verification and conversion together and the request yields one job

### Findings

- BA-02 asks to alert Operations after a configured time; no such alert exists because the duration is not approved (OP-06): open: blocked on OP-06. Reports show overdue items from recorded due times only

### Conditions to settle

- Decide the unverified-deposit alert duration (OP-06) and build the alert

## Sign-off

- Reviewer: ______
- Date: ______
- Decision: ______ (accepted / not accepted)
- Notes: ______
