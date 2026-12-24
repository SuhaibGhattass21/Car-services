# Automotive backend | implementation starter 1.0

This folder is the root of a **private GitHub backend repository**. Extract the ZIP into a fresh directory. Open the folder containing package.json in your editor. Include the hidden .github folder when copying. In an existing project, compare the contents on a feature branch before merging. The workflows assume the backend lives at the repository root.

**Implemented locally** • NestJS, a real bilingual vehicle lookup query through TypeORM, API and worker health probes, a BullMQ probe job, two SQL migrations, the 106-table baseline, test harness and agent controls. The other 445 business operations belong to the implementation backlog. No production account, real integrations, mobile client, admin client or live data is included. Health alone cannot certify product readiness.

## First run on Windows, macOS or Linux

Install Git, Node.js 24, Docker Desktop with Linux containers and Compose v2. Use Windows Terminal with PowerShell or a Linux shell. For bash scripts on Windows use WSL2 with Docker Desktop integration. Open a terminal in this folder. Do not put production credentials in this checkout.

```sh
node -v
docker compose version
npm ci --ignore-scripts
npm run setup
docker compose up -d --wait postgres redis
npm run build
npm run bootstrap
npm run verify
```

Setup creates a private .env once. Bootstrap creates the two database roles. The verify command validates code, builds, applies migrations and grants, and runs unit, integration and end-to-end tests. It must only target the local test environment. Repeat bootstrap only when setting up a fresh cluster or repairing documented privileges. If .env already exists, preserve it. Changing passwords in .env cannot rotate existing database roles.

Start the API with `npm start` and the worker in a second terminal with `npm run worker`. Browse http://127.0.0.1:3003/api/v1/health/ready and http://127.0.0.1:3003/api/v1/catalog/lookups?family=make. Expect ready=true and initially an empty items list. Worker readiness is http://127.0.0.1:3001/ready. Stop both with Ctrl+C. To try the runtime image instead, use `docker compose --profile app up -d --build` after the database steps. Stop containers with `docker compose --profile app down`. Preserve the database volume.

## Where to begin

| Goal | Open |
|---|---|
| Give an agent the first task | [First prompt](START-HERE.md), [agent rules](AGENTS.md) |
| See scope and work in order | [Stage gates](docs/implementation/gates.md), [task ledger](docs/implementation/tasks.tsv) |
| Follow the code pattern | [Architecture](docs/architecture.md) and src/modules/catalog |
| Change schema or investigate latency | [Database](docs/database.md) |
| Review security and test evidence | [Quality guide](docs/quality.md), [verification](docs/evidence/starter.md) |
| Publish the backend for the first time | [AWS beginner guide](docs/deploy/FIRST-DEPLOY.md) |

Run `node scripts/agent.mjs resume`. Start at 00.99. Use the reference TSVs, operation lookup and 15 module notes as the default reading path. The source contract is in spec/contracts. The original BRD v1.1, PRD v1.0, contract dictionary and diagram PDFs are in spec/source-pdfs (text baselines in spec/baseline). Preserve them separately for stakeholder review. The numbered tasks are engineering work packages. They do not approve deferred fees, deadlines, hardware, vendors, liabilities or retention settings.

## Repeatable commands

- `npm run check` runs formatting, architecture and task consistency, typecheck, build and fast tests. `npm run format` applies the chosen style.
- `npm run integration` and `npm run e2e` run the compiled build. Run `npm run build` after edits. They reject a non-test target.
- `python spec/verify.py` uses Python 3.10+ with jsonschema 4.25.1. Use a virtual environment outside tracked files. It checks contract shape and cross-references. Use the CI commands for a clean Linux run.
- `bash scripts/restore.sh` uses Compose, creates a temporary database and removes only that drill database. Run after setup and migration.
- `node scripts/check.mjs --release` is expected to fail until stage 11 is accepted. Do not disable it to demonstrate deployment.
