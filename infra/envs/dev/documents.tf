module "documents_bucket" {
  source = "../../modules/documents_bucket"

  name_prefix = local.name_prefix
  kms_key_arn = local.central_cmk_arn

  # Local SPA origins. apps/web may run on Vite's default (5173) or the
  # monorepo concurrent-dev port (3001) depending on how the developer
  # starts it — allow both.
  cors_allowed_origins = [
    "http://localhost:3001",
    "http://localhost:5173",
  ]
}
