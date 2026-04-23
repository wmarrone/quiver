---
name: aws-github-cicd-infra
overview: Design a HIPAA-aware AWS and GitHub deployment architecture for API, React client, Bedrock/integration workloads, and a trunk-based CI/CD pipeline with rolling zero-downtime deployments and N-1 database compatibility.
todos:
  - id: decide-aws-topology
    content: Finalize day-1 AWS topology for web, API, DB, Cognito, integration services, and Bedrock boundaries.
    status: pending
  - id: define-terraform-layout
    content: Define Terraform module boundaries, environment overlays, and state/locking model.
    status: pending
  - id: design-github-pipelines
    content: Design PR, master, and release-tag GitHub Actions with OIDC auth and deployment gates.
    status: pending
  - id: enforce-n-minus-1
    content: Define and document N-1 database compatibility checks and migration rollout rules.
    status: pending
  - id: document-hipaa-controls
    content: Map HIPAA/HITRUST-relevant controls to AWS services, logging, IAM, and operational runbooks.
    status: pending
isProject: false
---

# AWS/GitHub Infrastructure + CI/CD Plan (HIPAA, Trunk-Based)

## Source Context and Constraints
- Baseline architecture and stack come from [system-architecture.md](/Users/mark/Desktop/HeronEQ/planning/context/system-architecture.md) (TypeScript monorepo, Express API, Aurora MySQL, Cognito, AWS Bedrock, Fargate-leaning).
- Business/system substrate context comes from [substrates.md](/Users/mark/Desktop/HeronEQ/planning/context/substrates.md), especially external integrations and PHI-heavy workflows.
- Existing auth/domain direction is in [01_principals_and_auth_plan_c6d09f92.plan.md](/Users/mark/Desktop/HeronEQ/.cursor/plans/01_principals_and_auth_plan_c6d09f92.plan.md).
- Prototype content under `Software/` remains out of scope.

## Deployment Strategy Decision (Locked)
- **Day-1 production strategy:** rolling ECS/Fargate deployment with strict health gates and no-downtime settings.
- **Branch/release model:** trunk-based on `master` with release tags for production promotion.
- **Blue/green path:** not required on day 1; design infra/pipeline so blue/green can be introduced later with minimal refactor (CodeDeploy + dual target groups).
- **Compute platform default:** ECS on Fargate for the main app/runtime path to align with inherited HITRUST-oriented managed controls.
- **Compute exception path:** Elastic Beanstalk is allowed for dedicated high-volume import/export workloads when a design review shows a clear performance or cost advantage.

## Target AWS Runtime Architecture

```mermaid
flowchart LR
  user[EndUsers] --> cf[CloudFront]
  cf --> s3[S3StaticWeb]
  cf --> alb[ALB]
  alb --> ecs[ECSFargateAPIService]
  ecs --> aurora[AuroraMySQLMultiAZ]
  ecs --> cognito[CognitoUserPoolAndIdPs]
  ecs --> bedrock[AWSBedrock]
  ecs --> s3data[S3IntegrationData]
  ecs --> sqs[SQSQueues]
  sqs --> workers[ECSWorkersOrLambdaJobs]
  ecs --> cw[CloudWatchXRay]
```

### Core components
- **Client app:** Vite React build served via S3 + CloudFront, TLS via ACM, optional WAF on CloudFront.
- **API:** Express container on ECS Fargate in private subnets; ALB in public subnets; minimum 2 tasks across AZs.
- **Dedicated data-heavy jobs (optional):** Elastic Beanstalk worker/web tiers may be used for targeted import/export workloads where machine profile, throughput tuning, or transfer economics are better than Fargate.
- **DB:** Aurora MySQL cluster (Multi-AZ, encrypted with KMS, automated backups + PITR).
- **Identity:** Cognito user pool + federated IdPs (Google Workspace + Microsoft Entra) integrated with API onboarding flow.
- **Secrets/config:** AWS Secrets Manager + SSM Parameter Store; no plaintext secrets in GitHub.
- **Integrations:** S3 + SQS + EventBridge for ingestion/sync orchestration; DLQs mandatory for external sync failures.
- **AI:** Bedrock access via least-privilege IAM role per workload; PHI handling policy gates per feature.
- **Observability/security baseline:** CloudWatch Logs/Metrics/Alarms, X-Ray, CloudTrail, GuardDuty, Security Hub, AWS Config.

