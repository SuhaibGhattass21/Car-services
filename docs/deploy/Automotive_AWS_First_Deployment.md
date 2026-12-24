# First AWS deployment • Automotive backend

**Audience** • A first-time operator working with the backend reviewer. Use this runbook only for the automotive account and a private GitHub repository. The ZIP is the starting code. Creating resources costs money. No cloud resources have been created by preparing this guide.

## 1. Understand what you are building

DNS points your API name to a public Application Load Balancer (ALB). AWS Certificate Manager (ACM) supplies HTTPS. AWS WAF filters incoming requests. Two private ECS Fargate containers serve the API. One private worker processes BullMQ jobs. A separate task performs each database change. Amazon RDS runs PostgreSQL 16 in two Availability Zones. Private ElastiCache runs Redis with authentication, encryption and no eviction. ECR holds immutable container images, Secrets Manager supplies credentials and CloudWatch collects logs and alarms. S3 holds private evidence after the media controls are implemented.

```mermaid
flowchart TD
  A["GitHub release"] --> B["Scan ECR image"]
  B --> C["Migration and grants"]
  D["Operator bootstrap"] --> E["Private RDS"]
  C --> E
  C -->|Success| F["API and worker rollout"]
  C -->|Failure| G["Stop and inspect logs"]
  F --> H["Two API tasks"]
  F --> I["One worker"]
  J["DNS, TLS, WAF and ALB"] --> H
  H --> E
  I --> E
  H --> K["Private Redis"]
  I --> K
```

The attached deployment model takes precedence over the earlier EC2 design for this release. Frankfurt is the example production region. The separate local, test and staging checks remain required. The supplied Terraform root provisions one production environment. For a rehearsal use an isolated sandbox account and hostname with its own state, protected GitHub environment and role trust. Set the correct environment before a rehearsal and never point staging at production data.

## 2. Before spending anything

1. Complete the engineering and business review through stage 11.99. For an infrastructure rehearsal, use synthetic data and a separate account. Deploying the starter to real customers is blocked.
2. Confirm the account ID, API domain you control, DNS editor access, approved production region, owner and emergency phone, verified alert mailbox, monthly budget and retention policy. Check account quotas, two usable zones and whether 10.20.0.0/16 overlaps existing networks. Budget alerts do not stop bills. Multi-AZ RDS, ALB, Redis and a NAT gateway incur charges even with no users.
3. Enable MFA on the account root and work with a temporary administrative role through IAM Identity Center. Have an AWS administrator review initial IAM, billing, KMS and state permissions. Never generate access keys for GitHub. Never send secret values to the agent.
4. Install Git, Node 24, Docker Desktop, AWS CLI v2, Terraform 1.13.5, Bash, jq, curl and OpenSSL. On Windows run the commands in WSL2 inside the backend folder. Keep the same terminal open for environment variables. Follow your administrator's SSO profile details.

```bash
aws configure sso --profile automotive-admin
export AWS_PROFILE=automotive-admin
export AWS_REGION=eu-central-1
aws sso login --profile "$AWS_PROFILE"
aws sts get-caller-identity
export EXPECTED_ACCOUNT="REPLACE_WITH_12_DIGITS"
test "$(aws sts get-caller-identity --query Account --output text)" = "$EXPECTED_ACCOUNT" && echo "Account matches"
terraform version
jq --version
docker compose version
```

Stop unless the account matches your intended AWS account and the role is correct. The CLI prints an account number and ARN. Never copy the example product's IDs, addresses, secrets or resource names.

## 3. Prepare a private repository

Copy the contents of the extracted folder, including .github, into a fresh private repository root. Keep the branch named main. Review `git status --short` before committing. Never commit .env, Terraform state, real variable files, credentials, log files or plans. Run the local quick start in README.md. Open GitHub → Actions and inspect backend-ci. Fix the first failure before proceeding.

