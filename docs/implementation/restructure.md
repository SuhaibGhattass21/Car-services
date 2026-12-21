# Restructure plan (R-series)

Decided with the project owner. Scope: folder layout, naming, TypeORM entities that describe the existing schema, typed errors, one Nest module per feature module, and a clear request flow. No behavior change and no endpoint change. Feature tasks from 05.24 resume after R2.99.

## Decisions

1. **Layout:** layers with sub-folders (below). Layer rule from `scripts/check.mjs` stays: domain and application never import `@nestjs`, `typeorm`, `pg`, presentation, infrastructure or platform.
2. **Entities:** decorated TypeORM entities that map exactly onto the current tables. No schema change inside the R-series. A test compares every entity with the live columns and `spec/reference/fields.tsv`. Complex queries (row locks, idempotent claims, reach filters) stay explicit SQL inside repositories. AGENTS.md rule 5 is updated in R0.01 to say so.
3. **Schema hardening:** audit only (R2.01). Any new migration is proposed and needs the owner's review before it is written. Migrations stay append-only.
4. **Sequence:** restructure first, one module per task, smallest first. Every task ends with `npm run verify` green three times, the same e2e count as before, an unchanged route table, lint clean and a checkpoint.

## Target layout of a module

```text
src/modules/<module>/
  <module>.module.ts            Nest module: controllers, providers, exports. Only file that wires.
  domain/
    entities/                   <name>.entity.ts       TypeORM class: @Entity, @Column (typed), @Index, relations
    enums/                      <name>.enum.ts         string unions and const arrays used by entities and DTOs
    value-objects/              <name>.vo.ts           Triage, Money, Receipt-like values
    rules/                      <name>.rules.ts        pure functions (hazardOf, preferredOk)
    errors/                     <name>.errors.ts       typed domain errors, no HTTP in them
  application/
    ports/                      <name>.port.ts         interfaces the services need (repositories, senders)
    services/                   <verb>-<noun>.service.ts  one use case, one transaction
    dto/                        <verb>-<noun>.dto.ts   input parsing and validation into typed values
  infrastructure/
    persistence/                <name>.repository.ts   implements a port. Explicit SQL or the entity repository
    adapters/                   non-database adapters (SMS, storage, queue)
  presentation/
    controllers/                <name>.controller.ts   routes only. Parse, call the service, set headers
    mappers/                    <name>.mapper.ts       entity to response shape
    middleware/                 <name>.middleware.ts   request-level concerns such as the session
```

## Enforcement

`scripts/structure.mjs` (run by `npm run lint`, tested by `tests/structure.unit.test.cjs`):

- A module becomes restructured the moment it has `<module>/<module>.module.ts`. From then on every file must sit in an allowed folder with the matching suffix and a kebab-case name. Modules without that file keep the older flat layers until their R1 task, so the check never blocks unfinished work.
- Domain and application never import `@nestjs`, `pg`, `platform/`, `infrastructure/` or `presentation/`. Domain never imports application.
- `typeorm` may be imported only in `domain/entities/*.entity.ts`, for mapping decorators. Repositories in infrastructure use it freely.

## Naming rules

- Files are kebab-case with a role suffix: `.entity.ts`, `.enum.ts`, `.errors.ts`, `.port.ts`, `.service.ts`, `.dto.ts`, `.repository.ts`, `.controller.ts`, `.mapper.ts`, `.middleware.ts`, `.module.ts`.
- Classes drop the storage name: `PostgresJobTerminations` becomes `JobTerminationRepository`, `JobTerminateService` becomes `TerminateJobService`, ports end in `Port`.
- One use case per service file. The file name states the action: `terminate-job.service.ts`, not `job-terminate.ts`.
- Domain errors carry a stable code and a kind (`not_found`, `conflict`, `stale`, `invalid`, `forbidden`). A single exception filter in `src/shared/http` maps kinds to the status codes in the OpenAPI document. Services stop building HTTP statuses.

## Shared kernel (`src/shared/`)

Extracted in R0.02 so modules stop importing identity internals: `errors` (`Denied`, `InvalidInput`, `Unauthenticated`; typed kinds arrive with the module restructures), `http` (problem mapping, `Reply`, `versionOf`, `requireActor`), `paging` (cursor and page parsing), `idempotency` (`claimKey`, `saveReceipt`, `stopping`), `receipt`, `actor` and `authorizer` port types, `base.entity.ts` (id, version, created_at, updated_at), `clock`.

