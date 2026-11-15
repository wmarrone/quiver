import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

const repoRoot = path.resolve(__dirname, '../../../../../')

type Statement = { Action: string | string[]; Resource: string | string[] }

function actionsOf(statement: Statement): string[] {
  return Array.isArray(statement.Action) ? statement.Action : [statement.Action]
}

describe('document IAM evidence', () => {
  it('QVR-167-AC21 gives the API role version read and keeps version delete on the reaper', () => {
    const api = JSON.parse(
      readFileSync(path.join(repoRoot, 'docs/iam/api-task-role.policy.json'), 'utf8'),
    ) as Statement[]
    const documentObjects = api.find((statement) => actionsOf(statement).includes('s3:GetObject'))
    expect(documentObjects).toBeDefined()
    expect(actionsOf(documentObjects!)).toContain('s3:GetObjectVersion')
    expect(actionsOf(documentObjects!)).not.toContain('s3:DeleteObjectVersion')
    expect(actionsOf(documentObjects!)).not.toContain('s3:ListBucketVersions')

    const reaper = JSON.parse(
      readFileSync(path.join(repoRoot, 'docs/iam/documents-reaper-role.policy.json'), 'utf8'),
    ) as Statement[]
    const reaperActions = reaper.flatMap(actionsOf)
    expect(reaperActions).toContain('s3:ListBucketVersions')
    expect(reaperActions).toContain('s3:DeleteObjectVersion')
    expect(reaperActions.join(' ')).not.toMatch(/kms:/)

    const trust = readFileSync(
      path.join(repoRoot, 'infra/modules/documents_bucket/reaper.tf'),
      'utf8',
    )
    expect(trust).toContain('ecs-tasks.amazonaws.com')
    expect(trust).not.toContain('api-task')
    const task = readFileSync(path.join(repoRoot, 'infra/envs/prod/document_reaper.tf'), 'utf8')
    expect(task).toContain('execution_role_arn     = module.ecs_service.execution_role_arn')
    const readme = readFileSync(path.join(repoRoot, 'docs/iam/README.md'), 'utf8')
    expect(readme).toContain('database secret')
  })
})