Under Settings → Rules → Rulesets protect main. Require review, current commits and the quality and infrastructure jobs. Prevent force pushes. Under Settings → Environments create **production**, restrict it to main and add an independent reviewer. Ensure workflow changes, agent rules, migration grants, Terraform and evidence require trusted review. If these controls are unavailable, arrange an equivalent protected release process before granting the cloud role. Do not trust pull requests with deployment credentials.

## 4. Create the Terraform state store once

Terraform state records resource IDs and may contain secrets. Bootstrap uses local state to create the versioned encrypted state bucket, KMS key and GitHub OIDC identity provider. Keep the bootstrap state in an encrypted operator vault with restricted backups. Use the same checkout or recover that state before rerunning bootstrap.

In IAM → Identity providers, look for token.actions.githubusercontent.com. If present, export its existing ARN as TF_VAR_existing_oidc_arn. Leave this unset for a new provider. Do not create a second provider with the same URL.

```bash
export TF_VAR_account_id="$EXPECTED_ACCOUNT"
terraform -chdir=infra/bootstrap init
terraform -chdir=infra/bootstrap validate
terraform -chdir=infra/bootstrap plan -out=bootstrap.tfplan
```

Review the plan. Only the expected state and trust resources should appear. A saved plan applies without a second prompt. After approval run:

```bash
terraform -chdir=infra/bootstrap apply bootstrap.tfplan
terraform -chdir=infra/bootstrap output
cp infra/prod/state.tfbackend.example infra/prod/state.tfbackend
cp infra/prod/production.tfvars.example infra/prod/production.tfvars
```

Run the two copy commands only on the first setup. In state.tfbackend insert the bucket name and key ARN from the output. Keep use_lockfile enabled. In production.tfvars enter the account ID, OIDC provider ARN, exact GitHub OWNER/REPOSITORY, real API hostname, mailbox and budget. Start with certificate_ready=false. The budget value in the example is illustrative. Keep these files out of Git.

## 5. Plan the infrastructure

Generate the Redis token **once** in a password manager as 64 lowercase hexadecimal characters. Save it there and supply the same value for every future plan. The private encrypted state can contain the token. Restrict state access to operators. Never print the token, pass it on the command line or upload plans to GitHub.

```bash
read -rsp "Redis token from your password manager " TF_VAR_redis_token
export TF_VAR_redis_token
echo
terraform -chdir=infra/prod init -backend-config=state.tfbackend
terraform -chdir=infra/prod validate
terraform -chdir=infra/prod plan -var-file=production.tfvars -out=initial.tfplan
```

Check the region, encrypted RDS with deletion protection, two private app and data subnets, security groups, secrets, ECR, TLS certificate, WAF and alarms. Review all changes with the owner. Stop on an unexpected deletion or replacement. On approval run:

```bash
terraform -chdir=infra/prod apply initial.tfplan
terraform -chdir=infra/prod output certificate_dns
terraform -chdir=infra/prod output api_cname_target
```

Confirm the SNS subscription email. The API and worker do not serve traffic yet. Early service alarms can occur before deployment. There is one NAT gateway, so an outage there can interrupt external calls in both zones. Revisit that trade-off before promising an availability target.

## 6. Set DNS and HTTPS

In the domain registrar's DNS editor, create the ACM validation CNAME using the exact name and value from certificate_dns. A registrar may automatically append the zone to the name. Avoid duplicating the suffix. Disable DNS proxying for the validation record. Keep this record for renewal. Create a separate CNAME for the API hostname pointing to api_cname_target. Do not include https or a URL path.

Wait for the certificate to show Issued in ACM in Frankfurt. Set certificate_ready=true in production.tfvars, then plan and review again.

```bash
terraform -chdir=infra/prod plan -var-file=production.tfvars -out=tls.tfplan
terraform -chdir=infra/prod apply tls.tfplan
terraform -chdir=infra/prod output -raw release_role
terraform -chdir=infra/prod output -raw deployment
```

The HTTPS listener and zero-count services now exist. A temporary 503 with no targets is expected only during setup. Keep certificate_ready=true thereafter. Turning it off would remove services. The Terraform template points to a placeholder tag and must remain at zero desired tasks. Only the deployment script replaces the placeholder with a verified digest and starts the real services.

