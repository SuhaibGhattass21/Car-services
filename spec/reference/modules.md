## 01 Account access and permissions

Sign-in, staff invitations, OTP challenge, session list and access editor

Customer, contracted employee, staff, Super Admin

The customer enters a phone number and receives an SMS challenge. Link OTP proof to its purpose, target, version and expiry. Consume a successful code once. Account creation and quote approval use separate challenges. A verified emergency contact can proceed through D01 without gaining customer privileges.

Staff use a username or email with password. Require an enrolled second factor for Super Admin and financial approvers. An activation credential can open enrollment only. Issue a normal session only after all required factors succeed. Revocation affects API calls, polling, downloads and offline synchronization.

Resolve staff roles against a single current department. Check explicit action grants, relationship and scope at every handler. Acting managers may approve ordinary work during a recorded delegation. Sensitive dual approval always needs two distinct eligible people. Revoke access and return claimed work when employment ends.

If an OTP expires, request a fresh challenge without duplicating the underlying draft. Return the same recovery response for unknown staff accounts. Block a contractor who requests an unassigned job even with a valid token.

Issue a dispatch challenge and try to use it against a quote. The quote remains pending. Disable a staff member during an active session and verify that the next request fails and the task returns to its queue.

## 02 HR, attendance and qualifications

Personnel, roster, absence calendar, training register and performance reviews

HR, manager, employee

Create a personnel record linked to the individual login. Capture employment type, title, department, supervisor and required documents. Assignment eligibility uses current status, shift, approved absence, role, certification, workload and active district assignment.

Employees check in and out of their own shift. Managers review discrepancies and return disputed entries for correction. A leave request records dates, category, decision and reviewer. Flag affected assignments for reassignment before finalizing a conflicting roster.

Track onboarding activities, training completion, evidence, verified skills and certification expiry. Preserve prior qualifications for historical assignments. Performance combines completed tasks within a period with a manager assessment. Keep recruitment, salaries and payroll outside this release.

A shift override requires explicit authority and a recorded reason. It cannot grant missing district or technical eligibility. Exact workload limits and qualification rules remain OP-06 and OP-17.

Approve leave for a technician with a scheduled visit. Confirm that Operations sees the conflict, a second assignment is refused and the technician cannot claim a competing task.

## 03 Customer records, representatives and CRM

Customer profile, vehicle garage, CRM thread and follow-up calendar

Owner, one-job representative, Customer Service

Normalize phone numbers and plate text before matching. Map relevant letter and digit variants with an approved reference table. Preserve original display text. Choose make, model and year from controlled values. Model must belong to the selected make. A duplicate plate starts ownership review without exposing the current owner.

Use an owner-authorized intent for a representative initiating a request. Bind the verified delegate phone and consume the intent for one request and its job. Permit only the named operations. Keep quote approval and payments with the owner. Physical signature procedure for representatives remains OP-12.

On verified transfer, close the old relationship and open the new one atomically. Retain historical attribution and release only selected consented history. Log calls and WhatsApp summaries, outcome, follow-up time and employee. Account deletion opens a case with active job, dispute and balance checks.

Administrative review is required for account deletion. Deactivate access separately from any purge. Delay removal of protected evidence pending OP-05. A recycled plate or uncertain identity is a review case.

Transfer a vehicle with one shared job and two unshared jobs. Confirm that the new owner can retrieve only the shared service history, without original payer, phone, receipts or unrelated media.

## 04 Catalog, templates and configuration

Bilingual service editor, reference lists, rule versions and form preview

Super Admin, Finance, customer

Configure emergency, towing, mechanical, electrical, diagnostics, maintenance, tires, batteries, bodywork, painting, detailing, accessories, enhancements and Other. Choose eligible vehicle, urgency, duration, fulfillment, fees and predefined workflow. Catalog bundles group selections. Each quotation remains a single accept-or-decline decision.

When a service is activated, validate all linked templates, translated labels, required fee settings and QC method. Conditional fields can reference earlier answers only. Reject unknown choice codes, cycles, conflicting requirements and unpublished template versions. Store answers against their exact question revision.

The active business configuration applies to unapproved stages. Preserve accepted prices, completed forms, signatures and consent. If policy changes affect a pending quote, invalidate it and generate a new revision for review. Super Admin and Finance control commercial policies. Developers have no implied operational role.

Disable services missing required production configuration. Do not prefill a guessed rate, interval or checklist threshold. Marketing automation and promotional codes remain deferred.

Publish a new checklist after a handover. Verify that the old evidence remains readable with its original labels and that the next applicable submission uses the approved new version.

## 05 Intake, appointment and job conversion

