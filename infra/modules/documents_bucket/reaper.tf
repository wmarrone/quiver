# Dedicated role for the hourly document reaper. Version delete stays off the API task role.
# Trust is the ECS tasks service only. The API task role is not a principal.
data "aws_iam_policy_document" "documents_reaper_assume" {
  statement {
    effect  = "Allow"
    actions = ["sts:AssumeRole"]

    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
  }
}

resource "aws_iam_role" "documents_reaper" {
  name               = "${var.name_prefix}-documents-reaper"
  description        = "Hourly document reaper. List and delete object versions only."
  assume_role_policy = data.aws_iam_policy_document.documents_reaper_assume.json
}

resource "aws_iam_role_policy" "documents_reaper" {
  name = "${var.name_prefix}-documents-reaper"
  role = aws_iam_role.documents_reaper.id

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid      = "ListDocumentVersions"
        Effect   = "Allow"
        Action   = ["s3:ListBucketVersions"]
        Resource = aws_s3_bucket.documents.arn
      },
      {
        Sid      = "DeleteDocumentVersions"
        Effect   = "Allow"
        Action   = ["s3:DeleteObjectVersion"]
        Resource = "${aws_s3_bucket.documents.arn}/*"
      },
    ]
  })
}
