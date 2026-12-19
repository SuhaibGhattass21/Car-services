#!/usr/bin/env bash
set -euo pipefail
: "${EXPECTED_ACCOUNT:?Use the verified AWS account number}"
export AWS_REGION=eu-central-1 AWS_PAGER=""
[[ $(aws sts get-caller-identity --query Account --output text) = "$EXPECTED_ACCOUNT" ]]
for key in app migrator;do
  name="automotive/prod/$key"
  count=$(aws secretsmanager list-secret-version-ids --secret-id "$name" --include-deprecated --query 'length(Versions || `[]`)' --output text)
  [[ $count =~ ^[0-9]+$ ]] || exit 2
  if [[ $count != 0 ]];then
    echo "$name already initialized. Skipped."
    continue
  fi
  openssl rand -hex 32 | tr -d '\n' | aws secretsmanager put-secret-value --secret-id "$name" --secret-string file:///dev/stdin --query VersionId
done
