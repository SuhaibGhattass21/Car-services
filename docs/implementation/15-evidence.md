# 15 Evidence, publishing and operational reliability

Evidence viewer, publication console, notifications, audit and exports

Assigned Operations employee, authorized record owners, Super Admin

Issue a scoped upload grant for a declared media type and size. Keep images, short videos and PDF objects private. Verify uploaded bytes, type and checksum. Quarantine until accepted. Each replacement creates a new asset linked to its predecessor. Resolve access from the underlying resource and current role and ownership.

Internal state changes update staff views only. Once assigned Operations staff approve and publish a safe milestone, persist the bilingual text, publisher, time, approved evidence and manually chosen ETA. Enqueue the notification in the same transaction. Publish confirmed milestones from request confirmation to completion as applicable.

Workers use durable outbox IDs, deduplicated notification keys and provider receipts. Retry transient failures with bounded backoff and surface exhausted jobs for controlled replay. Maintain delivery history independently of service status. An overdue manual update does not trigger unapproved customer messaging.

A delayed upload from a revoked device cannot mutate business state. Preserve eligible evidence for review on version conflict. Never include tokens, OTPs, raw financial proof, private feedback or unnecessary coordinates in telemetry.

Simulate a worker crash after provider acceptance and before acknowledgement. Reconcile the provider reference before retrying. Recheck permission after export generation and refuse a revoked user's download.
