resource "aws_sns_topic" "ops" { name = "${local.name}-ops" }
resource "aws_sns_topic_subscription" "email" {
  topic_arn = aws_sns_topic.ops.arn
  protocol  = "email"
  endpoint  = var.alert_email
}
resource "aws_budgets_budget" "monthly" {
  name         = local.name
  budget_type  = "COST"
  limit_amount = tostring(var.budget_usd)
  limit_unit   = "USD"
  time_unit    = "MONTHLY"
  dynamic "notification" {
    for_each = [80, 100]
    content {
      comparison_operator        = "GREATER_THAN"
      threshold                  = notification.value
      threshold_type             = "PERCENTAGE"
      notification_type          = "ACTUAL"
      subscriber_email_addresses = [var.alert_email]
    }
  }
}
locals {
  thresholds = {
    unhealthy    = ["AWS/ApplicationELB", "UnHealthyHostCount", "Maximum", 1, "GreaterThanOrEqualToThreshold"]
    serverErrors = ["AWS/ApplicationELB", "HTTPCode_ELB_5XX_Count", "Sum", 5, "GreaterThanOrEqualToThreshold"]
    databaseCPU  = ["AWS/RDS", "CPUUtilization", "Average", 80, "GreaterThanThreshold"]
    disk         = ["AWS/RDS", "FreeStorageSpace", "Minimum", 21474836480, "LessThanThreshold"]
    api          = ["ECS/ContainerInsights", "RunningTaskCount", "Minimum", 2, "LessThanThreshold"]
    worker       = ["ECS/ContainerInsights", "RunningTaskCount", "Minimum", 1, "LessThanThreshold"]
  }
}
resource "aws_cloudwatch_metric_alarm" "ops" {
  for_each            = local.thresholds
  alarm_name          = "${local.name}-${each.key}"
  namespace           = each.value[0]
  metric_name         = each.value[1]
  statistic           = each.value[2]
  threshold           = each.value[3]
  comparison_operator = each.value[4]
  period              = 300
  evaluation_periods  = 2
  treat_missing_data  = each.value[0] == "ECS/ContainerInsights" ? "breaching" : "notBreaching"
  alarm_actions       = [aws_sns_topic.ops.arn]
  ok_actions          = [aws_sns_topic.ops.arn]
  dimensions          = each.value[0] == "AWS/RDS" ? tomap({ DBInstanceIdentifier = aws_db_instance.pg.identifier }) : each.value[0] == "ECS/ContainerInsights" ? tomap({ ClusterName = local.name, ServiceName = "${local.name}-${each.key}" }) : each.key == "unhealthy" ? tomap({ LoadBalancer = aws_lb.api.arn_suffix, TargetGroup = aws_lb_target_group.api.arn_suffix }) : tomap({ LoadBalancer = aws_lb.api.arn_suffix })
}
