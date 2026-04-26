# AWS Infrastructure Summary (HIPAA-First)

## 1. Multi-Account Structure (AWS Organizations)

- **Management (1839...):** Governance, Billing, Root SCPs.
- **Security-Audit (8280...):** Centralized logs, KMS Master Keys.
- **AA-HIPAA-Production (3680...):** PHI Workloads (Even Regions Only).
- **AA-Standard-Workloads (4190...):** Non-PHI apps.

## 2. Governance & Guardrails (SCPs)

- **RegionDenyPolicy:** Applied at Root. Restricts all accounts to:
  - `us-east-1`, `us-east-2`, `us-west-1`, `us-west-2`.
- **HIPAARegionRestriction:** Applied to HIPAA Account.
  - **DENIES:** `us-east-1`, `us-west-1` (Odd Regions).
  - **ALLOWS:** `us-east-2`, `us-west-2` (Even Regions).

## 3. Audit & Security

- **CloudTrail:** Organization-wide trail enabled.
- **Log Storage:** S3 Bucket `aa-central-audit-logs-2026` (Security Account).
- **Encryption:** Customer Managed Key (CMK) in Security Account.
  - ARN: `arn:aws:kms:us-east-2:828078129782:key/fb8d1c16-5cb7-4011-9552-438fc51f0d9b`
  - Auto-rotation: Enabled.
- **Identity:** IAM Identity Center (SSO). Primary user: `aa-mark-admin`.

## 4. Networking Strategy (Planned)

- **HIPAA Stack:** Ohio (`us-east-2`) / Oregon (`us-west-2`).
- **Standard Stack:** N. Virginia (`us-east-1`) / N. California (`us-west-1`).
