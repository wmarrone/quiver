import {
  bracketValues,
  deployRolePolicies,
  documentBlock,
  read,
  resourceAddresses,
  sids,
  statementBlocks,
  tfFiles,
} from './tfText.js'

/** Committed inventory of `infra/envs/test`. A new file or resource fails the lock. */
export const EXPECTED_TEST_ENV = {
  files: [
    'acm.tf',
    'aurora.tf',
    'cdr_harvest.tf',
    'cloudfront_web.tf',
    'cognito.tf',
    'dns.tf',
    'document_reaper.tf',
    'documents.tf',
    'ecr.tf',
    'ecs_alb.tf',
    'ecs_service.tf',
    'iam_github.tf',
    'main.tf',
    'marketing_grant_purge.tf',
    'network.tf',
    'observability.tf',
    'outputs.tf',
    'providers.tf',
    'secrets.tf',
    'ses.tf',
    'variables.tf',
    'vcp_precompute.tf',
    'versions.tf',
    'work_queue.tf',
  ],
  resources: [
    'aws_acm_certificate.api',
    'aws_acm_certificate.web',
    'aws_acm_certificate_validation.api',
    'aws_acm_certificate_validation.web',
    'aws_ecs_task_definition.clinical_measures_backfill',
    'aws_iam_role.cdr_harvest_task',
    'aws_iam_role.cdr_harvest_visit_window_scheduler',
    'aws_iam_role_policy.cdr_harvest_task',
    'aws_iam_role_policy.cdr_harvest_visit_window_run_task',
    'aws_iam_role_policy.clinical_measures_backfill_run',
    'aws_iam_role_policy.deny_deployed_release',
    'aws_iam_role_policy.deny_prod_sidecar_signing_key',
    'aws_iam_role_policy.deny_sanitize_clone_tags',
    'aws_route53_record.apex',
    'aws_route53_record.api',
    'aws_route53_record.api_cert_validation',
    'aws_route53_record.app',
    'aws_route53_record.care',
    'aws_route53_record.web_cert_validation',
    'aws_scheduler_schedule.cdr_harvest_visit_window',
    'aws_scheduler_schedule_group.cdr_harvest_visit_window',
  ],
  sids: [
    'RunClinicalMeasuresBackfill',
    'PassBackfillRoles',
    'DenyCloneTagChange',
    'DenyDeployedReleaseWrite',
    'DenyProdSidecarSigningKey',
  ],
  denyActions: [
    'ssm:AddTagsToResource',
    'ssm:DeleteParameter',
    'ssm:DeleteParameters',
    'ssm:LabelParameterVersion',
    'ssm:PutParameter',
    'ssm:RemoveTagsFromResource',
  ],
  denyResources: [
    'arn:aws:ssm:${local.aws_region}:${local.hipaa_account_id}:parameter/quiver-prod-deployed-release',
  ],
  /**
   * `image_digest` occurrences already present for the API service.
   * Every other test-env `.tf` file must stay at zero, so it is absent here.
   */
  imageDigestCounts: {
    'cdr_harvest.tf': 6,
    'document_reaper.tf': 2,
    'ecs_service.tf': 2,
    'marketing_grant_purge.tf': 2,
    'variables.tf': 10,
    'vcp_precompute.tf': 2,
    'work_queue.tf': 2,
  } as Record<string, number>,
  scheduleState: [] as string[],
  sanitizeFamily: [] as string[],
}

/** What `infra/envs/test` contains today. Compared with `EXPECTED_TEST_ENV`. */
export function testEnvLock(): typeof EXPECTED_TEST_ENV {
  const dir = 'infra/envs/test/'
  const files = tfFiles(dir)
  const imageDigestCounts: Record<string, number> = {}
  const scheduleState: string[] = []
  const sanitizeFamily: string[] = []
  for (const file of files) {
    const text = read(dir + file)
    const count = text.split('image_digest').length - 1
    if (count > 0) imageDigestCounts[file] = count
    if (text.includes('schedule_state')) scheduleState.push(file)
    if (text.includes('quiver-sanitize:')) sanitizeFamily.push(file)
  }
  const github = read(dir + 'iam_github.tf')
  const deny = statementBlocks(github).get('DenyDeployedReleaseWrite') ?? ''
  return {
    files,
    resources: files.flatMap((file) => resourceAddresses(read(dir + file))).sort(),
    sids: sids(github),
    denyActions: bracketValues(deny, 'actions').sort(),
    denyResources: bracketValues(deny, 'resources'),
    imageDigestCounts,
    scheduleState,
    sanitizeFamily,
  }
}

/** The prod deploy role's deployed-release grant, and the policies attached to that role. */
export function prodGrant(): {
  actions: string[]
  resources: string[]
  hasWildcard: boolean
  sids: string[]
  rolePolicies: string[]
} {
  const policy = read('infra/envs/prod/iam_github.tf')
  const allow = statementBlocks(policy).get('PutDeployedRelease') ?? ''
  return {
    actions: bracketValues(allow, 'actions'),
    resources: bracketValues(allow, 'resources'),
    hasWildcard: allow.includes('"*"'),
    sids: sids(documentBlock(policy, 'put_deployed_release')),
    rolePolicies: deployRolePolicies('infra/envs/prod/'),
  }
}
