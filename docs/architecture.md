# Implementation pattern

Run a single NestJS modular monolith. The API, one BullMQ worker and short-lived database commands use the same image. External workshops and partner organizations have no logins. Only assigned individual contractors use restricted field access. All user-facing interfaces consume the same business rules.

```text
src/
  main.ts                         composition root, prefix, HTTP and shutdown
  worker.ts                       worker and private readiness endpoint
  platform/                       configuration, DB pool, Redis, later access and observability
  database/
    cli.ts                        bootstrap, migration and grants commands
    migrations.ts                 sorted files and digests
    migrations/                   append-only SQL
  modules/
    <module>/
      <module>.module.ts          the only file that wires controllers and providers
      domain/                     entities/ enums/ value-objects/ rules/ errors/
      application/                ports/ services/ dto/
      infrastructure/             persistence/ adapters/
      presentation/               controllers/ mappers/ middleware/
    (modules that are not yet restructured keep flat domain, application, infrastructure and presentation folders)
    health/                       process and dependency checks
tests/                            Node test runner with disposable real services
scripts/                          agent, verification and deployment utilities
spec/                             target OpenAPI, examples, rule and data tables, diagrams
infra/{bootstrap,prod}/           separate Terraform states
docs/{agent,implementation,deploy,evidence}/
```

The folder and file naming rules, the shared kernel and the per-module checklist are in docs/implementation/restructure.md and are checked by scripts/structure.mjs. Create the remaining module folders on demand using the folder column in tasks.tsv. No empty controllers or boilerplate per table. For the first handler in each new module register it through a small Nest module imported by AppModule. Keep health probes simple.

### Follow one working implementation

1. Open get_catalog_lookups. Its family, parent, limit, updated_after and cursor are public input. Public reference data must be active. Runtime code accepts 1–100 rows per page with 30 as its proposed default.
2. Read src/modules/catalog/domain/lookup.ts. Check the family allow-list, reject unexpected keys and bind the cursor to the same filters. The cursor carries the full database timestamp and UUID. It grants no access.
3. ListLookups calls Directory. The SQL adapter projects only needed fields and uses row-value pagination on updated_at and id. The use case strips the internal ordering marker.
4. HTTP maps invalid queries to 400. The end-to-end test creates two visible references and one inactive record, follows both pages and checks public output. Use a separate validation policy for identifiers, amounts and role-specific inputs on future operations.

### Design the first write

Implement a session-scoped application command before generalizing. Obtain current principal, actor role, assignment, resource scope, effective grants, If-Match and Idempotency-Key from trusted middleware. Use a unique dedup row keyed by actor, operation, normalized path and replay key. Hash canonical operation input. Same key plus different body returns 409. Replay a committed safe receipt only after rechecking access. Never retain OTPs, raw passwords, session tokens or file URLs in replay history.

Use DataSource.transaction and pass its EntityManager to participating repositories. Never use a global repository mid-transaction. Return 412 on a stale mutation, 422 on failed prerequisite, 404 for an inaccessible object and 403 for a known forbidden action. Apply the contract's Problem projection to all public handlers through an exception filter as part of stage 01. Explicitly map nullable values to omitted properties where the API expects optional fields.

### Integrations

- SMS OTP, optional WhatsApp, push, map routing, vehicle GPS and media scan each have an adapter only when activated. Fail closed on missing credentials or denied consent. Keep unavailable services disabled. The owner controls OTP and the quote challenge binds owner, purpose, revision, digest and expiry.
- S3 stores private immutable revisions. Validate type, size, checksum and actual content. Keep quarantined files away from downloads and signing. Record storage version and clean scan outcome before exposure. Recheck permissions on every short-lived URL.
- Redis is a delivery mechanism. PostgreSQL remains authoritative. Queue only identifiers, take locks briefly, retry transient failures with bounded backoff and keep permanent failures visible. Rebuild missing jobs from outstanding outbox rows. Consumers recheck state and deduplicate before any side effect.
- The example worker handles only platform-probes. Build business queues, monitoring and provider-specific tests before stage acceptance. Offline field sync never completes payment, OTP or final custody approval.
- Use English and Arabic message keys, UTC timestamps, Africa/Cairo reporting dates and integer EGP minor units. SQL bigint may arrive as text. Use checked conversion at JSON boundaries or reject values beyond the declared safe range. Use exact decimal money arithmetic. Keep rounding and commercial thresholds deferred until configured.
