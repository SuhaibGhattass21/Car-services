# Reconciliation of the two supplied AWS files

The deployment plan defines the target. The later as-built record identifies actual failures and discrepancies in a different application. The automotive deployment reuses that infrastructure pattern. No account, hostname, IP, role ARN, credential, provider contract or deployed status carries across.

| Reference observation | Treatment in the automotive backend |
|---|---|
| Earlier EC2 preference vs later Fargate model | Select ECS Fargate, ECR, ALB, ACM, WAF, private RDS and externally managed DNS for the backend. Keep Docker for reproducibility. |
| Previous migration failed and the ALB served 503 | Isolate migration configuration. Load AWS CA bundle, validate exit code, apply grants, verify every runtime dependency, service digest and health. |
| Migration SG missing from GitHub | Terraform emits the dedicated security group in the deployment object. No API SG fallback. |
| Services pinned to zero | Provision at zero intentionally. Deployment sets two API tasks and one worker and verifies both counts. |
| No alert recipient | Require a named address. Confirm subscription and prove actual message delivery. |
| ECR scan permissions missing | Grant image metadata and finding reads scoped to the intended repository. Fail on missing scan or high/critical findings. |
| Bootstrap master credentials | One operator-only task. GitHub cannot pass its execution role. No master secret in API, worker or migration roles. |
| Other product disabled media, messaging, maps and payment features | Automotive requires separate activation checks. Provision a private bucket, retain cash/InstaPay, and leave vendor choices and credentials open. |
| BullMQ requires Redis | Add private authenticated ElastiCache. Use a no-eviction policy and durable PostgreSQL outbox. |
| Conflicting recovery statements | Start with in-region RDS backup and versioned KMS-encrypted evidence. Cross-region copies, retention and Object Lock require a separate reviewed data decision and test. |
| Single NAT, budget and monitoring | Document the egress dependency. Budget is an input. Six basic alarms are scaffolded. Backups, replication, error rates and application-specific alarm tests remain launch work. |
| PostGIS and extra extensions in the reference | Start with standard PostgreSQL coordinates and GeoJSON. Add a spatial extension through a reviewed migration only if chosen district queries justify it. |
| Production only vs separate engineering environments | This root targets one account and production. Run development, test and staging separately. No shared secrets, buckets or database. |

The implementation does not claim that either reference infrastructure or any automotive resources have been validated in AWS. Stage 12 records the actual deployment evidence.
