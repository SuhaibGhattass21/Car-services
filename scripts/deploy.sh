#!/usr/bin/env bash
set -euo pipefail
mode=${1:?publish, bootstrap, deploy or rollback}
: "${DEPLOY_CONFIG:?provide deployment output from Terraform}"
export AWS_REGION=eu-central-1 AWS_PAGER=""
field(){ jq -er "$1" <<<"$DEPLOY_CONFIG"; }
cluster=$(field '.cluster')
repository=$(field '.repository')
host=$(field '.host')
network=$(field '.network|tojson')
account=$(aws sts get-caller-identity --query Account --output text)
[[ "$cluster" = automotive-prod && "$repository" = "$account.dkr.ecr.$AWS_REGION.amazonaws.com/$cluster" && "$host" =~ ^[a-z0-9.-]+$ ]] || exit 2
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
if [[ $mode = publish ]]; then
 tag="${GITHUB_SHA:?}-${GITHUB_RUN_ID:?}-${GITHUB_RUN_ATTEMPT:?}"
 export DOCKER_CONFIG="$work"
 aws ecr get-login-password | docker login --username AWS --password-stdin "${repository%/*}"
 docker build --pull --platform linux/amd64 -t "$repository:$tag" .
 docker push "$repository:$tag"
 digest=$(aws ecr describe-images --repository-name "$cluster" --image-ids imageTag="$tag" --query 'imageDetails[0].imageDigest' --output text)
else
 digest=${IMAGE_DIGEST:?supply reviewed digest}
fi
[[ $digest =~ ^sha256:[a-f0-9]{64}$ ]] || exit 2
aws ecr wait image-scan-complete --repository-name "$cluster" --image-id imageDigest="$digest"
aws ecr describe-image-scan-findings --repository-name "$cluster" --image-id imageDigest="$digest" | jq -e '.imageScanStatus.status=="COMPLETE" and (.imageScanFindings != null) and ((.imageScanFindings.findingSeverityCounts.HIGH//0)+(.imageScanFindings.findingSeverityCounts.CRITICAL//0)==0)' >/dev/null
echo "Scanned $repository@$digest"
if [[ $mode = publish ]]; then
 printf 'Release candidate `%s` for `%s`\n' "$digest" "$GITHUB_SHA"  >> "$GITHUB_STEP_SUMMARY"
 exit 0
fi
register(){
 local family=$1 template
 template=$(field ".templates.$family")
 aws ecs describe-task-definition --task-definition "$template" --query taskDefinition | jq -e --arg i "$repository@$digest" --arg n "$family" '
 if (.containerDefinitions|length)!=1 or .containerDefinitions[0].name!=$n then error("Wrong container") else . end |
 {family,networkMode,executionRoleArn,containerDefinitions,requiresCompatibilities,cpu,memory,volumes} | .containerDefinitions[0].image=$i' > "$work/$family.json"
 aws ecs register-task-definition --cli-input-json "file://$work/$family.json" --query taskDefinition.taskDefinitionArn --output text
}
once(){
 local family=$1 job=$2 definition=$3 task result
 task=$(aws ecs run-task --cluster "$cluster" --launch-type FARGATE --task-definition "$definition" --network-configuration "$network" --overrides "$(jq -cn --arg n "$family" --arg j "$job" '{containerOverrides:[{name:$n,command:["node","dist/database/cli.js",$j]}]}')" | jq -er 'if (.failures|length)>0 then error(.failures[0].reason) else .tasks[0].taskArn end')
 echo "$job task $task"
 aws ecs wait tasks-stopped --cluster "$cluster" --tasks "$task"
 result=$(aws ecs describe-tasks --cluster "$cluster" --tasks "$task")
 jq -e '.tasks[0].containers[0].exitCode==0' <<< "$result" >/dev/null || { jq '.tasks[0]|{stoppedReason,container:.containers[0].reason,exit:.containers[0].exitCode}' <<< "$result"; exit 1; }
}
if [[ $mode = bootstrap ]];then
 [[ -z ${GITHUB_ACTIONS:-} && ${ALLOW_FIRST_BOOTSTRAP:-} = yes ]] || exit 3
 once bootstrap bootstrap "$(register bootstrap)"
 exit 0
fi
[[ $mode = deploy || $mode = rollback ]] || exit 2
if [[ $mode = deploy ]];then
 migration=$(register migrate)
 once migrate migrate "$migration"
 once migrate grants "$migration"
fi
for service in api worker;do
 name="$cluster-$service";count=1
 if [[ $service = api ]];then count=2;fi
 echo "Previous $service definition"
 aws ecs describe-services --cluster "$cluster" --services "$name" --query 'services[0].taskDefinition' --output text
 definition=$(register "$service")
 aws ecs update-service --cluster "$cluster" --service "$name" --task-definition "$definition" --desired-count "$count" --query 'service.taskDefinition'
 aws ecs wait services-stable --cluster "$cluster" --services "$name"
 aws ecs describe-services --cluster "$cluster" --services "$name" | jq -e --arg d "$definition" --argjson count "$count" '.services[0] | .taskDefinition==$d and .runningCount==$count and .deployments[0].rolloutState=="COMPLETED"' >/dev/null
done
curl --fail --silent --show-error --retry 4 --max-time 15 "https://$host/api/v1/health/ready" | jq -e '.ready==true'
curl --fail --silent --show-error --max-time 15 "https://$host/api/v1/catalog/lookups?family=make&limit=1" | jq -e '.items|type=="array"'
