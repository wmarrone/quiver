import { describe, expect, it } from 'vitest'
import { read, sanitizeDir, statementBlocks } from '../testSetup/tfText.js'

// QVR-121 B6. Five runtime roles, and every explicit Deny survives the consolidation.
// The CI roles live in iam_ci_release.tf and iam_ci_build.tf. They are not part of this five.
const files = ['iam.tf', 'iam_operator.tf', 'iam_reaper.tf', 'reaper.tf', 'cluster.tf'] as const

const DENIES: Record<string, string[]> = {
  'iam.tf': ['DenyProdTestSecrets', 'DenyProdTestRds', 'DenyIamDbAuth', 'DenyStartTask'],
  'iam_operator.tf': ['DenyPackWrites', 'DenyAllClusters'],
}

describe('sanitize roles (QVR-121 B6)', () => {
  it('keeps the five roles: job, execution, scheduler, operator, reaper task', () => {
    const roles = files.flatMap((file) =>
      [...read(sanitizeDir + file).matchAll(/resource "aws_iam_role" "(\w+)"/g)].map((m) => m[1]),
    )
    expect(roles.sort()).toEqual(['execution', 'job', 'operator', 'reaper', 'reaper_task'])
  })

  it.each(Object.entries(DENIES))('%s keeps every explicit Deny', (file, sids) => {
    const blocks = statementBlocks(read(sanitizeDir + file))
    for (const sid of sids) {
      expect(blocks.get(sid), sid).toMatch(/effect\s*=\s*"Deny"/)
    }
  })

  it('gives the scheduler role only ecs:RunTask and iam:PassRole, plus the shared audit Deny', () => {
    const text = read(sanitizeDir + 'reaper.tf')
    expect([...statementBlocks(text).keys()].sort()).toEqual(['PassTaskRoles', 'RunReapTask'])
    expect(statementBlocks(text).get('RunReapTask')).toContain('"ecs:RunTask"')
    expect(statementBlocks(text).get('PassTaskRoles')).toContain('"iam:PassRole"')
    expect(text).toContain('deny_audit_log_mutation')
  })

  it('includes the audit log Deny in all five roles', () => {
    const includes = files
      .map((file) => read(sanitizeDir + file).match(/deny_audit_log_mutation\.json/g)?.length ?? 0)
      .reduce((a, b) => a + b, 0)
    expect(includes).toBe(5)
  })
})
