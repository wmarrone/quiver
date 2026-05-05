# Per-account opt-ins for GuardDuty + Security Hub. Both toggles are OFF by
# default because the preferred posture is org-level delegation to
# AA-Security-Audit (828078129782), which auto-enrolls member accounts. See
# the README for the decision tree.

resource "aws_guardduty_detector" "this" {
  count = var.enable_guardduty ? 1 : 0

  enable                       = true
  finding_publishing_frequency = var.guardduty_finding_publishing_frequency

  datasources {
    s3_logs {
      enable = var.enable_guardduty_s3_data_events
    }

    kubernetes {
      audit_logs {
        enable = var.enable_guardduty_kubernetes_audit_logs
      }
    }

    malware_protection {
      scan_ec2_instance_with_findings {
        ebs_volumes {
          enable = true
        }
      }
    }
  }
}

resource "aws_securityhub_account" "this" {
  count = var.enable_securityhub ? 1 : 0

  enable_default_standards = var.securityhub_enable_default_standards
}
