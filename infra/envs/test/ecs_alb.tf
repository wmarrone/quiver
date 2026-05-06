module "ecs_alb" {
  source = "../../modules/ecs_alb"

  name_prefix       = local.name_prefix
  vpc_id            = module.network.vpc_id
  public_subnet_ids = module.network.public_subnet_ids

  # Validated cert from acm.tf so the listener never sees PENDING_VALIDATION.
  certificate_arn = aws_acm_certificate_validation.api.certificate_arn

  container_port    = 3000
  health_check_path = "/healthz"

  # Test only.
  deletion_protection = false

  # Off day-1; flip when audit needs ALB request logs.
  enable_access_logs = false
}