Customer request wizard, call center, appointments and Operations review

Guest, customer, authorized representative, Customer Service, Operations

Capture the ten emergency groups on page 8 of the BRD. Use the same engine-start, smoke, leak, temperature, fuel smell and road hazard semantics across both channels. Allow unknown and inapplicable observations. Intake media is optional. Keep hazard independent of emergency or scheduled priority. A required technical callback must record its outcome before dispatch.

The call center can manually verify an emergency contact. An app guest verifies their phone, obtains a request-only capability, views initial charges, submits any required deposit proof and confirms the exact fee by OTP. Registration remains necessary for later approvals. A suggested implementation links the active request after successful login on the same verified number.

Operations reviews distance and availability. Finance approves or revises the proposal. Publish the applicable fee, even when the approved charge is zero. On fee acceptance or payment verification, lock the request and retry conversion. Require Operations acceptance, verified contact, accepted current offer and verified deposit if required. Create exactly one job and associated pending work orders.

A duplicate warning allows review. Self-cancellation and self-rescheduling stop at dispatch or pickup, whichever occurs first. Unverified deposits hold the request and alert Operations after the configured timeout. Missing resources keep it queued.

Race two payment-verification retries and a conversion retry. One request yields a single job, a single initial set of work orders and one successor task. A later distinct service receives a linked request and independent billing.

## 06 Queues, dependencies and independent approvals

My work, manager inbox, exceptions and dependency view

Department employee, manager, acting manager, Super Admin

Tasks progress through queued, claimed, submitted and approved. A returned submission remains in the original department for correction with the rejected evidence preserved. A new claim checks employee eligibility and workload in the same transaction. Notify the manager when a submission is returned.

After manager approval, insert each eligible successor once. Operations may explicitly authorize parallel Technical and Procurement tasks. Join their approved results before Finance pricing. A parallel route cannot bypass the prerequisites of either task. For staff absence the manager reassigns eligible work.

Record votes against immutable target type, ID, revision and action. Require the relevant manager plus Super Admin for refunds, financial adjustments, reopening, missing signature overrides and all designated sensitive actions. Reject a second capacity for the same actor. Changed scope invalidates pending votes.

Hold the action when an approver is missing. A missing GPS or photo exception uses the authorized Operations manager and reason. It does not substitute for the signature exception or any payment gate.

Have two eligible users claim simultaneously. One succeeds, the other receives a conflict. Replay a prior vote after the target changes and confirm it cannot authorize the revised operation.

## 07 District dispatch and field operations

District queue, fleet board, route brief, field inspection and dispatch attempts

Operations, Fleet, Field Engineer, Field Technician, Driver

Resolve the request district using approved boundaries. Restrict assignments to teams allocated to that district. Verify qualifications, tools, required parts, capacity, shift and availability. Operations makes the final manual selection. Preserve assignment, acceptance, arrival, failure, reassignment, completion and client-caused delay history.

The engineer verifies the customer and vehicle, assists customer-controlled registration and records findings, options and risks. The technician records diagnosis, tests and consumables and recommends repair, towing or escalation. The driver coordinates the authorized movement and separate handover evidence. Each role sees assigned work only.

For roadside work, Finance approves pricing and Operations publishes before registered customer quote OTP. For towing, Operations approves the technical recommendation and obtains the customer's separate authorization of disclosed charges before movement. Authorization to tow never implies authorization to repair.

If no local team qualifies, queue and update ETA or escalate for manual resolution. No cross-district dispatch fallback. A reported unsafe situation goes to Operations for automotive recovery review. Do not automate clearance.

With a nearer team in a different district and an unavailable local team, verify no assignment. Then enable a qualified local team and verify the dispatch snapshot contains readiness and local district evidence.

## 08 Continuous tracking and custody

Live map, vehicle trace, transfer packet, signature and verification inbox

Fleet, Operations, driver, field employee, owner

Maintain distinct tracking sessions for field units and customer vehicles. Bind each authenticated source to one subject and approved purpose. Show exact vehicle coordinates and capture time to the authorized customer. Display stale or unavailable explicitly. Never infer a customer's car position from an unverified employee device.

Use separate legs for pickup, workshop or partner transfer and delivery. Record a fresh event pin, exterior and interior photos, visible damage, odometer, fuel, belongings, keys, notes, actual parties and time. Keep a measured location separate from the verified custodian. Continuous readings cannot replace a fresh handover pin.

Freeze the handover digest. Customer signs in the customer application, field employee signs separately, administration verifies both. Reject changed packets, request fresh confirmations and retain previous evidence. Verify approved missing-evidence exceptions. During internal transfers the actual custodian confirms under the approved procedure.

