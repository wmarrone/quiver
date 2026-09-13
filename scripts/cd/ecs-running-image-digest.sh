#!/usr/bin/env bash
# Print the digest (sha256:<64 hex>) of the image currently registered on an
# ECS service's task definition.
#
# Usage:
#   scripts/cd/ecs-running-image-digest.sh <cluster> <service>
#
# Requires: aws CLI v2. Uses AWS_PROFILE / default credential chain.
# Fails closed if the image is tag-only (e.g. :bootstrap) rather than
# digest-pinned — that is the failure mode that rolls live tasks backward.
# Default region is us-east-2 (HIPAA prod). Override with AWS_REGION only if
# you are deliberately targeting another even-region workload.

set -euo pipefail

export AWS_REGION="${AWS_REGION:-us-east-2}"

CLUSTER="${1:?usage: $0 <cluster> <service>}"
SERVICE="${2:?usage: $0 <cluster> <service>}"
PREFIX='[ecs-running-image-digest]'

if ! command -v aws >/dev/null 2>&1; then
  echo "${PREFIX} required command not found: aws" >&2
  exit 1
fi

TD="$(aws ecs describe-services \
  --cluster "${CLUSTER}" \
  --services "${SERVICE}" \
  --query 'services[0].taskDefinition' \
  --output text)"

if [ -z "${TD}" ] || [ "${TD}" = "None" ] || [ "${TD}" = "null" ]; then
  echo "${PREFIX} no task definition for cluster=${CLUSTER} service=${SERVICE}" >&2
  exit 1
fi

IMAGE="$(aws ecs describe-task-definition \
  --task-definition "${TD}" \
  --query 'taskDefinition.containerDefinitions[0].image' \
  --output text)"

if [[ "${IMAGE}" != *@sha256:* ]]; then
  echo "${PREFIX} image is not digest-pinned (would fall back to :bootstrap): ${IMAGE}" >&2
  exit 1
fi

DIGEST="${IMAGE##*@}"
if [[ ! "${DIGEST}" =~ ^sha256:[a-f0-9]{64}$ ]]; then
  echo "${PREFIX} digest failed shape check: ${DIGEST}" >&2
  exit 1
fi

printf '%s\n' "${DIGEST}"
