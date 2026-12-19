# 01 Account access and permissions

Sign-in, staff invitations, OTP challenge, session list and access editor

Customer, contracted employee, staff, Super Admin

The customer enters a phone number and receives an SMS challenge. Link OTP proof to its purpose, target, version and expiry. Consume a successful code once. Account creation and quote approval use separate challenges. A verified emergency contact can proceed through D01 without gaining customer privileges.

Staff use a username or email with password. Require an enrolled second factor for Super Admin and financial approvers. An activation credential can open enrollment only. Issue a normal session only after all required factors succeed. Revocation affects API calls, polling, downloads and offline synchronization.

Resolve staff roles against a single current department. Check explicit action grants, relationship and scope at every handler. Acting managers may approve ordinary work during a recorded delegation. Sensitive dual approval always needs two distinct eligible people. Revoke access and return claimed work when employment ends.

If an OTP expires, request a fresh challenge without duplicating the underlying draft. Return the same recovery response for unknown staff accounts. Block a contractor who requests an unassigned job even with a valid token.

Issue a dispatch challenge and try to use it against a quote. The quote remains pending. Disable a staff member during an active session and verify that the next request fails and the task returns to its queue.
