# infra/marketing-domains

Terraform for QVR-169: a dedicated AWS account, `arrow-marketing-domains`, where the Domain Daddy agent manages Arrow's marketing and clinic domains. It has no reach into the app domains in AA-HIPAA-Production.

This is not Quiver application infrastructure and holds no PHI, so the `us-east-2` / `us-west-2` lock for HIPAA workloads does not apply. Route 53 Domains is served from `us-east-1`, so everything here is in `us-east-1`.

Accepted exception to the "no IAM users" infra rule: Mark decided on the card (R10) that Domain Daddy uses one IAM user with one access key, with no SSO and no Roles Anywhere. The blast radius is limited by the account boundary and the explicit denies in [`baseline/domain-daddy-policy.json`](./baseline/domain-daddy-policy.json).

## Layout

| Stack                     | Runs against                                                                                | Creates                                                                                            |
| ------------------------- | ------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| [`account/`](./account)   | Management account (`aa-management` profile)                                                | The member account, with IAM access to billing turned on at creation                               |
| [`baseline/`](./baseline) | The new account, by assuming `OrganizationAccountAccessRole` through the management profile | IAM user `domain-daddy` and its policy, the SNS topic and email subscription, the EventBridge rule |

Both use local, gitignored state and gitignored `terraform.tfvars`. Account IDs and emails stay out of the repo and Linear. `baseline` reads the account ID from `account`'s state, so nobody types it twice.

## Build order

1. `aws sso login --profile aa-management`.
2. `cd account`, copy `terraform.tfvars.example` to `terraform.tfvars`, fill in the management account ID and the new account's root email, then `terraform init && terraform plan`, review, `terraform apply`. Account creation is slow to undo (closing an account takes 90 days), so read the plan.
3. By hand, as the new account's root user (root email, password reset): enable MFA. Do not create root access keys. Billing access for IAM users is already on from step 2; confirm it under account settings.
4. Confirm a CloudTrail trail covers the new account in `us-east-1` (the org trail counts if it is multi-region or includes `us-east-1`). If not, add an account trail that logs write management events.
5. `cd ../baseline`, copy `terraform.tfvars.example` to `terraform.tfvars`, set `alert_email`, then `terraform init && terraform plan && terraform apply`.
6. Click the SNS confirmation email.
7. In the console, as admin, create **one** access key for `domain-daddy`. Do not use Terraform, which would write the secret into state. Enter it only in Domain Daddy's masked secret card or the AWS Core plugin fields, with region `us-east-1`. Never paste it in chat, Linear, the repo, or a file.
8. `./verify.sh` from `baseline/`.

## Acceptance checks

| Check                              | How                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| AC1 moves, deletes, IAM denied     | `verify.sh` (simulated against the attached policy)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| AC2 intended work allowed          | `verify.sh`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| AC3 purchase and transfer-in email | Manual. A test registration or transfer in must email Mark within minutes, and a record change must not. If nothing arrives, check the trail (step 4) and the region. Tested live on 2026-11-17: a deliberately failed `transfer-domain` call on an `.invalid` TLD sent the email, and CloudTrail wrote the event name capitalised (`TransferDomain`). The rule lists both capitalisations. `verify.sh` only checks the plumbing: the rule is enabled, the subscription is confirmed, and the org trail is multi-region. A member account cannot see the org trail through the API, so the script checks it from the management account. |
| AC4 no reach into other accounts   | Manual. `sts get-caller-identity` with the key shows only the new account, and no role in AA-HIPAA-Production, the management account, or AA-Standard-App trusts the new account or user.                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| AC5 no console login, one key      | `verify.sh`, plus keeping the key out of chat, Linear, the repo and state                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| AC6 alerts cannot be silenced      | `verify.sh`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |

## Notes

- The inline policy is 1,476 characters without whitespace. IAM caps all inline policies on a user at 2,048. Adding optional denies later may need a customer-managed policy instead.
- The SNS topic is unencrypted because an SNS topic using the AWS-managed key cannot receive EventBridge events. The payload is API metadata only.
- The optional budget tripwire (`<BUDGET_AMOUNT_USD>`) is not built yet. It waits on Mark's amount.
- No SCP. Mark does denied actions with his admin login. He also rotates the key, since the bot cannot touch IAM.
- To change the policy later, edit `baseline/domain-daddy-policy.json`, apply, and re-run `verify.sh`.