## HIPAA + 24/7 Operational Controls
- Execute under AWS BAA with HIPAA-eligible services only for PHI paths.
- Encrypt in transit and at rest (ACM TLS, KMS for Aurora/S3/Secrets).
- Enforce private networking for internal services, least-privilege IAM, and environment-scoped roles.
- Define audit event stream for security-sensitive actions (auth domain changes, org/user admin changes, PHI-sensitive data access events).
- Deploy multi-AZ for ALB/ECS/Aurora; add health-check based auto-healing and alarm-driven paging.
- Backup + restore runbooks: Aurora PITR drills, S3 versioning/lifecycle/replication policy as required.

## CI/CD Design (GitHub + Terraform + AWS)

### Workflow model
- **PR pipeline (required checks):** lint, typecheck, unit/integration tests, build, dependency/SAST scans, Terraform fmt/validate/plan (non-prod).
- **`master` pipeline (auto):**
  - Build + scan artifacts.
  - Push API image to ECR (`sha` + `branch` tags).
  - Publish web artifact to S3 (versioned path) and invalidate CloudFront.
  - Deploy non-prod runtime automatically via Terraform + ECS rolling update.
- **Release tag pipeline (e.g. `v*`):**
  - Promote exact immutable artifacts to prod.
  - Run DB migration compatibility checks.
  - Apply Terraform prod changes behind protected GitHub Environment approvals.
  - Deploy ECS with rolling policy (`minimumHealthyPercent=100`, `maximumPercent=200`).

### Deployment safety gates
- Container/image scanning must pass before deploy.
- Migration guard must verify **expand-first** compatibility before app rollout.
- Post-deploy smoke checks + synthetic probes required for pipeline success.
- Automatic rollback on ECS health check failures and alarm breach.

## N-1 Database Compatibility Plan (Required)
- Adopt **expand → migrate/backfill → contract** migration discipline.
- Every release must be compatible with previous app version (N-1) during rolling deployment.
- Prohibit destructive schema changes in same release as code that still reads old schema.
- Use feature flags for read/write path cutovers when schema evolves.
- Add CI rule: migration linter/checklist enforces backward compatibility patterns.

## Terraform Planning Approach (sample embedded scripts)
- Structure by reusable modules plus environment overlays:
  - `modules/network`, `modules/ecs_service`, `modules/aurora`, `modules/cloudfront_web`, `modules/cognito`, `modules/observability`, `modules/security_baseline`.
  - `envs/nonprod` and `envs/prod` with minimal drift.

## Implementation Scaffolding (plan-only, do not create yet)

This section intentionally embeds the initial file scaffold and starter content so implementation can begin quickly later without re-planning.

### Proposed repository scaffold
```text
infra/
  README.md
  modules/
    network/
      main.tf
      variables.tf
      outputs.tf
    ecs_service/
      main.tf
      variables.tf
      outputs.tf
    aurora/
      main.tf
      variables.tf
      outputs.tf
    cloudfront_web/
      main.tf
      variables.tf
      outputs.tf
    cognito/
      main.tf
      variables.tf
      outputs.tf
    security_baseline/
      main.tf
      variables.tf
      outputs.tf
    observability/
      main.tf
      variables.tf
      outputs.tf
  envs/
    nonprod/
      main.tf
      versions.tf
      providers.tf
      backend.hcl
      variables.tf
      terraform.tfvars.example
    prod/
      main.tf
      versions.tf
      providers.tf
      backend.hcl
      variables.tf
      terraform.tfvars.example
.github/
  workflows/
    ci-pr.yml
    deploy-nonprod.yml
    release-prod.yml
    db-compatibility-check.yml
docs/
  runbooks/
    deployment-rollforward-rollback.md
    aurora-restore.md
    incident-response-oncall.md
```

### Terraform starter files (templates)

`infra/envs/nonprod/versions.tf`
```hcl
terraform {
  required_version = ">= 1.7.0"

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 5.0"
    }
  }
}
```

`infra/envs/nonprod/providers.tf`
```hcl
provider "aws" {
  region = var.aws_region

  default_tags {
    tags = {
      project     = "audtastic"
      environment = "nonprod"
      managed_by  = "terraform"
    }
  }
}
```

