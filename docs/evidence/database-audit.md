# R2.01 Database audit and proposal

Status: proposal only. Nothing in this file has been applied. Any change below needs a new append-only migration (0004 or later), and a migration needs reviewer approval before it is written. Deployed migrations 0001 to 0003 are never edited.

Method: read-only queries against the live test database after R1.08, plus `spec/reference/fields.tsv` and the three migrations. Counts are from that run.

## What is already solid

| Check                                | Result                                                                                                                         |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| Base tables                          | 107 (106 from the dictionary plus `schema_history`)                                                                            |
| Tables without a primary key         | 0                                                                                                                              |
| Foreign keys                         | 274, every one `ON DELETE RESTRICT`                                                                                            |
| Foreign keys without a leading index | 0                                                                                                                              |
| Duplicate indexes                    | 0 (436 indexes, 167 unique or partial unique)                                                                                  |
| Timestamps                           | all 327 are `timestamptz`, none without time zone                                                                              |
| Money columns                        | all `bigint` minor units, none floating point                                                                                  |
| Standard columns                     | every dictionary table has `id`, `version`, `created_at`, `updated_at`; `schema_history` is the migrator's own table           |
| Nullable booleans                    | 0                                                                                                                              |
| Entities                             | 50 of 106 tables mapped, all verified against the live columns, types and nullability by `tests/entities.integration.test.cjs` |

## Findings

### F1. Entities exist for 50 of 106 tables (no schema change)

Unmapped tables, by module in `fields.tsv`:

- 07 dispatch: delay, dispatch, district, field_report, fleet_event, fleet_unit, team, team_member
- 08 custody: custody, handover, leg, location_authority, position, signature, tracking
- 09 workshop: compatibility, diagnosis, internal_feedback, provider, repair_log, reservation, resource
- 10 quotes: quotation, quote_acceptance, quote_line
- 11 procurement: consumption, movement, part_request, purchase, purchase_line, supplier_offer
- 12 quality: callback_window, claim, delivery, qc_item, qc_report, release_exception, support_case, survey, warranty
- 13 payments: adjustment, allocation, cash_batch, cash_entry, invoice, invoice_line, payment
- 14 finance: expense, settlement, settlement_item
- 15 evidence and ops: dedup, export_job, milestone, notification, outbox, push_device

Proposal: each of these modules gets its entities when its first feature task starts, using the same entity-plus-guard step as R1. Extend the guard's required-table list as each module is built. No migration needed.

### F2. State and kind columns without a CHECK

Most state columns are guarded by a CHECK list. These text columns that look like enumerations are not:

`attachment.purpose`, `dedup.scope`, `fleet_unit.capacity`, `fleet_unit.kind`, `leave_request.category`, `lookup.family`, `policy.family`, `policy.scope`, `settlement.method`, `task.kind`, `work_order.scope`.

Some may be deliberately open (`lookup.family` is data-driven, `leave_request.category` is a lookup value). Proposal: reviewer decides per column. For the ones that are closed sets, add a CHECK in migration 0004 after confirming no existing row violates it. The entity then types the column with an enum. Until then the entities keep these as plain text.

### F3. `updated_at` is maintained only by application code

There are no triggers (0 non-internal). Entities use `@UpdateDateColumn`, but most raw-SQL repositories (76 files under `infrastructure/` mention it) set `updated_at` by hand in each UPDATE. A repository that forgets leaves a stale value, and nothing catches it.

Proposal, optional: one generic `touch_updated_at()` trigger function attached to every table with `updated_at` in migration 0004. Cost: 106 trigger attachments and a small write overhead. Benefit: the column is correct whatever path writes it. Alternative: keep application-side and add a test that fails when a repository UPDATE omits it. Reviewer choice.

### F4. Duplicate version checks

Every table carries both `CHECK (version >= 1)` and `CHECK ("version" >= 0)`. The second never fires. Cosmetic, harmless. Proposal: leave as is, because removing a constraint from a deployed table has no benefit that justifies a migration.

### F5. Reference columns carry the bare target name

Foreign keys are named `staff`, `role`, `department` and so on, not `staff_id`. Entities expose them as the raw uuid column plus a `...Record` relation, which keeps the existing SQL, the dictionary and the API unchanged. Renaming would touch 274 columns, every raw query and the contract. Proposal: do not rename. The convention is recorded in `restructure.md` (Wiring notes).

### F6. Booleans without a default (22 columns)

Every boolean is NOT NULL, but 22 have no default, so each insert must state them. This forces the application to be explicit, which is acceptable. Proposal: no change.

### F7. `schema_history` has no entity and no dictionary row

It is the migrator's bookkeeping table. The entity guard only checks registered entities and a required-table list, so an unmapped table is simply not checked. Proposal: leave unmapped and note it in the guard.

### F8. Soft delete and archive

Only `address` has an archive column (migration 0003). Customer deletion is handled by an application flow. Proposal: no schema convention change in R2. Revisit when the retention rules are approved.

### F9. Integrity gaps seen earlier, tracked here for the reviewer

- Nothing writes `transition` history yet, so the table is empty in practice.
- `compatibility` has no module yet.
- `work_order` and `triage` live in the jobs module, but may move to workshop and workflow later. Moving an entity between modules changes no table.

## Proposed migration 0004 (not written)

Only if the reviewer approves F2 and optionally F3:

1. CHECK constraints for the closed enumerations chosen in F2, each added `NOT VALID` then validated after a row scan.
2. Optional `touch_updated_at()` trigger on all tables with `updated_at`.
3. New checksum entry in `ops/migrations.sha256`, a rollback note, and a grants check.

## Decisions requested

| ID  | Question                           | Recommendation                                                      |
| --- | ---------------------------------- | ------------------------------------------------------------------- |
| D1  | Which F2 columns are closed sets?  | Reviewer to list them.                                              |
| D2  | Add the `updated_at` trigger (F3)? | Yes if many more raw-SQL repositories are coming, otherwise a test. |
| D3  | Accept F4 to F8 as no-change?      | Yes.                                                                |

R2.99 stays open until a reviewer records a decision.
