import type { DBCluster } from '@aws-sdk/client-rds'
import { describe, expect, it } from 'vitest'
import { checkProvenance } from './provenanceGate.js'

function cluster(overrides: Partial<DBCluster> = {}): DBCluster {
  return {
    DBClusterIdentifier: 'quiver-sanitize-20261028-abcd1234',
    CloneGroupId: 'group-1',
    DeletionProtection: false,
    TagList: [
      { Key: 'quiver:sanitize-clone', Value: 'true' },
      { Key: 'quiver:run-id', Value: '20261028-abcd1234' },
    ],
    DBClusterMembers: [{ DBInstanceIdentifier: 'quiver-sanitize-20261028-abcd1234-1' }],
    Endpoint: 'clone.example.rds.amazonaws.com',
    ...overrides,
  }
}

describe('provenance gate', () => {
  it('returns the endpoint when every check holds and fails closed otherwise', () => {
    const ok = checkProvenance({ cluster: cluster(), runId: '20261028-abcd1234' })
    expect(ok.instanceId).toBe('quiver-sanitize-20261028-abcd1234-1')
    expect(() =>
      checkProvenance({
        cluster: cluster({ DBClusterIdentifier: 'quiver-prod-aurora' }),
        runId: '20261028-abcd1234',
      }),
    ).toThrow(/identifier/)
    expect(() =>
      checkProvenance({
        cluster: cluster({
          TagList: [
            { Key: 'quiver:sanitize-clone', Value: 'true' },
            { Key: 'quiver:run-id', Value: 'other' },
          ],
        }),
        runId: '20261028-abcd1234',
      }),
    ).toThrow(/quiver:run-id/)
  })
})
