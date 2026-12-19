# Bounded working sessions

The CLI runs offline. It reads only local metadata and prints a bounded selection. It never sends a prompt or changes application source. All paths assume the repository root.

```sh
node scripts/agent.mjs resume
node scripts/agent.mjs task 01.01
node scripts/agent.mjs find quotation accept
node scripts/agent.mjs op post_quotations_id_accept
node scripts/agent.mjs schema post_quotations_id_accept_body
node scripts/agent.mjs table quote_acceptance
node scripts/agent.mjs rule BR-QTE-05
node scripts/agent.mjs rule BA-04
node scripts/agent.mjs rule OP-15
node scripts/agent.mjs usage
```

A task displays related paths, the owning module brief, guards, record names and relevant rule IDs. Read the specific operation for exact fields. For an object reference, query the referenced component by name. Use spec/reference/diagram-index.tsv to locate one source. Trace inbound callers through operation-links.tsv. Read the diagram only if the ordering is unclear.

## Context and cost

- Use an outcome, one task ID, one failure case and a stop condition in each prompt. Omit project history. Keep the final update under 150 words unless there is a concrete blocker.
- Start with two indexed lookups, then search a concrete path or symbol. For example `git grep -n -F "ListLookups" -- src/modules/catalog src/main.ts`. Use a small line range. Exclude node_modules, dist, .terraform, generated clients and .env. A zero result is evidence to inspect the nearest implemented pattern.
- Search returns at most 12 results. Task output is capped at 5,600 characters. Other output is capped at 3,200. A truncation marker means an exact follow-up is needed. After eight lookups or about 5,500 estimated output tokens since save, checkpoint before expanding scope. Stop and compact early if remaining context is small.
- .agent/usage.ndjson records local output bytes and an approximate byte count divided by four. It excludes model input, tool internals and reasoning. This proxy can be inaccurate for Arabic, code and JSON. Use a provider's reported total for the current step if available. Never report this estimate as actual billing. Do not log secrets, names, prompts, OTP values, customer data or raw traces.
- Keep verbose command output in a local ignored file. Read the first error and its immediate context. Record a stable short error code, one root cause hypothesis, one changed condition and a retest. Do not repeat a command with unchanged inputs unless diagnosing an intermittent fault.

## Checkpoint format

```text
node scripts/agent.mjs save ID STATUS "verified outcome" "next exact step" "path1,path2" unknown "optional short failure"
```

Example for a blocked first CI run, only if observed:

```sh
node scripts/agent.mjs save 00.99 blocked "Local tests passed" "Inspect the failed infrastructure job" ".github/workflows/ci.yml" unknown "Provider validation pending"
```

Statuses are active, blocked, review, tested and accepted. Replace unknown with a measured nonnegative integer for this step only. A tested implementation needs a test or evidence path first in the file list. A gate needs a dated reviewer record under docs/evidence and all previous tasks complete. Save all three tracked updates together, including tasks.tsv, checkpoint.json and audit.ndjson. Use one writer per branch.

If a save was interrupted, compare the last ledger entry, task status, checkpoint, current diff and test artifacts. Recover conservatively to active or blocked. Never overwrite newer work with the saved recommendation. A stale base requires rereading only changed files. Preserve uncommitted user changes. After a successful task, select the next dependency-ready item reported by resume and save it as active before work.

## Audit entry

Include exact task and operation IDs, rule and scenario IDs, changed paths, migration names, verification command, observed outcome, unverified dependencies, reviewer and next action. Keep large CI reports as restricted artifacts referenced by run ID. The ledger is a development aid. Enforce approval through protected GitHub reviews and environment rules.
