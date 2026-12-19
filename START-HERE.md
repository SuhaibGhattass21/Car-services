# Start or resume the coding agent

Open the backend root. Use this prompt once. The agent should read the small local index before looking for files.

> Follow AGENTS.md. Run node scripts/agent.mjs resume and read the current task. Start with 00.99 on a new checkout. Verify the foundation locally, record evidence and resolve any failing checks you can reproduce. Do not treat a blocked external service as a pass. Work on one dependency-ready task at a time, stop at the next review gate, and save progress before handoff. Keep the approved BRD intact. Avoid bulk reads, duplicate work, speculative features and unrequested infrastructure changes. No real credentials, cloud deployment, pushes, data destruction or spending. Report changed paths, exact checks, remaining risk and next command briefly.

## After an interruption

> Resume from the checkpoint and latest audit entry. Compare the recorded base with git status and the scoped diff. Reproduce the last failing check once. Continue from the first unverified step. If a completed change already satisfies its contract, keep it and add only missing evidence. Update the checkpoint before stopping.

## Audit one change

> Review the current task against its operation IDs, target rows, role and record scope, failure and retry behavior, and referenced tests. Identify defects by file and line with reproduction evidence. Fix confirmed in-scope issues, rerun the smallest affected checks, and record unresolved findings. Do not rewrite unrelated modules or mark unexecuted checks as passed.
