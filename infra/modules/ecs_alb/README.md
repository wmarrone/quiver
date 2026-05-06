# modules/ecs_alb

Public Application Load Balancer fronting the ECS API service. HTTP→HTTPS redirect, an HTTPS listener forwarding to a single target group, and a security group with 80/443 open to the world.

## What it builds

- `aws_lb` — internet-facing ALB across the caller-supplied public subnets, idle timeout 60s, `drop_invalid_header_fields = true`, HTTP/2 on
- `aws_lb_target_group` — `target_type = "ip"`, port `var.container_port` (default 3000), HTTP, health check on `/healthz` returning `200`, `deregistration_delay = 30s` to align with the API's 30s SIGTERM grace
- `aws_lb_listener` 80 — permanent redirect to 443
- `aws_lb_listener` 443 — TLS termination with `var.certificate_arn`, default action forwards to the target group
- `aws_security_group` — 80/443 ingress from `0.0.0.0/0` and `::/0`; egress wide-open (the **task SG** in the ecs_service module is what gates ingress on the container port)
- _(optional)_ `aws_s3_bucket` for ALB access logs — KMS-encrypted with the central CMK, public access blocked, versioned, lifecycle expiration. Off by default; flip `enable_access_logs = true` and pass `access_logs_kms_key_arn = central CMK` to turn on.

## Inputs (highlights)

| Variable                      | Default                               | Notes                                                        |
| ----------------------------- | ------------------------------------- | ------------------------------------------------------------ |
| `name_prefix`                 | —                                     | e.g. `quiver-test`                                           |
| `vpc_id`, `public_subnet_ids` | —                                     | Subnets in 2 AZs                                             |
| `certificate_arn`             | —                                     | ACM cert in us-east-2 (composition provisions and validates) |
| `container_port`              | `3000`                                | API listens here                                             |
| `health_check_path`           | `/healthz`                            | Locked by app contract                                       |
| `ssl_policy`                  | `ELBSecurityPolicy-TLS13-1-2-2021-06` | TLS 1.2 floor, 1.3 preferred                                 |
| `idle_timeout_seconds`        | `60`                                  |                                                              |
| `deletion_protection`         | `false`                               | Flip on for prod                                             |
| `enable_access_logs`          | `false`                               | Turn on when audit needs ALB request data                    |
| `access_logs_kms_key_arn`     | `null`                                | Required when enable_access_logs = true                      |

## Outputs

`alb_arn`, `alb_arn_suffix`, `alb_dns_name`, `alb_zone_id`, `alb_security_group_id`, `target_group_arn`, `target_group_arn_suffix`, `https_listener_arn`, `access_logs_bucket_name`.

`alb_arn_suffix` and `target_group_arn_suffix` are the right inputs for the observability module's ALB / target alarms. `alb_dns_name` + `alb_zone_id` feed the composition's Route53 A-alias record for `api.<domain>`.

## Why ACM is in the composition, not here

The plan's hosted zones live in the **Management** account (`183992491952`), and ACM certs live in the **HIPAA-Production** account (`419022575367`). The DNS validation records that ACM needs have to be written into Management's zone. Pushing that cross-account complexity (a second `aws.dns` provider alias) into this module would couple it to a topology choice that's a composition concern. The composition provisions the cert + validation records using its own provider aliases and hands the validated ARN in via `certificate_arn`.

## Conscious omissions (day-2)

- **Access logs on day-1** — off by default; the module supports them but the test env doesn't need a paid-bucket axis until we have a security audit ask.
- **WAFv2 web ACL** — when we know the common attack patterns we want to block, attach a `aws_wafv2_web_acl_association`. Not provisioned here.
- **Listener rules / host-based routing** — single default action forwards everything to the API. Add `aws_lb_listener_rule` resources when we host a second service behind the same ALB.
- **TLS-only ALB at the public edge** — port 80 is intentionally open for the redirect. CloudFront could front the ALB to drop port 80 entirely; not chosen day-1.
- **Connection logs / sticky sessions** — connection logs landed in late 2024 and follow the same access-logs S3 pattern; not enabled. Stickiness isn't needed for the stateless API.