Loss of connectivity allows local evidence capture. Store capture and receipt times separately. Only the server can finalize a transfer. An unavailable location requires documented review. OP-15 controls GPS devices, tracking boundaries and cross-district movements.

Change a condition photo after one signature. The earlier signature cannot be applied to the new packet. Submit a stale GPS ping after a fresh reading and verify that the live position never moves backwards.

## 09 Workshops and technical decisions

Reception, diagnosis, resources, work orders and restricted feedback

Workshop supervisor, Technical Committee, authorized Operations supervisor

Operations selects each workshop. External workshops have no login. Technical staff transcribe external results and attach supporting evidence. Compare arrival condition to the verified transfer, document discrepancies as support cases and assign a specialist, bay and equipment without booking conflicts.

Permit only free, non-invasive diagnosis before commercial authorization. A paid or invasive diagnostic activity needs its own approved scope. Record symptoms, findings, severity, components, labor, required parts and completion estimate. The committee or authorized supervisor validates, requests correction or refers reassignment to Operations.

One service work order moves from pending through authorized, in progress and completed or cancelled. Record exact approved lines, actual installed items and test results. Additional work on the same service requires an add-on quote. Technical identifies independent approved work that can proceed while the extension awaits approval.

Send maintenance feedback to a dedicated restricted record. Only designated Operations Manager or Fleet Coordinator roles and authorized Super Admin oversight may read it. Never include it in customer projections, notifications, search results, exports or ordinary QC notes.

Submit restricted feedback with an identifiable test marker. Search every customer and general reporting response for the marker. It must appear only in the authorized internal report.

## 10 Pricing, quotation and OTP

Pricing workspace, quotation versions, publication and authorization history

Technical, Procurement, Finance, Super Admin, Operations, owner

Technical supplies scope and labor. Procurement obtains nonbinding availability and cost. Once managers approve the inputs, Finance calculates eligible basis B, fixed contribution F, decimal rate R and minimum M. The company fee is max(M, F + R × B). Never include that fee in its own basis. Preserve the selected policy, source line costs and selling prices.

Reconcile the target fee against embedded markup and disclosed fees. Count each contribution once. Calculate line total as quantity times selling price plus separately charged fee less allocated discount. Sum line totals for the published total, including only approved applicable taxes. Discount requires Super Admin approval. Currency is EGP. The rounding and allocation policy requires OP-04.

Operations publishes the approved itemization with diagnostic evidence, brands, condition, provider warranty and expiry. Bind OTP to owner, quotation ID, revision and content digest. Validate active revision and expiry at commit, consume proof once and record acceptance atomically. A login or dispatch OTP is insufficient.

Invalidate pending versions after scope, availability or price changes. An increase needs new customer approval. A reduction needs approved internal revision history. An expired or rejected quote stops affected work. Preserve already authorized independent scope.

Replace revision 2 with revision 3 while the customer reads revision 2. The old code fails. Verify that the customer quote has no cost, margin, supplier agreement or private workshop feedback.

## 11 Purchasing and parts movement

Sourcing, supplier directory, purchase orders, job balances and internal supplies

Procurement, Procurement Manager, Technical, Finance

Search suppliers by make, model, category and compatibility. Preserve free-text specification, condition, preferred brand, quantity, needed-by date and supplier responses. Before customer approval permit only inquiries. An unavailable part places affected work on hold until Procurement confirms the approved specification is available.

A job order requires current registered quote acceptance, verified required deposits and approved purchase order. Revalidate each at order execution. Any substitution needs customer approval. A higher procurement cost requires fresh Procurement Manager, Finance and customer approvals even when the selling price is unchanged.

Post receipts, workshop issues, issue reversals, supplier returns and replacements against the specific purchase line. Available quantity equals receipts plus replacements plus issue reversals less issues and returns. Check remaining approved quantity and unit consistency under lock. Record actual consumption and evidence separately.

A job purchase always references the approved part and work. Company tools, scanners, safety equipment and internal consumables use a department purchase and operational expense. Keep both flows separate. No standing spare parts warehouse or valuation.

Receive two units, issue one and return the other. Reject another issue until replacement. Any attempt to use an internal purchase as approval for a customer charge fails.

## 12 QC, vehicle return and after-sales

QC queue, corrective orders, release review, delivery and priority support

Independent QC, Technical, Operations, Customer Service, owner

Inspect every completed service using the pinned checklist and authorized independent reviewer. Include fault resolution, agreed parts, functional results, relevant leaks or fault codes and inspection notes. Record pass, fail or inapplicable with evidence. A confirmed failure automatically creates one separate corrective order and an Operations selection task. Repeat independent QC after correction.

