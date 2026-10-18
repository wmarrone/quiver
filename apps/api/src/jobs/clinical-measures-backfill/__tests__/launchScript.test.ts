import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

describe('clinical measures backfill launch script', () => {
  const root = join(__dirname, '../../../../../../')
  const script = readFileSync(
    join(root, 'scripts/cd/run-clinical-measures-backfill-task.sh'),
    'utf8',
  )
  const runSource = readFileSync(join(__dirname, '../run.ts'), 'utf8')

  it('pins private subnets and a disabled public IP and does not register a task', () => {
    expect(script).toContain('assignPublicIp')
    expect(script).toContain('DISABLED')
    expect(script).not.toContain('ENABLED')
    expect(script).toContain('private_subnet_ids')
    expect(script).toContain('task_security_group_id')
    expect(script).not.toContain('register-task-definition')
    expect(script).not.toContain('terraform apply')
    expect(script).not.toMatch(/subnet-[0-9a-f]/)
    expect(script).toContain('--org')
    expect(script).toContain('CLINICAL_MEASURES_BACKFILL_DRY_RUN')
    expect(script).toContain('${CLINICAL_MEASURES_BACKFILL_DRY_RUN:-true}')
    expect(script).toContain('CLINICAL_MEASURES_BACKFILL_OPERATOR')
    expect(script).toContain('QUIVER_COMMIT_SHA')
    expect(script).toContain('CLINICAL_MEASURES_BACKFILL_MARK_GO_URL')
    expect(script).toContain('quiver-${ENV_NAME}-api-clinical-measures-backfill')
    expect(script).not.toContain('DB_HOST')
    expect(script).not.toContain('DB_PASSWORD')
    expect(script).not.toContain('DB_USER')
    expect(script).not.toContain('valueFrom')
  })

  it('reuses the harvest task role and keeps secrets out of the run override', () => {
    for (const envName of ['test', 'prod'] as const) {
      const harvest = readFileSync(join(root, `infra/envs/${envName}/cdr_harvest.tf`), 'utf8')
      const iam = readFileSync(join(root, `infra/envs/${envName}/iam_github.tf`), 'utf8')
      const taskStart = harvest.indexOf(
        'resource "aws_ecs_task_definition" "clinical_measures_backfill"',
      )
      const task = harvest.slice(taskStart, harvest.indexOf('tags = {', taskStart))
      expect(task).toContain('task_role_arn            = aws_iam_role.cdr_harvest_task.arn')
      expect(task).toContain('execution_role_arn       = module.ecs_service.execution_role_arn')
      expect(task).toContain(
        'family                   = "${local.name_prefix}-api-clinical-measures-backfill"',
      )
      for (const key of ['DB_HOST', 'DB_PORT', 'DB_USER', 'DB_PASSWORD', 'DB_NAME']) {
        expect(task).toContain(`name = "${key}", valueFrom`)
        expect(task).not.toContain(`name = "${key}", value =`)
      }
      expect(task).not.toContain('DB_PASSWORD", value =')

      const policyStart = iam.indexOf(
        'data "aws_iam_policy_document" "clinical_measures_backfill_run"',
      )
      const policyEnd = iam.indexOf(
        'resource "aws_iam_role_policy" "clinical_measures_backfill_run"',
      )
      const policy = iam.slice(policyStart, policyEnd)
      expect(policy).toContain('sid     = "RunClinicalMeasuresBackfill"')
      expect(policy).toContain('actions = ["ecs:RunTask"]')
      expect(policy).toContain('variable = "ecs:cluster"')
      expect(policy).toContain('sid     = "PassBackfillRoles"')
      expect(policy).toContain('actions = ["iam:PassRole"]')
      expect(policy).toContain('aws_iam_role.cdr_harvest_task.arn')
      expect(policy).toContain('module.ecs_service.execution_role_arn')
      const passRole = policy.slice(policy.indexOf('PassBackfillRoles'))
      expect(passRole).not.toContain('AdministratorAccess')
      expect(passRole).not.toContain('Resource')
      expect(iam).toContain('name   = "ecs-run-clinical-measures-backfill"')
      expect(iam).toContain(
        envName === 'prod'
          ? 'role   = module.iam_deploy_prod_role.role_name'
          : 'role   = module.iam_deploy_test_role.role_name',
      )
    }
  })

  it('checks the operator slug against an active platform admin before the backfill', () => {
    const operatorAt = runSource.indexOf('requireActiveOperator')
    const backfillAt = runSource.indexOf('runClinicalMeasuresBackfill')
    expect(operatorAt).toBeGreaterThan(0)
    expect(backfillAt).toBeGreaterThan(operatorAt)
    expect(runSource).toContain('deactivatedAt: IsNull()')
    expect(runSource).toContain(
      '[clinical-measures-backfill] org=${args.orgSlug} dryRun=${args.dryRun} run=${runSlug}',
    )
    expect(runSource).not.toContain('console.log(process.env')
    expect(runSource).not.toContain('DB_PASSWORD')
  })
})
