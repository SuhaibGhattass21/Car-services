resource "aws_ecr_repository" "app" {
  name                 = local.name
  image_tag_mutability = "IMMUTABLE"
  image_scanning_configuration { scan_on_push = true }
}
resource "aws_ecr_lifecycle_policy" "images" {
  repository = aws_ecr_repository.app.name
  policy     = jsonencode({ rules = [{ rulePriority = 1, description = "Expire untagged layers", selection = { tagStatus = "untagged", countType = "sinceImagePushed", countUnit = "days", countNumber = 14 }, action = { type = "expire" } }] })
}
resource "aws_ecs_cluster" "app" {
  name = local.name
  setting {
    name  = "containerInsights"
    value = "enabled"
  }
}
locals {
  roles      = toset(["api", "worker", "migrate", "bootstrap"])
  exec_trust = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Principal = { Service = "ecs-tasks.amazonaws.com" }, Action = "sts:AssumeRole", Condition = { StringEquals = { "aws:SourceAccount" = var.account_id } } }] })
  secrets = {
    api       = { DB_APP_PASSWORD = aws_secretsmanager_secret.db["app"].arn, REDIS_URL = aws_secretsmanager_secret.db["redis"].arn, MFA_KEY = aws_secretsmanager_secret.db["mfa"].arn }
    worker    = { DB_APP_PASSWORD = aws_secretsmanager_secret.db["app"].arn, REDIS_URL = aws_secretsmanager_secret.db["redis"].arn, MFA_KEY = aws_secretsmanager_secret.db["mfa"].arn }
    migrate   = { DB_MIGRATOR_PASSWORD = aws_secretsmanager_secret.db["migrator"].arn }
    bootstrap = { DB_ADMIN_PASSWORD = "${aws_db_instance.pg.master_user_secret[0].secret_arn}:password::", DB_APP_PASSWORD = aws_secretsmanager_secret.db["app"].arn, DB_MIGRATOR_PASSWORD = aws_secretsmanager_secret.db["migrator"].arn }
  }
  cmds = { api = ["node", "dist/main.js"], worker = ["node", "dist/worker.js"], migrate = ["node", "dist/database/cli.js", "migrate"], bootstrap = ["node", "dist/database/cli.js", "bootstrap"] }
  env  = { APP_ENV = "production", DB_PORT = "5432", DB_HOST = aws_db_instance.pg.address, DB_NAME = "automotive", DB_TLS = "true", PORT = "3000", TRUST_PROXY = "1", ALLOWED_ORIGINS = join(",", var.allowed_origins) }
}
resource "aws_cloudwatch_log_group" "app" {
  for_each          = local.roles
  name              = "/ecs/${local.name}/${each.key}"
  retention_in_days = 30
}
resource "aws_iam_role" "exec" {
  for_each           = local.roles
  name               = "${local.name}-exec-${each.key}"
  assume_role_policy = local.exec_trust
}
resource "aws_iam_role_policy_attachment" "exec" {
  for_each   = local.roles
  role       = aws_iam_role.exec[each.key].name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}
