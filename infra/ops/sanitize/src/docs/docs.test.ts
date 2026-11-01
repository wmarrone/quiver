import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const root = new URL('../../../../..', import.meta.url)

function read(rel: string): string {
  return readFileSync(new URL(rel, root), 'utf8')
}

const layers = [
  'SG isolation',
  'Secrets Manager Deny',
  'RDS Deny',
  'DescribeDBClusters gate',
  'identity probe',
]

describe('sanitize barrier and consumer docs (QVR-19-AC26, QVR-20-AC15)', () => {
  const pkg = read('infra/ops/sanitize/README.md')
  const consumer = read('docs/dev/sanitized-data.md')
  const runbook = read('docs/sanitized-data-operations.md')

  it('names the five barriers in both docs', () => {
    for (const doc of [pkg, consumer]) {
      expect(doc).toContain('Production Protection Barriers (BH-19-13)')
      expect(doc).toContain('CloneGroupId is not an independent barrier')
      for (const layer of layers) expect(doc).toContain(layer)
    }
  })

  it('names the five variables that start a run', () => {
    for (const name of [
      'SANITIZE_ECS_CLUSTER',
      'SANITIZE_TASK_DEFINITION',
      'SANITIZE_SUBNETS',
      'SANITIZE_SECURITY_GROUPS',
      'SANITIZE_OPERATOR_ARN',
    ]) {
      expect(runbook).toContain(name)
    }
  })

  it('states acceptable use and the two login paths', () => {
    expect(consumer).toContain('not re-shared')
    expect(consumer).toContain('deleted when the purpose ends')
    expect(consumer).toContain('--dev-operator')
    expect(consumer).toContain('impersonation')
    expect(consumer).toContain('classification-map.yaml')
  })
})
