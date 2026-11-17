# Purchase and transfer-in alerts (QVR-169 R12): CloudTrail -> EventBridge -> SNS email.
# Record changes deliberately do not alert.

# Left unencrypted on purpose. An SNS topic encrypted with the AWS-managed key
# cannot receive EventBridge events. The payload is API-call metadata (domain
# name, caller, time); there is no PHI in this account.
resource "aws_sns_topic" "domain_purchase_alerts" {
  name = "domain-purchase-alerts"
}

# Email subscriptions stay "pending" until Mark clicks the confirmation link.
resource "aws_sns_topic_subscription" "mark_email" {
  topic_arn = aws_sns_topic.domain_purchase_alerts.arn
  protocol  = "email"
  endpoint  = var.alert_email
}

resource "aws_cloudwatch_event_rule" "domain_purchase_and_transfer_in" {
  name        = "domain-purchase-and-transfer-in"
  description = "Email Mark when a domain is registered or transferred in (QVR-169)."
  state       = "ENABLED"

  # Both spellings are listed because the docs disagree about the casing of
  # Route 53 Domains event names. A live test on 2026-11-17 showed CloudTrail
  # writing "TransferDomain" (capitalised), so keep both. Failed attempts carry
  # an errorCode and also alert, which is useful rather than noisy.
  event_pattern = jsonencode({
    source        = ["aws.route53domains"]
    "detail-type" = ["AWS API Call via CloudTrail"]
    detail = {
      eventName = [
        "registerDomain", "RegisterDomain",
        "transferDomain", "TransferDomain",
        "acceptDomainTransferFromAnotherAwsAccount", "AcceptDomainTransferFromAnotherAwsAccount",
      ]
    }
  })
}

resource "aws_cloudwatch_event_target" "to_sns" {
  rule = aws_cloudwatch_event_rule.domain_purchase_and_transfer_in.name
  arn  = aws_sns_topic.domain_purchase_alerts.arn
}

# Only this rule may publish to the topic.
data "aws_iam_policy_document" "topic" {
  statement {
    sid       = "AllowEventBridgeRuleToPublish"
    effect    = "Allow"
    actions   = ["sns:Publish"]
    resources = [aws_sns_topic.domain_purchase_alerts.arn]

    principals {
      type        = "Service"
      identifiers = ["events.amazonaws.com"]
    }

    condition {
      test     = "ArnEquals"
      variable = "aws:SourceArn"
      values   = [aws_cloudwatch_event_rule.domain_purchase_and_transfer_in.arn]
    }
  }
}

resource "aws_sns_topic_policy" "domain_purchase_alerts" {
  arn    = aws_sns_topic.domain_purchase_alerts.arn
  policy = data.aws_iam_policy_document.topic.json
}
