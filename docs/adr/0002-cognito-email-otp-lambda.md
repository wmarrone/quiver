# ADR-0002 — Cognito email OTP runs on Lambda, not Fargate

**Status:** Accepted  
**Date:** 2026-08-20  
**Deciders:** mark.gidman@aa

## Context

The house default for API compute is a long-lived Express service on ECS on Fargate. [`planning/context/system-architecture.md`](../../planning/context/system-architecture.md) line 207 states that explicitly, and [`docs/adr/README.md`](README.md) requires an ADR for any other model on a core workload. That default exists so HITRUST-oriented operations stay on one packaging story: no cluster node OS, one container image, one rolling deploy.

Staff email OTP is a second sign-in path on `cognito_native` auth domains. [`docs/identity-and-auth-architecture.md`](../identity-and-auth-architecture.md) §5.1: `POST /auth/otp/start` and `POST /auth/otp/verify` complete Cognito **custom authentication** (`ALLOW_CUSTOM_AUTH` + `SECRET_HASH`) via [`cognitoOtpAuth.ts`](../../apps/api/src/services/cognito/cognitoOtpAuth.ts). Cognito owns the challenge state machine. The API persists Cognito's ephemeral `Session` in `auth_otp_attempt` (15-minute row TTL) so the browser never holds it.

Two facts force a compute choice that the Fargate default does not cover:

1. **Cognito custom-auth triggers are a Lambda-only AWS surface.** `DefineAuthChallenge`, `CreateAuthChallenge`, and `VerifyAuthChallengeResponse` cannot be an ECS task, a queue consumer, or an HTTP webhook. If we use CUSTOM_AUTH, those hooks are Lambdas.
2. **Login OTP must send mail without putting the API task role on the Cognito → SES challenge path.** The ECS task already has `ses:SendEmail` / `ses:SendRawEmail` for workflow and guest mail ([`docs/iam/api-task-role.policy.json`](../iam/api-task-role.policy.json) lines 48–50). Folding sign-in codes onto that same role would couple login mail to every other transactional send the API already does, and would put challenge generation next to PHI-bearing request handling.

Guest / workflow email OTP is a different feature: the API sends it. This ADR is only the Cognito staff-login path.

## Decision

**Cognito email OTP stays on three dedicated Lambdas.** Define, Create, and Verify live in [`packages/cognito-email-otp-lambda`](../../packages/cognito-email-otp-lambda) (`defineAuth.ts`, `createAuth.ts`, `verifyAuth.ts`) and are provisioned by [`infra/modules/cognito/lambda_otp.tf`](../../infra/modules/cognito/lambda_otp.tf). Create generates a six-digit code and sends the themed HTML via SES. One IAM role covers all three; `ses:SendEmail` and `ses:SendRawEmail` are scoped to the SES identity ARN, and logs are scoped to the three log groups — no `Resource: *` ([`infra/modules/cognito/README.md`](../../infra/modules/cognito/README.md), `lambda_otp.tf` lines 22–69).

This is the **named Fargate exception** for this workload. It is also the **R1.5** isolation case in [`docs/dev/engineering-standards.md`](../dev/engineering-standards.md): a tiny auth microservice at the Cognito boundary, justified by an independent isolation and compliance requirement — not by code organization. The main API does not implement challenge crypto, does not send login OTP mail, and does not need Cognito trigger IAM.

**R8.3** is why the role is narrow. **R0.1** / **R0.2** point the same way as the isolation argument: a second Fargate service that the API would have to call so it could then call SES would add a deployable and still leave the Cognito hooks as Lambdas. The cheap design that meets the requirement is the AWS-required hook plus a dedicated SES identity.

The charter's accepted tradeoff register carries the one-line version and links here.

## Conditions this decision must meet

These are what make a Lambda on a Fargate-default platform acceptable rather than a silent stack split.

1. **HIPAA region lock.** The functions and the SES identity MUST run in `us-east-2` or `us-west-2`. `lambda_otp.tf` lines 136–140 refuse apply when SES vars are empty and name the region requirement in the error. **Status: met.**

2. **SES identity is the same region as the user pool** ([`infra/modules/cognito/README.md`](../../infra/modules/cognito/README.md) Email OTP step 1). **Status: met** by the `ses_identity` sibling module wiring.