resource "aws_iam_role_policy" "inject" {
  for_each = local.roles
  role     = aws_iam_role.exec[each.key].id
  policy   = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = ["secretsmanager:GetSecretValue"], Resource = [for v in values(local.secrets[each.key]) : trimsuffix(v, ":password::")] }] })
}
resource "aws_ecs_task_definition" "app" {
  for_each                 = local.roles
  family                   = "${local.name}-${each.key}"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = each.key == "worker" ? "256" : "512"
  memory                   = each.key == "worker" ? "512" : "1024"
  execution_role_arn       = aws_iam_role.exec[each.key].arn
  container_definitions = jsonencode([merge({
    name             = each.key, image = "${aws_ecr_repository.app.repository_url}:bootstrap-placeholder", essential = true,
    user             = "1000", readonlyRootFilesystem = true, stopTimeout = 30,
    linuxParameters  = { initProcessEnabled = true, capabilities = { drop = ["ALL"] } },
    command          = local.cmds[each.key],
    environment      = [for k, v in merge(local.env, each.key == "bootstrap" ? { DB_ADMIN_USER = aws_db_instance.pg.username } : {}) : { name = k, value = v }],
    secrets          = [for k, v in local.secrets[each.key] : { name = k, valueFrom = v }],
    logConfiguration = { logDriver = "awslogs", options = { "awslogs-group" = aws_cloudwatch_log_group.app[each.key].name, "awslogs-region" = "eu-central-1", "awslogs-stream-prefix" = "ecs" } },
    portMappings     = each.key == "api" ? [{ containerPort = 3000, protocol = "tcp" }] : []
    }, contains(["api", "worker"], each.key) ? { healthCheck = {
      command = ["CMD", "node", "-e", "fetch('http://127.0.0.1:${each.key == "api" ? "3000/api/v1/health/live" : "3001/ready"}').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"], interval = 30, timeout = 10, retries = 3, startPeriod = 30
  } } : {})])
}
resource "aws_ecs_service" "app" {
  for_each                           = var.certificate_ready ? local.services : {}
  name                               = "${local.name}-${each.key}"
  cluster                            = aws_ecs_cluster.app.id
  task_definition                    = aws_ecs_task_definition.app[each.key].arn
  desired_count                      = 0
  launch_type                        = "FARGATE"
  platform_version                   = "LATEST"
  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }
  network_configuration {
    subnets          = local.app
    security_groups  = [aws_security_group.sg["app"].id]
    assign_public_ip = false
  }
  dynamic "load_balancer" {
    for_each = each.key == "api" ? [1] : []
    content {
      target_group_arn = aws_lb_target_group.api.arn
      container_name   = "api"
      container_port   = 3000
    }
  }
  depends_on = [aws_lb_listener.https, aws_iam_role_policy.inject]
  lifecycle { ignore_changes = [desired_count, task_definition] }
}
resource "aws_iam_role" "deploy" {
  name = "${local.name}-release"
  assume_role_policy = jsonencode({ Version = "2012-10-17", Statement = [{
    Effect    = "Allow", Action = "sts:AssumeRoleWithWebIdentity", Principal = { Federated = var.oidc_arn },
    Condition = { StringEquals = { "token.actions.githubusercontent.com:aud" = "sts.amazonaws.com", "token.actions.githubusercontent.com:sub" = "repo:${var.github_repository}:environment:production" } }
  }] })
}
resource "aws_iam_role_policy" "deploy" {
  role = aws_iam_role.deploy.id
  policy = jsonencode({ Version = "2012-10-17", Statement = [
    { Effect = "Allow", Action = ["ecr:GetAuthorizationToken", "ecs:DescribeTaskDefinition", "ecs:RegisterTaskDefinition"], Resource = "*" },
    { Effect = "Allow", Action = ["ecr:BatchCheckLayerAvailability", "ecr:InitiateLayerUpload", "ecr:UploadLayerPart", "ecr:CompleteLayerUpload", "ecr:PutImage", "ecr:BatchGetImage", "ecr:GetDownloadUrlForLayer", "ecr:DescribeImageScanFindings", "ecr:DescribeImages"], Resource = aws_ecr_repository.app.arn },
    { Effect = "Allow", Action = ["iam:PassRole"], Resource = [for k in ["api", "worker", "migrate"] : aws_iam_role.exec[k].arn], Condition = { StringEquals = { "iam:PassedToService" = "ecs-tasks.amazonaws.com" } } },
    { Effect = "Allow", Action = ["ecs:RunTask"], Resource = "arn:aws:ecs:eu-central-1:${var.account_id}:task-definition/${local.name}-migrate:*", Condition = { ArnEquals = { "ecs:cluster" = aws_ecs_cluster.app.arn } } },
    { Effect = "Allow", Action = ["ecs:DescribeTasks"], Resource = "arn:aws:ecs:eu-central-1:${var.account_id}:task/${local.name}/*" },
    { Effect = "Allow", Action = ["ecs:DescribeServices", "ecs:UpdateService"], Resource = [for k in keys(local.services) : "arn:aws:ecs:eu-central-1:${var.account_id}:service/${local.name}/${local.name}-${k}"] }
  ] })
}
output "release_role" { value = aws_iam_role.deploy.arn }
output "deployment" {
  value = jsonencode({ cluster = local.name, repository = aws_ecr_repository.app.repository_url, host = var.hostname, templates = { for k, d in aws_ecs_task_definition.app : k => d.arn }, network = { awsvpcConfiguration = { subnets = local.app, securityGroups = [aws_security_group.sg["migrate"].id], assignPublicIp = "DISABLED" } } })
}
