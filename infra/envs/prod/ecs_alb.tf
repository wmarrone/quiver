module "ecs_alb" {
  source = "../../modules/ecs_alb"

  name_prefix       = local.name_prefix
  vpc_id            = module.network.vpc_id
  public_subnet_ids = module.network.public_subnet_ids

  # Validated cert from acm.tf so the listener never sees PENDING_VALIDATION.
  certificate_arn = aws_acm_certificate_validation.api.certificate_arn

  container_port    = 3000
  health_check_path = "/healthz"

  # Prod: block accidental delete. Tear-down requires an explicit
  # `terraform apply -var ...` to flip this back to false first.
  deletion_protection = true

  # Off day-1; flip when audit needs ALB request logs. Same posture as test;
  # if/when access logs are turned on for HIPAA evidence, do it on both envs.
  enable_access_logs = false
}
