module "observability" {
  source = "../../modules/observability"

  name_prefix     = local.name_prefix
  env             = local.env
  log_kms_key_arn = local.central_cmk_arn

  # Plan default: 90 days for test, 365 for prod.
  log_retention_days = 365

  oncall_email_addresses = var.oncall_email_addresses

  # Alarm sources wired in below from the workload modules. Aurora connection
  # cap mirrors the db.r6g.large default (~1700) plus headroom so the 80%
  # alarm threshold (1600) leaves a real margin before queries start failing
  # — test's 1000 reflects the Serverless v2 0.5–4 ACU envelope.
  alb_arn_suffix             = module.ecs_alb.alb_arn_suffix
  target_group_arn_suffix    = module.ecs_alb.target_group_arn_suffix
  ecs_cluster_name           = module.ecs_service.cluster_name
  ecs_service_name           = module.ecs_service.service_name
  aurora_cluster_identifier  = module.aurora.cluster_id
  aurora_max_connections     = 2000
  enable_log_liveness_alarms = true
}
