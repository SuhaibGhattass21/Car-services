# Starter verification • 19 December 2026

Scope is the distributed foundation. This record is technical evidence only. The destination repository must still close 00.99 with its own CI results and review. No user data or AWS credentials were used.

| Check | Observed result |
|---|---|
| Clean ZIP extraction | Node 24 clean lockfile installation using a populated offline npm cache and lifecycle scripts disabled. Generated a new local environment. No .env supplied. |
| Static checks | Prettier, scripted boundaries, task mapping, TypeScript and compilation passed. Contract verifier found 446 operations, 767 schemas, 5,057 local references, 28 payload examples, 89 diagram sources and 22 acceptance scenarios. This validates linkage only. |
| Unit and tooling | 5 passed. Agent interruption and gate evidence, filtering, output projection, history checksums and secure configuration. |
| Database | Disposable PostgreSQL 16. Separate app and migration logins authenticated with SCRAM. Administrator used local trust in this isolated test. Bootstrapped, applied both migrations, reran without applying either again and granted permissions. |
| Integration | 5 passed. Compared all 1,277 columns and 274 foreign keys with the dictionary, checked least privilege and recovery from a revoked grant, invalid records and a single winner in a task claim race. |
| End to end | 2 passed. Real HTTP lookup and cursor, PostgreSQL and a real local Redis-backed BullMQ worker probe. |
| Recovery | PostgreSQL 16 pg_dump custom archive piped to pg_restore in an empty second database on the same instance. Matched 107 public tables including schema_history, both history digests and the lookup SELECT grant. Version 17 tools had failed against 16, so use matching tools. Does not establish cloud recovery time, data quality or complete recovery of media. |
| Security and CI | npm audit returned zero reported vulnerabilities on the lockfile at the time of testing. Gitleaks checked a synthetic local Git commit. Actionlint passed both workflows. Shell syntax and public CA checksum passed. A simulated publish verified digest formatting only. |
| Release control | The release validation command returned nonzero at 00.99 as expected. The remaining 445 business operations must be implemented and tested. |

## Still to prove

- Docker and a GitHub-hosted runner were unavailable. Local processes exercised database, HTTP and worker behavior. Run the two CI jobs for actual image builds, Compose startup, restore script, secret scan against real history and Terraform validation.
- Terraform formatting passed. The AWS provider was installed, but this environment denied creation of its local Unix socket. Provider schema validation remains outstanding. No account plan, apply, cloud authentication, rollout or rollback was performed.
- Run the full permission matrix, business scenarios, load and fault checks as each stage becomes executable. Test integrations in a safe rehearsal and document each outstanding policy before activation. Keep real production sign-off separate.
