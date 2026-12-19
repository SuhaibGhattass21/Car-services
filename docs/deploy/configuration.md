# Runtime configuration and ownership

Run commands from the repository root. The API entrypoint is dist/main.js. The worker uses dist/worker.js and binds port 3001 only on its local interface. The CLI accepts bootstrap, migrate and grants. No configuration file is compiled into the image except the public certificate bundle.

| Variable | Source | Consumer |
|---|---|---|
| APP_ENV | development, test, staging or production | Every entrypoint. Test is the local default from .env.example. |
| PORT | Optional HTTP port, default 3000 | API |
| DB_HOST, DB_PORT, DB_NAME | Loopback or Compose locally. Terraform passes the private RDS hostname, 5432 and automotive in production. | All |
| DB_TLS | false only for local loopback or Compose. true with the RDS CA for production. | All |
| DB_ADMIN_USER, DB_ADMIN_PASSWORD | Local generated password or RDS master. AWS injects only the password key of the managed secret. | Bootstrap only |
| DB_MIGRATOR_PASSWORD | Distinct local secret or automotive/prod/migrator | Bootstrap and one-off migrations/grants |
| DB_APP_PASSWORD | Distinct local secret or automotive/prod/app | Bootstrap, API and worker |
| REDIS_URL | Local non-public Redis or authenticated TLS URL under automotive/prod/redis | API and worker only |
| TF_VAR_redis_token | 64 lowercase hex characters retained in an operator vault. Terraform state also contains it. | Production Terraform only |
| EXPECTED_ACCOUNT | Independent approved AWS account number | Local secret creation script |
| DEPLOY_CONFIG, RELEASE_ROLE | Terraform outputs, protected environment variables | Release workflow |
| ROLLBACK_DIGEST | Previously verified image in the same ECR repository | Protected rollback workflow |

**Before activating integrations** add only the settings required for the approved provider, including sender identity, scoped key references, allowed callback destinations, timeouts, retries, quotas, data residency and redaction. Separate OSM routing, phone OTP, optional WhatsApp, device credentials and push. Use the approved operational payment methods, cash and manually verified InstaPay. No other product's payment provider, email requirement or test users are inherited.

**Database TLS.** The supplied public trust bundle was retrieved from https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem. Check its recorded SHA-256 with `sha256sum -c ops/certs.sha256` from the repository root. Before rotation obtain the current public bundle from AWS, verify the authorities and test a real RDS connection in a private task. Update its checksum, review, rebuild and redeploy. Keep host verification enabled.

**Ownership.** Terraform controls network, encryption, database, cache, secrets containers, execution roles, logs, task templates, initial zero-count services, alerts and the ALB. The release script clones the declared task definitions with an exact image digest. It controls live task revisions and counts. Refresh the repository's DEPLOY_CONFIG after changing Terraform templates. No static AWS credentials or source-product identifiers are needed.