`infra/envs/nonprod/main.tf` (composition sketch)
```hcl
module "network" {
  source               = "../../modules/network"
  name_prefix          = "audtastic-nonprod"
  vpc_cidr             = var.vpc_cidr
  availability_zones   = var.availability_zones
  private_subnet_cidrs = var.private_subnet_cidrs
  public_subnet_cidrs  = var.public_subnet_cidrs
}

module "aurora" {
  source              = "../../modules/aurora"
  name_prefix         = "audtastic-nonprod"
  vpc_id              = module.network.vpc_id
  private_subnet_ids  = module.network.private_subnet_ids
  db_name             = var.db_name
  master_username     = var.db_master_username
  master_password_arn = var.db_master_password_secret_arn
}

module "ecs_service" {
  source                = "../../modules/ecs_service"
  name_prefix           = "audtastic-nonprod"
  vpc_id                = module.network.vpc_id
  private_subnet_ids    = module.network.private_subnet_ids
  public_subnet_ids     = module.network.public_subnet_ids
  image_uri             = var.api_image_uri
  container_port        = 3000
  desired_count         = 2
  deployment_min_healthy = 100
  deployment_max_percent = 200
}

module "cloudfront_web" {
  source              = "../../modules/cloudfront_web"
  name_prefix         = "audtastic-nonprod"
  web_bucket_name     = var.web_bucket_name
  acm_certificate_arn = var.acm_certificate_arn
}
```

### GitHub Actions scaffolds (templates)

`/.github/workflows/ci-pr.yml`
```yaml
name: ci-pr
on:
  pull_request:
    branches: [master]

jobs:
  validate:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: "20"
          cache: npm
      - run: npm ci
      - run: npm run lint
      - run: npm run typecheck
      - run: npm run test
      - run: npm run build

  terraform-check:
    runs-on: ubuntu-latest
    defaults:
      run:
        working-directory: infra/envs/nonprod
    steps:
      - uses: actions/checkout@v4
      - uses: hashicorp/setup-terraform@v3
      - run: terraform init -backend=false
      - run: terraform fmt -check
      - run: terraform validate
```

`/.github/workflows/deploy-nonprod.yml`
```yaml
name: deploy-nonprod
on:
  push:
    branches: [master]

jobs:
  deploy:
    runs-on: ubuntu-latest
    environment: nonprod
    permissions:
      id-token: write
      contents: read
    steps:
      - uses: actions/checkout@v4
      - uses: aws-actions/configure-aws-credentials@v4
        with:
          role-to-assume: ${{ secrets.AWS_OIDC_ROLE_ARN }}
          aws-region: us-east-1
      - run: npm ci && npm run test && npm run build
      - run: echo "build and push api image to ECR"
      - run: echo "sync web bundle to S3 and invalidate CloudFront"
      - uses: hashicorp/setup-terraform@v3
      - run: terraform -chdir=infra/envs/nonprod init
      - run: terraform -chdir=infra/envs/nonprod apply -auto-approve
```

`/.github/workflows/release-prod.yml`
```yaml
name: release-prod
on:
  push:
    tags:
      - "v*"

jobs:
  release:
    runs-on: ubuntu-latest
    environment: production
    permissions:
      id-token: write
      contents: read
    steps:
      - uses: actions/checkout@v4
      - uses: aws-actions/configure-aws-credentials@v4
        with:
          role-to-assume: ${{ secrets.AWS_OIDC_ROLE_ARN }}
          aws-region: us-east-1
      - run: echo "verify immutable artifact digest from tagged release"
      - run: echo "run DB compatibility gates before deploy"
      - uses: hashicorp/setup-terraform@v3
      - run: terraform -chdir=infra/envs/prod init
      - run: terraform -chdir=infra/envs/prod apply -auto-approve
      - run: echo "run post-deploy smoke checks"
```

`/.github/workflows/db-compatibility-check.yml`
```yaml
name: db-compatibility-check
on:
  pull_request:
    branches: [master]

jobs:
  nminus1-check:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - run: echo "validate migration scripts follow expand/migrate/contract"
      - run: echo "reject destructive contract-phase operations in same release"
```

### GitHub environment and protection checklist
- Create GitHub environments: `nonprod`, `production`.
- Require reviewers for `production` environment deployments.
- Enforce branch protections on `master`: required checks from `ci-pr`, linear history, no direct force pushes.
- Restrict release tags to trusted maintainers and signed tags (if feasible).
- Use AWS OIDC federation (no long-lived AWS keys in GitHub secrets).