## 7. Initialize secrets and GitHub federation

Run `bash scripts/db-secrets.sh` in the authenticated operator terminal after confirming EXPECTED_ACCOUNT. It generates independent application and migrator passwords and the second-factor key (MFA_KEY), and skips existing versions. Keep the MFA_KEY secret safe and backed up with the other recovery material: without it no enrolled second factor can be read. RDS manages the master password. Terraform stores the authenticated Redis URL in Secrets Manager. Never edit a database password only in Secrets Manager. Coordinate rotation with the database role and rolling restart. Secrets do not update inside an already-running task.

Under GitHub → Settings → Environments → production → Environment variables, add RELEASE_ROLE from release_role and DEPLOY_CONFIG from the raw single-line deployment output. These are references, no passwords. Refresh DEPLOY_CONFIG after each Terraform change to task templates or network. IAM trusts the exact subject repo:OWNER/REPOSITORY:environment:production. If your organization uses immutable numeric subjects, have the administrator match the actual approved subject in the trust policy. Never broaden it to arbitrary repositories or branches.

## 8. Publish an image without starting services

From GitHub → Actions → release → Run workflow choose main and **publish**. Leave digest blank. Approve the protected job only after checks pass. This creates a unique tag, waits for a basic ECR scan and blocks high or critical findings. Record the exact sha256 digest and Git commit from the summary. The workflow assumes ECR basic scanning. Adapt and retest the gate before switching to enhanced scanning.

## 9. Bootstrap database roles once

Use the reviewed digest from the preceding step. The operator must have explicit permission to register and run the bootstrap task and pass the bootstrap execution role. The GitHub role intentionally lacks that authority. Keep shell tracing disabled.

```bash
export DEPLOY_CONFIG="$(terraform -chdir=infra/prod output -raw deployment)"
export IMAGE_DIGEST="sha256:REPLACE_WITH_THE_64_DIGIT_HEX_DIGEST"
ALLOW_FIRST_BOOTSTRAP=yes bash scripts/deploy.sh bootstrap
```

Wait for exit code 0. Inspect CloudWatch → Log groups → /ecs/automotive-prod/bootstrap for the commit message. This task creates the database roles only. It cannot substitute for migrations, grants or creation of the first application administrator. For a failure, inspect the ECS stopped reason, logs, secret versions, TLS trust and migration group access. Never make RDS public or turn off certificate verification.

## 10. Deploy and verify

Use the same reviewed main commit and digest. Under Actions → release select **deploy**. Require an independent approval. The job reruns CI and checks the local release manifest, task evidence and exact image tag. It executes migration and grant tasks in private app subnets with the migration security group. A nonzero exit stops deployment. It then updates the API to two tasks and worker to one, verifies the active task definitions and performs HTTPS checks. Cloud-side circuit breaker recovery is not proof the requested digest shipped.

```bash
HOST="$(jq -r .host <<<"$DEPLOY_CONFIG")"
curl -I "http://$HOST/api/v1/health/live"
curl -fsS "https://$HOST/api/v1/health/ready"
curl -fsS "https://$HOST/api/v1/catalog/lookups?family=make&limit=1"
aws ecs describe-services --cluster automotive-prod --services automotive-prod-api automotive-prod-worker --query 'services[].{name:serviceName,desired:desiredCount,running:runningCount,revision:taskDefinition}'
aws logs tail /ecs/automotive-prod/migrate --since 30m
```

Expect HTTP 301, a valid HTTPS certificate, ready=true, an items array, two healthy API tasks and one healthy worker. Verify both task image digests in ECS and ALB target health. Test actual outbox delivery, assigned district, OTP, quote, payment confirmation, field tracking, evidence and return using authorized test data and approved provider test procedures. Verify the first administrator was created through the reviewed one-time process. No default credentials exist.

Publish a test message via SNS console → Topics → automotive-prod-ops → Publish message. Confirm a person receives it, then conduct a controlled alarm test in rehearsal. Capture the application commit, image digest, task revisions, migration history, target health, alert receipt and reviewer in docs/evidence/12-review.md.

