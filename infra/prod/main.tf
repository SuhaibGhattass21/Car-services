terraform {
  backend "s3" {}
}
provider "aws" {
  region              = "eu-central-1"
  allowed_account_ids = [var.account_id]
}
variable "account_id" { type = string }
variable "oidc_arn" { type = string }
variable "github_repository" { type = string }
variable "hostname" { type = string }
variable "alert_email" { type = string }
variable "budget_usd" { type = number }
variable "allowed_origins" {
  type    = list(string)
  default = []
  validation {
    condition     = alltrue([for o in var.allowed_origins : can(regex("^https://[a-z0-9.-]+(:[0-9]+)?$", o))])
    error_message = "List https origins only, without a path or trailing slash."
  }
}
variable "redis_token" {
  type      = string
  sensitive = true
  validation {
    condition     = can(regex("^[a-f0-9]{64}$", var.redis_token))
    error_message = "Supply a generated 32-byte hex Redis secret."
  }
}
variable "certificate_ready" {
  type    = bool
  default = false
}
data "aws_availability_zones" "zones" { state = "available" }
locals {
  name     = "automotive-prod"
  subnet   = { edge0 = 0, edge1 = 1, app0 = 10, app1 = 11, data0 = 20, data1 = 21 }
  edge     = [for i in [0, 1] : aws_subnet.this["edge${i}"].id]
  app      = [for i in [0, 1] : aws_subnet.this["app${i}"].id]
  data     = [for i in [0, 1] : aws_subnet.this["data${i}"].id]
  services = { api = 2, worker = 1 }
}
resource "aws_vpc" "v" {
  cidr_block           = "10.20.0.0/16"
  enable_dns_support   = true
  enable_dns_hostnames = true
  tags                 = { Name = local.name }
}
resource "aws_subnet" "this" {
  for_each          = local.subnet
  vpc_id            = aws_vpc.v.id
  availability_zone = data.aws_availability_zones.zones.names[each.value % 2]
  cidr_block        = cidrsubnet(aws_vpc.v.cidr_block, 8, each.value)
  tags              = { Name = "${local.name}-${each.key}" }
}
resource "aws_internet_gateway" "ig" { vpc_id = aws_vpc.v.id }
resource "aws_eip" "nat" { domain = "vpc" }
resource "aws_nat_gateway" "nat" {
  allocation_id = aws_eip.nat.id
  subnet_id     = local.edge[0]
  depends_on    = [aws_internet_gateway.ig]
}
resource "aws_route_table" "edge" {
  vpc_id = aws_vpc.v.id
  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.ig.id
  }
}
resource "aws_route_table" "app" {
  vpc_id = aws_vpc.v.id
  route {
    cidr_block     = "0.0.0.0/0"
    nat_gateway_id = aws_nat_gateway.nat.id
  }
}
resource "aws_route_table_association" "subnet" {
  for_each       = { for k, v in local.subnet : k => v if v < 20 }
  subnet_id      = aws_subnet.this[each.key].id
  route_table_id = each.value < 10 ? aws_route_table.edge.id : aws_route_table.app.id
}
resource "aws_security_group" "sg" {
  for_each = toset(["edge", "app", "migrate", "db", "redis"])
  name     = "${local.name}-${each.key}"
  vpc_id   = aws_vpc.v.id
}
resource "aws_vpc_security_group_ingress_rule" "http" {
  for_each          = toset(["80", "443"])
  security_group_id = aws_security_group.sg["edge"].id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "tcp"
  from_port         = tonumber(each.value)
  to_port           = tonumber(each.value)
}
locals {
  links = { api = ["edge", "app", 3000], appdb = ["app", "db", 5432], migdb = ["migrate", "db", 5432], queue = ["app", "redis", 6379] }
}
resource "aws_vpc_security_group_ingress_rule" "private" {
  for_each                     = local.links
  security_group_id            = aws_security_group.sg[each.value[1]].id
  referenced_security_group_id = aws_security_group.sg[each.value[0]].id
  ip_protocol                  = "tcp"
  from_port                    = each.value[2]
  to_port                      = each.value[2]
}
resource "aws_vpc_security_group_egress_rule" "private" {
  for_each                     = local.links
  security_group_id            = aws_security_group.sg[each.value[0]].id
  referenced_security_group_id = aws_security_group.sg[each.value[1]].id
  ip_protocol                  = "tcp"
  from_port                    = each.value[2]
  to_port                      = each.value[2]
}
resource "aws_vpc_security_group_egress_rule" "https" {
  for_each          = toset(["app", "migrate"])
  security_group_id = aws_security_group.sg[each.key].id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "tcp"
  from_port         = 443
  to_port           = 443
}
