# Composition root and module flow

How the app is put together after the R-series, and how a request moves through a module. Read this before adding a feature task.

## Composition root

| File                              | Role                                                                                                                                                                                                                                                          |
| --------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/main.ts`                     | `createApp(options)`: builds the Nest app, adds helmet, the session middleware, the `api/v1` prefix and `DomainErrorFilter`. Starts listening only when run directly. Tests import `createApp` from `dist/main`.                                              |
| `src/app.module.ts`               | `AppModule`: imports the global modules, then one module per feature area. The only list of modules.                                                                                                                                                          |
| `src/runtime.module.ts`           | `RuntimeModule` (global): provides `STORAGE`, `CAPABILITIES`, `CODE_SENDER`, `INVITATION_SENDER`, `CAPABILITY_ISSUER`. `applyRuntimeOptions` lets `createApp` swap them for test fakes. The values are module-level state, so they stay until replaced again. |
| `src/platform/platform.module.ts` | `PlatformModule` (global): provides `Connections` (Postgres, Redis, TypeORM data source) and the `AUTHORIZER` token.                                                                                                                                          |
| `src/worker.ts`                   | Separate BullMQ worker entry point. Not part of the HTTP app.                                                                                                                                                                                                 |

Adding a module: create `<module>/<module>.module.ts`, add it to `AppModule.imports`. Nothing else registers it. Entities are found by the glob `modules/**/*.entity.{js,ts}`.

## Modules

| Module    | Entities | Enums | Ports | Services | Repositories | Adapters | Controllers |
| --------- | -------- | ----- | ----- | -------- | ------------ | -------- | ----------- |
| health    | 0        | 0     | 0     | 0        | 0            | 0        | 1           |
| workflow  | 5        | 3     | 5     | 5        | 6            | 0        | 5           |
| evidence  | 4        | 3     | 6     | 5        | 5            | 1        | 5           |
| catalog   | 9        | 6     | 13    | 13       | 13           | 0        | 14          |
| customers | 8        | 4     | 13    | 13       | 13           | 0        | 13          |
| jobs      | 9        | 15    | 22    | 22       | 22           | 0        | 22          |
| identity  | 15       | 11    | 31    | 27       | 31           | 3        | 16          |

Counts are file counts at the end of R1.08. Unbuilt modules (dispatch, custody, workshop, quotes, procurement, quality, payments, finance, ops) have no folder yet; see `docs/evidence/database-audit.md` F1 for their tables.

Cross-module rules:

- A module may import another module's `domain` types and `shared/`. It never imports another module's `infrastructure` or `presentation`.
- Identity's `AuthorizerRepository` is wired through the `AUTHORIZER` token in `PlatformModule`, so other modules depend on the `Authorizer` port, not on identity.
- Values that tests replace (senders, storage, capabilities) are injected by token from `RuntimeModule`.

## Tokens

| Token               | Port               | Default adapter                          | Provided by    |
| ------------------- | ------------------ | ---------------------------------------- | -------------- |
| `AUTHORIZER`        | `Authorizer`       | `AuthorizerRepository`                   | PlatformModule |
| `STORAGE`           | `ObjectStorage`    | `UnavailableStorage` (fails closed, 503) | RuntimeModule  |
| `CODE_SENDER`       | `CodeSender`       | `UnavailableSender` (503)                | RuntimeModule  |
| `INVITATION_SENDER` | `InvitationSender` | `UnavailableInvitations` (503)           | RuntimeModule  |
| `CAPABILITIES`      | `Capabilities`     | `SignedCapabilities`                     | RuntimeModule  |
| `CAPABILITY_ISSUER` | `CapabilityIssuer` | `SignedCapabilities`                     | RuntimeModule  |

## One request, end to end

1. `helmet` and the session middleware run first. The middleware resolves the bearer session into an actor, or leaves the request anonymous. Routes that need an actor refuse anonymous callers.
2. The controller parses headers and params, builds a typed value with the DTO or domain rules, and calls one service method.
3. The service asks the `Authorizer` for the caller's scope (`requireScope`). A missing grant becomes `RoleDenied`.
4. For a write, the service derives the idempotency key and request hash, then calls a port method. The repository claims the key, locks the rows, writes, bumps `version`, saves the receipt and returns an outcome.
5. The service maps a non-success outcome to a typed `DomainError` through the module's `*Refusal` function. A missing record is a `...NotFound` class.
6. The controller returns the receipt or read model. `problem()` turns a `DomainError` into the problem body with the correlation id. `DomainErrorFilter` is the fallback for anything that escapes.

Status mapping (`DomainError.kind`): unauthenticated 401, forbidden 403, not_found 404, conflict 409, stale 412, invalid 422, limited 429, unavailable 503.

## Adding a feature task (checklist)

1. Entity for any new table, in `domain/entities`, and the table name added to the list in `tests/entities.integration.test.cjs`.
2. Rules and enums in `domain/`, errors in `domain/errors/<module>.errors.ts`.
3. Port in `application/ports`, service in `application/services` (one use case), repository in `infrastructure/persistence`.
4. Controller in `presentation/controllers`. Register controller and provider in `<module>.module.ts`.
5. Operation assignment and OpenAPI contract updated. Regenerate the route snapshot with `UPDATE_SNAPSHOT=1` and review the diff.
6. Test file, `npm run verify` green three times, leftover-row check, ledger row, checkpoint.

## Guards that protect this layout

- `npm run lint` runs `scripts/structure.mjs`: folders, suffixes, kebab-case, and layer imports for every restructured module.
- `tests/routes.e2e.test.cjs`: the live route table equals `tests/snapshots/routes.txt` and the OpenAPI contract.
- `tests/entities.integration.test.cjs`: every entity matches the live table and `fields.tsv`.
