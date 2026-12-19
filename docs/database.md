# PostgreSQL ownership, changes and recovery

Use a dedicated database. The baseline creates 106 application tables, 1,277 columns and 274 foreign keys, with schema_history as a separate operational table. The second migration introduces additional uniqueness, checks and query indexes. In production PostgreSQL is private. The local disposable server uses a separate user per duty.

| Duty | Access |
|---|---|
| Administrator | Create the two login roles and grant schema access. Only a one-off operator task sees the master secret. |
| auto_migrator | Own tables and run ordered SQL plus explicit grants. No HTTP traffic. |
| auto_app | API and worker reads, inserts and updates. No schema creation or deletes. Selected critical records are append-only and schema_history is read-only. |

The runtime role is shared by design. It cannot enforce customer or department isolation by itself. Every query must check row and action permissions. Restrict additional table access as modules mature. Review database-specific rotation, master privileges and separation of incident access before production. Bootstrap does not overwrite existing passwords. Match the role secret to the actual database before rerunning it.

## Add a change

1. Check the table dictionary and relationships, consuming operations and original business rule. Verify old-image compatibility. For new columns add a nullable or defaulted column first. Deploy code that can handle existing rows. Backfill in small restartable batches and validate the result before tightening constraints. Remove an old field in a later reviewed release.
2. Add the next sequential SQL file such as 0003_job_search.sql. Use UTF-8 with LF. No embedded transaction or manual edits to applied migration files. The CLI wraps new files in a transaction and uses a transaction advisory lock. Move long backfills or CREATE INDEX CONCURRENTLY into a separately reviewed operation with proof and retry instructions.
3. Append its reviewed source checksum with `node scripts/migration-entry.mjs 0003_job_search.sql`. The checksum ledger trims outer whitespace. The database separately records the LF-normalized full file hash. Neither is a substitute for reviewing the SQL.
4. Update the current fields, FK list, ER diagram and contract projections. The original static verifier compares baseline DDL to its original dictionary. When adding schema version 3, retain the original inputs as a frozen snapshot or extend the verifier to compare the effective schema produced by the full migration chain. Update the integration test to require every intended field and key in that effective database. Preserve the original baseline check.
5. Run npm run verify. Rerun migration and grants on a populated disposable copy. Simulate denied privileges, duplicate writes and a failed migration. Verify history unchanged on error. Schema creation and grants are separate short tasks. A failed grant blocks rollout, then rerun grants against the same image after correction.
6. The runtime readiness check requires the expected migration prefix, matching hashes, application role, no DDL, base table count, SELECT and INSERT grants across business tables and Redis. Older compatible images may see later additive migrations. Separately exercise UPDATE rules and critical business constraints. Reverting an image never rolls the schema back.

## Concurrency and integrity

| Operation | Transaction order and negative case |
|---|---|
| Conversion | Lock request, accepted offer, matching verified payments. Check unique job.request before creating work. Repeat verification must not duplicate jobs or credits. |
| Purchase and issue | Lock approved work and purchase lines in sorted ID order, verify quote and PO revision, aggregate movements and reject negative available stock. Return references original movements. |
| Settlement | Lock effective invoice and applicable payments before allocation. Enforce one charge source per allocation. Unique verified transfer references block duplicate credits. Reversals retain original evidence. |
| Return | Lock custody first, then all attached job IDs in order, invoices, unresolved adjustments and QC. New links acquire the same custody lock. Recheck all agreements and balances before marking any handover verified. |
| OTP and exceptions | Lock current target and challenge. Verify unused proof once. Unique approval voter plus a separate capacity check protects the manager and Super Admin split. Never grant two capacities to one actor. |

## Index review

Inspect active queues, filtered lists, payment reconciliation and latest GPS first. Use representative synthetic volumes and fresh statistics. Measure rows visited, latency and buffers. Check existing indexes before adding a new one. Avoid speculative indexes on every status or JSON key. Prefer keyset pagination and a deterministic tie-breaker. Keep authorized scope in the SQL itself.

```sql
EXPLAIN (ANALYZE, BUFFERS)
SELECT id, code, label_en, label_ar
FROM lookup
WHERE family='make' AND active
ORDER BY updated_at,id LIMIT 31;

SELECT schemaname, relname, indexrelname, idx_scan
FROM pg_stat_user_indexes ORDER BY idx_scan LIMIT 20;
```

Use EXPLAIN ANALYZE only on safe read queries in a test environment. An unused index in a new environment is insufficient evidence to remove it. Record timing, fixture count and plan before and after. Do not partition GPS until measured write load or retention operations justify it.

## Recovery

Local CI uses a custom-format logical dump, restoration into a temporary database and comparison of schema history, table count, grants and sample count. A production drill restores an isolated RDS point-in-time instance. Isolate outbound traffic and disable worker side effects. Verify table counts, accepted scope, signatures, payment totals, pending outbox and matching media object versions. Measure data loss and time to restore. Never reconnect a restoration while the original database can still accept writes. The approved maximum potential data loss is 24 hours. Restore time requires OP-07 approval.