## 11. When something breaks

| Symptom                                | First check                                                                       | Safe action                                                                                          |
| -------------------------------------- | --------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------- |
| OIDC AccessDenied                      | Subject, environment name, branch protection and audience                         | Compare against the exact trust policy. Never paste an OIDC token into chat.                         |
| Scan never finishes                    | ECR scan mode and DescribeImageScanFindings permission                            | Resolve scanning or rebuild with patched dependencies. Keep the scan gate.                           |
| Task stops before a log appears        | ECS stopped reason, private subnet NAT, execution role, KMS and secret versions   | Correct the dependency, then retry the same reviewed image.                                          |
| Migration fails                        | /ecs/automotive-prod/migrate, SQLSTATE, RDS endpoint, CA, secret and migration SG | Confirm history. Repair through a reviewed forward migration or correct configuration. Stop rollout. |
| 503 or no healthy targets              | Service counts, task definition, target health, grants and Redis                  | Verify TLS and the exact /api/v1/health/ready path. Never point readiness at liveness.               |
| Worker fails after API rollout         | Compare API and worker revisions                                                  | Treat this as a partial release. Pause affected writes and roll both back together if compatible.    |
| Restore reports transaction_timeout    | Check pg_dump, pg_restore and server major versions                               | Use the PostgreSQL 16 client with this PostgreSQL 16 baseline. Repeat in a clean database.           |
| Terraform lock or required replacement | Check other operator sessions and the last state version                          | Stop and inspect. Do not force unlock an active operation or destroy the stack.                      |

## 12. Roll back and recover

Before every release record the last **known working** digest as ROLLBACK_DIGEST in the protected environment. Retain that ECR image and its configuration. Confirm current task settings, data format and expanded schema still support it. Select rollback with that digest, review and verify both services. The script never rolls back schema or invokes migration on rollback. Initial launch has no known working predecessor. If first launch fails, stop traffic and correct the problem in a new reviewed candidate.

A data incident requires a separate recovery decision. Stop side effects, preserve logs, restore RDS into an isolated environment and reconcile custody, payments, evidence and pending deliveries before approved cutover. Never automatically replay external payments. Keep the previous database isolated. Record measured loss, restore time, approver and follow-up. Verify the 24-hour loss ceiling. RTO remains deferred.

## Scope still requiring a release review

- This starter provisions private media storage. Application upload grants, malware scanning, device integration, SMS, optional WhatsApp, maps, production push and first-admin business controls belong to implementation tasks. Explicitly configure their scoped runtime roles and credentials before activation.
- The reference model describes a media replica in Ireland. This starter keeps replication inactive until OP-05 authorizes the transfer. Review region, keys and retention, provision a separate versioned destination and replication role, verify an encrypted test object's replica and check recovery. RDS has 14-day in-region backups. No cross-region database recovery or Object Lock is claimed.
- The starter includes six operational alarms and a budget. Add and test launch-specific response latency, worker backlog, failed backup, RDS connections and application failure alarms. Configure approved S3 lifecycle and privacy limits before customer data. Confirm every alarm actually reaches an operator.
- Review Docker image digests, AWS provider plans, account costs and region availability at release. Keep Terraform plans, local bootstrap state and Redis token encrypted and out of Git. Clear the operator shell after use.

## Operator references

[AWS ECS deployment circuit breaker](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/deployment-circuit-breaker.html) · [ECS secret injection](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/secrets-envvar-secrets-manager.html) · [RDS PostgreSQL TLS](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/PostgreSQL.Concepts.General.SSL.html) · [ACM DNS verification](https://docs.aws.amazon.com/acm/latest/userguide/dns-validation.html) · [ECR scanning](https://docs.aws.amazon.com/AmazonECR/latest/userguide/image-scanning-basic.html) · [GitHub OIDC](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-aws) · [Terraform S3 backend](https://developer.hashicorp.com/terraform/language/backend/s3)