3. **Least-privilege IAM on the OTP role** (**R8.3**). Logs and SES are resource-scoped; the AWS-managed `AWSLambdaBasicExecutionRole` is not used because it grants `logs:*` on `Resource: *`. **Status: met.**

4. **OTP session stays server-side.** Cognito's `Session` MUST live in `auth_otp_attempt`, not in the browser. **Status: met** — identity §5.1.

5. **SMS stays off.** The pool's MFA story is TOTP-optional; SMS is intentionally not enabled ([`infra/modules/cognito/README.md`](../../infra/modules/cognito/README.md)). This Lambda path is email OTP for custom auth, not SMS MFA. **Status: met.**

6. **Logs are pre-created, KMS-encrypted, and retention-bounded** so Lambda never falls back to auto-created groups, which would bypass both KMS and retention (`lambda_otp.tf` lines 78–97). **Status: met** when env wiring passes `log_kms_key_arn`.

## Consequences

**A second runtime packaging path exists.** The OTP bundle is built by `pnpm build:cognito-otp-lambda` (esbuild; the functions run on `nodejs22.x`) and zipped by Terraform from `packages/cognito-email-otp-lambda/dist`. CI must run that build before `terraform apply` (`deploy-test.yml`, `release-prod.yml`). A Fargate-only mental model will miss a broken OTP deploy.

**Create is the only function that talks to SES.** Timeout 30s / 256 MB; Define and Verify are 10s / 128 MB (`lambda_otp.tf` lines 103–158). Code TTL is `OTP_CODE_TTL_MINUTES = 10`. Those numbers are the operational ceiling: a SES outage or throttle fails the Create trigger, which fails the Cognito challenge, which fails `POST /auth/otp/start`.

**The API task role still sends other mail.** Workflow and guest OTP use the ECS SES grant. Login OTP does not. Two senders, one SES identity module — operators must not "simplify" by routing login codes through `WorkflowEmailService`.

**Cold start is acceptable at current volume.** Email OTP is an optional path on `cognito_native` domains that have `email_otp_login_enabled`. It is not the hosted-UI default and is not guest verification.

**This does not license other Lambdas.** A new function still needs its own ADR if it is a core-workload compute deviation. R1.5 is not a blanket microservice policy.

## Alternatives considered

**Send the login code from the Fargate API.** The API would generate or receive the code and call SES on the task role. Declined because it puts sign-in mail on the same role as workflow/guest mail and still cannot replace the Cognito triggers — CUSTOM_AUTH would either disappear or keep three Lambdas that then call the API. That is a larger security plane, not a smaller one.

**Cognito default mail only (no CUSTOM_AUTH).** The pool already uses `email_sending_account = "COGNITO_DEFAULT"` for Cognito's own messages. That path cannot deliver the themed HTML OTP UX or keep the challenge session off the browser. It becomes the right answer only if we drop custom email OTP as a product.

**SMS MFA.** Explicitly declined at the pool (`mfa_configuration = OPTIONAL` with software tokens only). SMS would add a carrier, a different threat model, and a HIPAA review we are not taking on.

**A Fargate "OTP service" that Cognito cannot call.** Not available. Cognito will not invoke ECS for these hooks. Pretending otherwise is how a fourth deployable appears without removing the Lambdas.

**Do nothing (no named exception).** The functions already exist. Leaving them undocumented is the thing [`docs/adr/README.md`](README.md) and **R0.5** exist to prevent: the next reader files a Fargate-default defect and rediscovers this reasoning.

## Revisit triggers

Reopen this decision when any of these is observably true:

- **Cognito offers a non-Lambda custom-auth hook** that we can run in the existing API task or as a Fargate process type.
- **OTP volume or SES ops cost** forces a different mail path (shared queue, dedicated sending service) and we can move login OTP without widening the API task role.
- **All transactional mail consolidates behind one plane** and we can prove the Cognito challenge boundary does not regress — login codes must not inherit workflow-mail IAM.
- **CUSTOM_AUTH is removed** as a product (hosted UI or federated-only). The Lambdas go with it; the Fargate default is then unexceptional again.

Until then, Lambda at the Cognito trigger boundary is the house answer for staff email OTP.