### Release checklist (copy-ready)
- Tag release (`vX.Y.Z`) from audited `master` commit.
- Verify CI is green and vulnerability threshold policy passes.
- Confirm migration category is `expand` or `migrate/backfill` for this release.
- Deploy application and monitor health (ALB, ECS, DB metrics).
- Run smoke tests on critical auth and API workflows.
- Record deploy metadata (tag, image digest, migration IDs, approver) in release notes.

### Sample Terraform sketch: ECS service rolling/no-downtime
```hcl
resource "aws_ecs_service" "api" {
  name            = "audtastic-api"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.api.arn
  desired_count   = 2
  launch_type     = "FARGATE"

  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200
  health_check_grace_period_seconds  = 60

  network_configuration {
    subnets          = var.private_subnet_ids
    security_groups  = [aws_security_group.api.id]
    assign_public_ip = false
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.api.arn
    container_name   = "api"
    container_port   = 3000
  }
}
```

### Sample Terraform sketch: secure web hosting
```hcl
resource "aws_s3_bucket" "web" {
  bucket = var.web_bucket_name
}

resource "aws_cloudfront_distribution" "web" {
  enabled             = true
  default_root_object = "index.html"

  origin {
    domain_name = aws_s3_bucket.web.bucket_regional_domain_name
    origin_id   = "web-s3-origin"
  }

  default_cache_behavior {
    target_origin_id       = "web-s3-origin"
    viewer_protocol_policy = "redirect-to-https"
    allowed_methods        = ["GET", "HEAD", "OPTIONS"]
    cached_methods         = ["GET", "HEAD"]
  }
}
```

### Sample GitHub Actions skeleton (conceptual)
```yaml
name: deploy-nonprod
on:
  push:
    branches: [master]
jobs:
  deploy:
    runs-on: ubuntu-latest
    permissions:
      id-token: write
      contents: read
    steps:
      - uses: actions/checkout@v4
      - uses: aws-actions/configure-aws-credentials@v4
        with:
          role-to-assume: ${{ secrets.AWS_OIDC_ROLE_ARN }}
          aws-region: us-east-1
      - run: npm ci && npm run test && npm run build
      - run: docker build -t $ECR_IMAGE:$GITHUB_SHA .
      - run: terraform -chdir=infra/envs/nonprod init && terraform -chdir=infra/envs/nonprod apply -auto-approve
```

## Repository/Doc Updates to Plan Next
- Add an ADR or architecture addendum for:
  - trunk-based `master` + release tags model,
  - day-1 rolling strategy and day-2 blue/green migration path,
  - N-1 database compatibility policy and migration release contract,
  - Fargate-as-default and Beanstalk-exception criteria for dedicated data transfer workloads.
- Update [system-architecture.md](/Users/mark/Desktop/HeronEQ/planning/context/system-architecture.md) with deployment/cicd policy references so future feature plans inherit these defaults.

## Implementation Sequence (when coding starts)
1. Create `infra/` Terraform skeleton and remote state strategy (S3 + DynamoDB lock table).
2. Implement foundational AWS modules (network, IAM/OIDC, ECR, ECS, Aurora, CloudFront/S3, observability).
3. Wire GitHub Actions OIDC trust and env-specific deploy workflows.
4. Add migration compatibility guardrails in CI and release checklist.
5. Add non-prod auto-deploy on `master`; validate health-based rollback.
6. Add release-tag prod deployment with approvals and smoke tests.
7. Finalize runbooks: incident response, rollback, restore, and key rotation.

## Notes for Build Day
- Treat all templates above as initial scaffolds and keep naming consistent with monorepo conventions.
- Prefer minimal first implementation: nonprod first, then prod once smoke tests and rollback are validated.
- Do not merge destructive migration contracts until at least one stable release has run on expanded schema.

## Risks and Mitigations
- **Rolling deploy + incompatible migrations:** mitigate with enforced expand/contract policy and migration checks.
- **PHI leakage in logs/prompts:** mitigate with logging redaction policy + Bedrock prompt governance.
- **Cost drift from integration throughput:** mitigate with explicit data-path design and CloudWatch cost alarms.
- **Future blue/green adoption friction:** mitigate by standardizing ALB target groups and immutable artifact promotion now.