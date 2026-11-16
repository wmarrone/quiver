# The release writer (QVR-146) stores the deployed commit here. This apply
# creates the parameter at `unset`. A later apply does not overwrite a real value.

resource "aws_ssm_parameter" "deployed_release" {
  name  = "quiver-prod-deployed-release"
  type  = "String"
  value = "unset"

  lifecycle {
    ignore_changes = [value]
  }
}
