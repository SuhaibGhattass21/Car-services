# 05 Intake, appointment and job conversion

Customer request wizard, call center, appointments and Operations review

Guest, customer, authorized representative, Customer Service, Operations

Capture the ten emergency groups on page 8 of the BRD. Use the same engine-start, smoke, leak, temperature, fuel smell and road hazard semantics across both channels. Allow unknown and inapplicable observations. Intake media is optional. Keep hazard independent of emergency or scheduled priority. A required technical callback must record its outcome before dispatch.

The call center can manually verify an emergency contact. An app guest verifies their phone, obtains a request-only capability, views initial charges, submits any required deposit proof and confirms the exact fee by OTP. Registration remains necessary for later approvals. A suggested implementation links the active request after successful login on the same verified number.

Operations reviews distance and availability. Finance approves or revises the proposal. Publish the applicable fee, even when the approved charge is zero. On fee acceptance or payment verification, lock the request and retry conversion. Require Operations acceptance, verified contact, accepted current offer and verified deposit if required. Create exactly one job and associated pending work orders.

A duplicate warning allows review. Self-cancellation and self-rescheduling stop at dispatch or pickup, whichever occurs first. Unverified deposits hold the request and alert Operations after the configured timeout. Missing resources keep it queued.

Race two payment-verification retries and a conversion retry. One request yields a single job, a single initial set of work orders and one successor task. A later distinct service receives a linked request and independent billing.
