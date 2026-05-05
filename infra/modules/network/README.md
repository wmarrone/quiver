# modules/network

Per-env VPC: 2 AZs, public + private subnet pair per AZ, IGW, NAT gateway(s), VPC endpoints, flow logs.

## What it builds

- `aws_vpc` — `/16` by default, DNS hostnames + support on
- `aws_default_security_group` — explicitly empty; AWS's default-allow-intra-SG behaviour is a recurring HIPAA finding
- 4 subnets: `public-<az>` × 2, `private-<az>` × 2 — each a `/20` carved from the VPC `/16`
- `aws_internet_gateway` + a public route table → `0.0.0.0/0`
- 1 or 2 NAT gateways (controlled by `single_nat_gateway`); private route tables route `0.0.0.0/0` through their NAT
- VPC endpoints:
  - **Gateway** (free): S3, DynamoDB
  - **Interface** (paid): Secrets Manager, ECR API, ECR DKR, CloudWatch Logs, STS, KMS, ECS, ECS Agent, ECS Telemetry — overridable via `interface_endpoint_services`
- Flow logs to CloudWatch (KMS-encrypted), 90-day retention, traffic_type `ALL` — disable via `enable_flow_logs = false`

## Inputs (highlights)

| Variable                      | Default        | Notes                                                      |
| ----------------------------- | -------------- | ---------------------------------------------------------- |
| `name_prefix`                 | —              | e.g. `quiver-test`                                         |
| `vpc_cidr`                    | `10.20.0.0/16` | Stay in RFC1918; `/16` recommended for the 4 × `/20` carve |
| `availability_zones`          | —              | Must be exactly 2 (e.g. `["us-east-2a","us-east-2b"]`)     |
| `single_nat_gateway`          | `true`         | `false` for prod (HA egress, ~2× NAT cost)                 |
| `interface_endpoint_services` | 9-item default | Override to add or trim                                    |
| `enable_flow_logs`            | `true`         |                                                            |
| `flow_logs_kms_key_arn`       | `null`         | **Required** when flow logs on; pass the central CMK       |

## Outputs

`vpc_id`, `vpc_cidr`, `public_subnet_ids`, `private_subnet_ids`, `private_route_table_ids`, `vpc_endpoints_security_group_id`, `nat_gateway_ids`, `internet_gateway_id`, `default_security_group_id`, `flow_log_group_name`.

## Cost notes

- Single NAT gateway: ~$33/mo + data
- Per-AZ NAT (prod): ~$66/mo + data
- 9 interface endpoints × 2 AZs: ~$130/mo at $0.01/h each. Worth it for keeping API → AWS traffic off NAT and out of the public internet, but if cost matters more than that posture, trim `interface_endpoint_services`.

## Conscious omissions (day-2)

- IPv6: not enabled. Add when something needs it.
- Transit Gateway / cross-VPC peering: out of scope.
- Network firewall: GuardDuty + flow logs cover detection; AWS Network Firewall is overkill until we have a known threat.
