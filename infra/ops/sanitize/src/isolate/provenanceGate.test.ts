import type { DBCluster, DBInstance } from '@aws-sdk/client-rds'
import { describe, expect, it } from 'vitest'
import { checkProvenance, type ProvenanceInput } from './provenanceGate.js'

const instance: DBInstance = {
  PubliclyAccessible: false,
  PerformanceInsightsEnabled: false,
  MonitoringInterval: 0,
  DBParameterGroups: [{ DBParameterGroupName: 'quiver-sanitize-instance' }],
}

function cluster(overrides: Partial<DBCluster> = {}): DBCluster {
  return {
    DBClusterIdentifier: 'quiver-sanitize-20261028-abcd1234',
    CloneGroupId: 'group-1',
    DeletionProtection: false,
    BackupRetentionPeriod: 1,
    CopyTagsToSnapshot: false,
    VpcSecurityGroups: [{ VpcSecurityGroupId: 'sg-1' }],
    EnabledCloudwatchLogsExports: [],
    KmsKeyId: 'source-key',
    DBClusterParameterGroup: 'quiver-sanitize-cluster',
    TagList: [
      { Key: 'quiver:sanitize-clone', Value: 'true' },
      { Key: 'quiver:run-id', Value: '20261028-abcd1234' },
      { Key: 'quiver:ttl', Value: '2026-10-28T12:30:00Z' },
    ],
    DBClusterMembers: [{ DBInstanceIdentifier: 'quiver-sanitize-20261028-abcd1234-1' }],
    Endpoint: 'clone.example.rds.amazonaws.com',
    ...overrides,
  }
}

function gate(overrides: Partial<DBCluster> = {}, runId = '20261028-abcd1234'): ProvenanceInput {
  return {
    cluster: cluster(overrides),
    instance,
    runId,
    securityGroupId: 'sg-1',
    sourceKmsKeyId: 'source-key',
  }
}

describe('provenance gate', () => {
  it('returns the endpoint when every check holds and fails closed otherwise', () => {
    const ok = checkProvenance(gate())
    expect(ok.instanceId).toBe('quiver-sanitize-20261028-abcd1234-1')
    expect(() => checkProvenance(gate({ DBClusterIdentifier: 'quiver-prod-aurora' }))).toThrow(
      /identifier/,
    )
    expect(() =>
      checkProvenance(
        gate({
          TagList: [
            { Key: 'quiver:sanitize-clone', Value: 'true' },
            { Key: 'quiver:run-id', Value: 'other' },
          ],
        }),
      ),
    ).toThrow(/quiver:run-id/)
  })

  it('fails closed when the short-lived shape does not match', () => {
    const shaped = cluster({
      BackupRetentionPeriod: 1,
      CopyTagsToSnapshot: false,
      VpcSecurityGroups: [{ VpcSecurityGroupId: 'sg-1' }],
      EnabledCloudwatchLogsExports: [],
      DBClusterParameterGroup: 'quiver-sanitize-cluster',
      TagList: [
        { Key: 'quiver:sanitize-clone', Value: 'true' },
        { Key: 'quiver:run-id', Value: '20261028-abcd1234' },
        { Key: 'quiver:ttl', Value: '2026-10-28T12:30:00Z' },
      ],
    })
    const open = (body: DBCluster, row: DBInstance = instance) =>
      checkProvenance({ ...gate(), cluster: body, instance: row })
    expect(open(shaped).endpoint).toContain('clone.example')
    expect(() => open({ ...shaped, BackupRetentionPeriod: 7 })).toThrow(/retention/)
    expect(() =>
      open({
        ...shaped,
        TagList: [...(shaped.TagList ?? []), { Key: 'source-tag', Value: 'copied' }],
      }),
    ).toThrow(/tag set/)
    expect(() => open({ ...shaped, CopyTagsToSnapshot: true })).toThrow(/snapshots/)
    expect(() =>
      open({ ...shaped, VpcSecurityGroups: [{ VpcSecurityGroupId: 'sg-other' }] }),
    ).toThrow(/security group/)
    expect(() => open({ ...shaped, EnabledCloudwatchLogsExports: ['audit'] })).toThrow(
      /export logs/,
    )
    expect(() => open({ ...shaped, ActivityStreamStatus: 'started' })).toThrow(/activity stream/)
    expect(() => open({ ...shaped, KmsKeyId: 'other-key' })).toThrow(/source/)
    expect(() => open({ ...shaped, DBClusterParameterGroup: 'quiver-prod-aurora' })).toThrow(
      /parameter group/,
    )
    expect(() => open(shaped, { ...instance, PubliclyAccessible: true })).toThrow(/public/)
    expect(() => open(shaped, { ...instance, PerformanceInsightsEnabled: true })).toThrow(
      /insights/,
    )
    expect(() => open(shaped, { ...instance, MonitoringInterval: 60 })).toThrow(/monitoring/)
    expect(() =>
      open(shaped, {
        ...instance,
        DBParameterGroups: [{ DBParameterGroupName: 'quiver-prod-aurora' }],
      }),
    ).toThrow(/instance parameter group/)
  })
})