Block release for any unresolved safety-critical finding. A documented non-critical issue requires technical and operational approval plus authenticated owner acceptance. Prepare delivery only after the quality gate. Check all applicable linked-job balances before final physical release, then verify the handover. Roadside services without custody skip physical return.

When a customer cannot receive the vehicle, record current custody, failure reason and reschedule. After service invite feedback with voluntary response. During the 14-day priority period route related recurrences to Customer Service and Operations for review. Coverage comes solely from recorded provider terms.

A callback never grants free work, auto-dispatch or automatic reopening. Pending professional policies govern uncollected vehicles, corrective cost responsibility and disputes. A rejected repair quote does not label an unperformed repair as QC-passed.

Fail one service twice through a replayed decision. Assert one corrective order per failed report. Pay job A only on a shared chain with unpaid job B. Verification remains blocked until all applicable balances clear.

## 13 Customer payments and settlement

Deposit queue, payment verification, invoice revisions, refunds and daily cash

Finance, cashier, authorized collector, Finance Manager, Super Admin

Allow cash and InstaPay only. Before conversion associate the deposit with the request and approved offer. On conversion associate the same receipt with the created job. Require reference and proof for InstaPay. Finance checks the actual transaction manually. Warn on duplicates and prevent a second verified credit for the same transaction.

Allocate verified money to specific charges before residual invoice settlement. Match a fee allocation to the invoice line sourced from that component exactly once. Treat a quote deposit as reserved until applied. A reallocation reverses the original before reapplying. Reject over-allocation, negative balances and unintended transfers across linked jobs.

Issue a separate versioned invoice per job. Calculate outstanding from active invoice debits less credits and net applied receipts. Customer may pay in several installments before release. Cashier and authorized agent collections remain pending until Finance verification. Reconcile agent cash daily and record discrepancies separately.

Refund or correction requires two independent approvals. For InstaPay use the verified original account. Cash refund method remains OP-13. Stop duplicate payout on retry. Disputes remain with Finance and cannot silently write off a balance.

Submit the same transaction with different screenshots. Only one receipt becomes verified. Reissue a corrected invoice and check that prior money is neither forgotten nor credited twice.

## 14 Expenses, partner payables and reporting

Payables ledger, supplier advances, accountant reports and job profitability

Finance, Finance Manager, executive management

Record incurred expenses by approved category, date, payee, supporting reference and attribution. Assign workshop labor, parts, towing, delivery and attributable fees to the actual job. Keep company-use equipment and general overhead separate. Mark estimates and incomplete costs visibly.

Register approved contract advances and settlements separately from customer receipts. Allocate payments to the supplier's matching expenses. A new payment changes cash position. Expense recognition determines incurred job cost. Show pending, partially settled, paid and disputed amounts, with an unallocated advance balance.

Operational profit equals active invoiced revenue adjusted for posted debits and credits less incurred direct costs. Track verified collections, pending refunds and actual payouts separately. Export filtered invoice revisions, payments, expenses, outstanding payables and references for the accountant. Restrict rows and columns at generation and download.

No general ledger, automated statutory filing, payroll or self-service accountant access is included. Activate tax fields only under approved accounting policy. Avoid presenting provisional margin as final while costs remain open.

Settle one expense in two payments. The payable falls twice and the cost appears once. Confirm that internal equipment does not lower a random customer's job margin.

## 15 Evidence, publishing and operational reliability

Evidence viewer, publication console, notifications, audit and exports

Assigned Operations employee, authorized record owners, Super Admin

Issue a scoped upload grant for a declared media type and size. Keep images, short videos and PDF objects private. Verify uploaded bytes, type and checksum. Quarantine until accepted. Each replacement creates a new asset linked to its predecessor. Resolve access from the underlying resource and current role and ownership.

Internal state changes update staff views only. Once assigned Operations staff approve and publish a safe milestone, persist the bilingual text, publisher, time, approved evidence and manually chosen ETA. Enqueue the notification in the same transaction. Publish confirmed milestones from request confirmation to completion as applicable.

Workers use durable outbox IDs, deduplicated notification keys and provider receipts. Retry transient failures with bounded backoff and surface exhausted jobs for controlled replay. Maintain delivery history independently of service status. An overdue manual update does not trigger unapproved customer messaging.

A delayed upload from a revoked device cannot mutate business state. Preserve eligible evidence for review on version conflict. Never include tokens, OTPs, raw financial proof, private feedback or unnecessary coordinates in telemetry.

Simulate a worker crash after provider acceptance and before acknowledgement. Reconcile the provider reference before retrying. Recheck permission after export generation and refuse a revoked user's download.
