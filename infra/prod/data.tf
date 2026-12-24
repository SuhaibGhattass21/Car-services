resource "aws_db_subnet_group" "data" {
  name       = local.name
  subnet_ids = local.data
}
resource "aws_db_instance" "pg" {
  identifier                    = "${local.name}-pg"
  engine                        = "postgres"
  engine_version                = "16"
  instance_class                = "db.t4g.medium"
  allocated_storage             = 100
  max_allocated_storage         = 300
  storage_type                  = "gp3"
  storage_encrypted             = true
  kms_key_id                    = aws_kms_key.data.arn
  parameter_group_name          = aws_db_parameter_group.postgres.name
  master_user_secret_kms_key_id = aws_kms_key.data.arn
  multi_az                      = true
  db_name                       = "automotive"
  username                      = "platform_admin"
  manage_master_user_password   = true
  backup_retention_period       = 14
  publicly_accessible           = false
  db_subnet_group_name          = aws_db_subnet_group.data.name
  vpc_security_group_ids        = [aws_security_group.sg["db"].id]
  deletion_protection           = true
  skip_final_snapshot           = false
  final_snapshot_identifier     = "${local.name}-final"
  copy_tags_to_snapshot         = true
  lifecycle { prevent_destroy = true }
}
resource "aws_elasticache_subnet_group" "data" {
  name       = local.name
  subnet_ids = local.data
}
resource "aws_elasticache_replication_group" "queue" {
  replication_group_id       = "${local.name}-cache"
  description                = "BullMQ delivery queue"
  engine                     = "redis"
  engine_version             = "7.1"
  node_type                  = "cache.t4g.small"
  num_cache_clusters         = 2
  multi_az_enabled           = true
  automatic_failover_enabled = true
  at_rest_encryption_enabled = true
  transit_encryption_enabled = true
  auth_token                 = var.redis_token
  security_group_ids         = [aws_security_group.sg["redis"].id]
  subnet_group_name          = aws_elasticache_subnet_group.data.name
  parameter_group_name       = aws_elasticache_parameter_group.queue.name
  snapshot_retention_limit   = 3
}
resource "aws_elasticache_parameter_group" "queue" {
  name   = "${local.name}-queue"
  family = "redis7"
  parameter {
    name  = "maxmemory-policy"
    value = "noeviction"
  }
}
resource "aws_secretsmanager_secret" "db" {
  kms_key_id              = aws_kms_key.data.arn
  for_each                = toset(["app", "migrator", "redis", "mfa"])
  name                    = "automotive/prod/${each.key}"
  recovery_window_in_days = 14
}
resource "aws_secretsmanager_secret_version" "redis" {
  secret_id     = aws_secretsmanager_secret.db["redis"].id
  secret_string = "rediss://:${var.redis_token}@${aws_elasticache_replication_group.queue.primary_endpoint_address}:6379"
}
resource "aws_kms_key" "media" {
  description         = "Private automotive evidence"
  enable_key_rotation = true
  lifecycle { prevent_destroy = true }
}
resource "aws_s3_bucket" "bucket" {
  for_each = toset(["media", "logs"])
  bucket   = "${local.name}-${each.key}-${var.account_id}"
  lifecycle { prevent_destroy = true }
}
resource "aws_s3_bucket_public_access_block" "bucket" {
  for_each                = aws_s3_bucket.bucket
  bucket                  = each.value.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}
resource "aws_s3_bucket_versioning" "media" {
  bucket = aws_s3_bucket.bucket["media"].id
  versioning_configuration { status = "Enabled" }
}
resource "aws_s3_bucket_server_side_encryption_configuration" "media" {
  bucket = aws_s3_bucket.bucket["media"].id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = aws_kms_key.media.arn
    }
  }
}
resource "aws_s3_bucket_policy" "logs" {
  bucket = aws_s3_bucket.bucket["logs"].id
  policy = jsonencode({ Version = "2012-10-17", Statement = [
    { Effect = "Allow", Principal = { Service = "logdelivery.elasticloadbalancing.amazonaws.com" }, Action = "s3:PutObject", Resource = "${aws_s3_bucket.bucket["logs"].arn}/alb/AWSLogs/${var.account_id}/*" },
    { Effect = "Allow", Principal = { Service = "delivery.logs.amazonaws.com" }, Action = "s3:GetBucketAcl", Resource = aws_s3_bucket.bucket["logs"].arn, Condition = { StringEquals = { "aws:SourceAccount" = var.account_id } } },
    { Effect = "Allow", Principal = { Service = "delivery.logs.amazonaws.com" }, Action = "s3:PutObject", Resource = "${aws_s3_bucket.bucket["logs"].arn}/flow/AWSLogs/${var.account_id}/*", Condition = { StringEquals = { "aws:SourceAccount" = var.account_id, "s3:x-amz-acl" = "bucket-owner-full-control" } } }
  ] })
}
resource "aws_flow_log" "reject" {
  log_destination      = "${aws_s3_bucket.bucket["logs"].arn}/flow/"
  log_destination_type = "s3"
  traffic_type         = "REJECT"
  vpc_id               = aws_vpc.v.id
  depends_on           = [aws_s3_bucket_policy.logs]
}
resource "aws_db_parameter_group" "postgres" {
  name   = "${local.name}-pg16"
  family = "postgres16"
  parameter {
    name         = "rds.force_ssl"
    value        = "1"
    apply_method = "pending-reboot"
  }
}
resource "aws_kms_key" "data" {
  description         = "Automotive database and secrets"
  enable_key_rotation = true
  lifecycle { prevent_destroy = true }
}
resource "aws_iam_role_policy" "decrypt" {
  for_each = local.roles
  role     = aws_iam_role.exec[each.key].id
  name     = "kms-secrets"
  policy   = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Action = "kms:Decrypt", Resource = aws_kms_key.data.arn, Condition = { StringEquals = { "kms:ViaService" = "secretsmanager.eu-central-1.amazonaws.com" } } }] })
}
