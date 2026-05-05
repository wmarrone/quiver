# modules/security_baseline

Optional per-account opt-ins for **GuardDuty** and **Security Hub**. Default behaviour: do nothing (both toggles off). The preferred posture is org-level delegation, in which case this module never needs to be invoked.

## Decision tree — should I enable these here?

For each of GuardDuty and Security Hub, in order:

1. **Has the org delegated admin to `AA-Security-Audit` (`828078129782`) and turned on member auto-enrollment?**
   - Yes → leave the toggle off here. The member account already participates; enabling locally creates duplicate state and conflicts.
   - No → continue.
2. **Are you OK with this account being a standalone (un-aggregated) GuardDuty/Security Hub install?**
   - Yes → set the toggle on. Findings stay local to this account.
   - No → fix the org-level delegation first; that's the real solution.

Today (2026-05-05) the org delegation status hasn't been confirmed in writing. This module exists so we can flip it on per-account if delegation turns out to be missing, without rewriting Terraform.

## What CloudTrail / Config / Macie / IAM Access Analyzer?

- **CloudTrail** — already org-managed. The org trail (`AA-Org-Trail` per the workspace rule) writes to `aa-central-audit-logs-2026` in `AA-Security-Audit`. Per-account `aws_cloudtrail` resources would duplicate the audit stream and double the bill. Don't add one.
- **AWS Config** — should be org-managed too. If we ever need it per-account here, that's a separate module (Config recorders are a meaningful blast radius and want their own design pass).
- **Macie** — out of scope day-1 (we don't have S3 buckets full of PHI to classify yet).
- **IAM Access Analyzer** — also out of scope day-1; revisit when we have IAM resources to audit.

## What it builds (when toggles flipped)

| Toggle                      | Resource                                                                                                                       |
| --------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| `enable_guardduty = true`   | `aws_guardduty_detector` with FIFTEEN_MINUTES publishing, S3 data events on, EKS audit logs off, malware protection on for EBS |
| `enable_securityhub = true` | `aws_securityhub_account` with default standards (CIS + AWS Foundational Security Best Practices) on                           |

## Inputs

See `variables.tf` — every variable has a description.

## Outputs

`guardduty_detector_id`, `securityhub_arn` (both null when their toggle is off).

## Conscious omissions

- No `aws_guardduty_organization_*` resources — those belong in the Management or AA-Security-Audit account, not in a workload account composition.
- No Security Hub finding aggregation — same reasoning; aggregation is set up in the delegated admin account.