## Request flow (same in every module)

```text
Controller (parse headers, params, DTO)
  -> Service (authorize with the Authorizer port, one transaction, throw typed errors)
     -> Repository port -> Repository (SQL or entity repository, row locks, idempotency claim)
  <- Receipt or read model
Controller maps the result to the response. The exception filter maps DomainError to the problem body.
```

## Per-module task checklist

Every R1 task covers, for its module:

1. Entities for each table the module owns (from `fields.tsv` module column), with typed columns, nullability, defaults, unique and plain indexes, foreign keys as relations with `onDelete: 'RESTRICT'`, and enum-typed state columns. Registered in the DataSource entity list.
2. Enums extracted from string arrays (`JOB_STATES`, `REQUEST_STATES`, etc.).
3. Files moved into the layout above and renamed. Class names follow the naming rules. Imports updated everywhere, including the `dist/...` imports in `tests/`.
4. Errors: every `Denied(status, code, message)` and every refusal map becomes a typed domain error. The status and code seen by clients are unchanged.
5. `<module>.module.ts` created, and the module's providers removed from `src/main.ts`.
6. Entity test: columns, nullability and types match the live database and `fields.tsv`.
7. Evidence of no behavior change: same e2e count, route-table snapshot unchanged, `npm run verify` green three times, leftover-row check clean, `npm run lint` clean, checkpoint saved.

## Order and why

Shared kernel first, because every module imports it. Then smallest modules, to prove the pattern: health, workflow, evidence, catalog, customers. Then jobs, then identity last, because identity is the largest and the other modules import its helpers until R0.02 moves them.

## Guards (R0.03)

- `tests/routes.e2e.test.cjs` compares the live route table with `tests/snapshots/routes.txt` (206 routes) and requires every route to exist in the OpenAPI contract. A restructure must leave it unchanged. When a feature task adds routes, regenerate with `UPDATE_SNAPSHOT=1` and review the diff.
- `tests/entities.integration.test.cjs` checks every entity registered in the DataSource against `fields.tsv` and the live database: column set, nullability and the dictionary's SQL type. It passes with no entities and starts to bite when R1 tasks register them.

## Wiring notes (from R1.01 and R1.02)

- `PlatformModule` (global) provides `Connections` and the `AUTHORIZER` token. Modules inject both and build their services in `<module>.module.ts`. `PlatformModule` imports `AuthorizerRepository` from identity's persistence folder.
- Entities are discovered by the glob `modules/**/*.entity.{js,ts}` in `Connections`, so a new entity needs no registration step. `tests/entities.integration.test.cjs` lists the tables that must have one; extend that list with each R1 task.
- Refusal tables (`*_REFUSALS`) live in `domain/errors/<module>.errors.ts` as `[kind, code, message]`. Services throw `DomainError`. The controllers' `problem()` keeps the correlation id, and `DomainErrorFilter` is the fallback.
- Tokens for values `createApp` can replace (`STORAGE`, `CAPABILITIES`) are provided by a global `RuntimeModule` in `src/main.ts`, so feature modules inject them without reading module-level state.
- `DomainError` kinds: `unauthenticated` 401, `forbidden` 403, `not_found` 404, `conflict` 409, `stale` 412, `invalid` 422, `limited` 429, `unavailable` 503.
- Identity is restructured in two steps. R1.07 moved the sign-in and session files (and the authorizer) into the layout and added their entities and typed errors. R1.08 moved the workforce, roles and grants files, added `identity.module.ts` (all identity controllers and providers), removed them from `src/main.ts`, and turned on the layout check for identity. `main.ts` keeps only the runtime tokens (`CODE_SENDER`, `CAPABILITIES`, `CAPABILITY_ISSUER`, `INVITATION_SENDER`, `STORAGE`) and the session middleware.
- Reference columns keep the bare target name (`staff`, `role`, `department`), as in the database and the API. An entity exposes the raw uuid column plus a `...Record` relation. Renaming to `_id` is not planned (see `docs/evidence/database-audit.md`, F5).
- R2.02 moved the composition root out of `src/main.ts` into `src/app.module.ts` and `src/runtime.module.ts`. See `docs/implementation/module-flow.md` for the module map, tokens and request flow.
