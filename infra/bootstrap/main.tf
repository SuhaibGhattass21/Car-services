provider "aws" {
  region              = "eu-central-1"
  allowed_account_ids = [var.account_id]
}
variable "account_id" { type = string }
variable "existing_oidc_arn" {
  type    = string
  default = ""
}
resource "aws_kms_key" "state" {
  enable_key_rotation = true
  description         = "Automotive Terraform state"
  lifecycle { prevent_destroy = true }
}
resource "aws_s3_bucket" "state" {
  bucket = "automotive-tf-${var.account_id}-eu-central-1"
  lifecycle { prevent_destroy = true }
}
resource "aws_s3_bucket_versioning" "state" {
  bucket = aws_s3_bucket.state.id
  versioning_configuration { status = "Enabled" }
}
resource "aws_s3_bucket_public_access_block" "state" {
  bucket                  = aws_s3_bucket.state.id
  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}
resource "aws_s3_bucket_server_side_encryption_configuration" "state" {
  bucket = aws_s3_bucket.state.id
  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm     = "aws:kms"
      kms_master_key_id = aws_kms_key.state.arn
    }
  }
}
resource "aws_iam_openid_connect_provider" "github" {
  count          = var.existing_oidc_arn == "" ? 1 : 0
  url            = "https://token.actions.githubusercontent.com"
  client_id_list = ["sts.amazonaws.com"]
}
output "oidc" { value = var.existing_oidc_arn == "" ? aws_iam_openid_connect_provider.github[0].arn : var.existing_oidc_arn }
output "bucket" { value = aws_s3_bucket.state.id }
output "key" { value = aws_kms_key.state.arn }
