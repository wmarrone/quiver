output "state_bucket_name" {
  description = "Name of the Terraform state S3 bucket. Reference this in each env's backend.hcl."
  value       = aws_s3_bucket.tfstate.id
}

output "state_bucket_arn" {
  description = "ARN of the Terraform state S3 bucket."
  value       = aws_s3_bucket.tfstate.arn
}

output "state_bucket_region" {
  description = "AWS region holding the Terraform state bucket."
  value       = var.aws_region
}

output "state_bucket_kms_key_arn" {
  description = "KMS CMK ARN used to encrypt the state bucket."
  value       = var.central_cmk_arn
}

output "backend_hcl_snippet" {
  description = "Drop-in backend.hcl body for downstream envs (replace <env> with the actual env name)."
  value       = <<-EOT
    bucket       = "${aws_s3_bucket.tfstate.id}"
    key          = "envs/<env>/terraform.tfstate"
    region       = "${var.aws_region}"
    use_lockfile = true
    encrypt      = true
    kms_key_id   = "${var.central_cmk_arn}"
  EOT
}

output "deploy_management_role_arn" {
  description = "ARN of the cross-account role HIPAA-Prod deploy roles assume for Management-side Route53 ops. Pass this as `-var management_assume_role_arn=...` from .github/workflows/deploy-test.yml. Null when no principals are granted assume rights."
  value       = length(aws_iam_role.deploy_management) > 0 ? aws_iam_role.deploy_management[0].arn : null
}
