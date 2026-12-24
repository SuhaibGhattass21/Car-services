# Gate 11.99 Release candidate — review record

> **Status: not prepared. Not accepted.** This gate cannot be evidenced from the repository: it needs a real
> environment and people. The list below is what the reviewer must obtain. Nothing here is a result.

## Needs

- [ ] A clean staging environment running the candidate image by digest
- [ ] All scenarios BA-01 to BA-22 executed there, with observed results
- [ ] Load, restore and rollback exercised, and previous-digest compatibility shown
- [ ] Signed-off settings and secrets, each category pointed to its evidence
- [ ] The release validator run and the manifest reviewed separately
- [ ] Run `bash scripts/db-secrets.sh` after `terraform apply`: it now also creates the `mfa` secret. Without it the API and worker cannot start in production.
- [ ] Set `allowed_origins` for the web app, and the protected variables `RELEASE_ROLE`, `DEPLOY_CONFIG` and `ROLLBACK_DIGEST`.
- [ ] Terraform was changed (MFA secret, PORT, TRUST_PROXY, ALLOWED_ORIGINS) and could not be validated where it was written: CI runs `terraform fmt -check` and `validate`, and a plan must be reviewed before apply.
- [ ] Four infrastructure scan findings are accepted in `.trivyignore.yaml`. The unencrypted alarm topic (AWS-0095) is to be fixed and tested during the first deployment.
- [ ] Set the repository variable `ENABLE_ADVANCED_SECURITY` to `true` where CodeQL and dependency review are available; enable branch protection with the required checks and private vulnerability reporting.
- [ ] Activate and test a storage provider and a push provider before exports and push messages can work.

## Inputs the repository provides

- Checks run locally on: `19998c3` (2026-12-24)
- Release validator: `node scripts/check.mjs --release` (it refuses while any earlier gate is unaccepted)
- Release manifest example: `docs/evidence/release.example.json`
- First deployment runbook: `docs/deploy/FIRST-DEPLOY.md`

## Findings to settle before this gate

- Run `bash scripts/db-secrets.sh` after `terraform apply`: it now also creates the `mfa` secret. Without it the API and worker cannot start in production.
- Set `allowed_origins` for the web app, and the protected variables `RELEASE_ROLE`, `DEPLOY_CONFIG` and `ROLLBACK_DIGEST`.
- Terraform was changed (MFA secret, PORT, TRUST_PROXY, ALLOWED_ORIGINS) and could not be validated where it was written: CI runs `terraform fmt -check` and `validate`, and a plan must be reviewed before apply.
- Four infrastructure scan findings are accepted in `.trivyignore.yaml`. The unencrypted alarm topic (AWS-0095) is to be fixed and tested during the first deployment.
- Set the repository variable `ENABLE_ADVANCED_SECURITY` to `true` where CodeQL and dependency review are available; enable branch protection with the required checks and private vulnerability reporting.
- Activate and test a storage provider and a push provider before exports and push messages can work.

## Agent review (a recommendation, not a decision)

- Reviewer: Independent review by the preparing agent, at the owner's request
- Recommended verdict: Not ready: cannot be done from the repository

### Findings

- Needs a clean staging environment, all 22 scenarios executed there, load, restore and rollback exercises, and signed-off settings: open
- Ready as inputs: CI is green on clean runners including restore and container smoke tests, Terraform format and validation pass, and the image and infrastructure scans pass: done

### Conditions to settle

- Staging, evidence for each scenario, and a person to sign

## Sign-off

- Reviewer: ______
- Date: ______
- Decision: ______ (accepted / not accepted)
