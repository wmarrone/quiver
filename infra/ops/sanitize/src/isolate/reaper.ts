import type { DBCluster, RDSClient } from '@aws-sdk/client-rds'
import { logInfo } from '../log.js'
import { listSanitizeClusters } from './cloneCluster.js'
import { teardownClone } from './teardown.js'

function tagValue(cluster: DBCluster, key: string): string | undefined {
  return cluster.TagList?.find((item) => item.Key === key)?.Value
}

export function isExpiredClone(cluster: DBCluster, now: Date): boolean {
  const id = cluster.DBClusterIdentifier ?? ''
  if (!id.startsWith('quiver-sanitize-') || id.includes('prod') || id.includes('test')) return false
  if (tagValue(cluster, 'quiver:sanitize-clone') !== 'true') return false
  const ttl = tagValue(cluster, 'quiver:ttl')
  if (!ttl) return false
  const expires = Date.parse(ttl)
  return Number.isFinite(expires) && expires < now.getTime()
}

/** Hourly reaper. Deletes sanitize clones whose quiver:ttl is past. IAM: same delete statements as teardown. */
export async function reapExpiredClones(rds: RDSClient, now: Date = new Date()): Promise<string[]> {
  const clusters = await listSanitizeClusters(rds)
  const deleted: string[] = []
  for (const cluster of clusters) {
    if (!isExpiredClone(cluster, now)) continue
    const id = cluster.DBClusterIdentifier as string
    await teardownClone(rds, id)
    deleted.push(id)
    logInfo('reaper deleted clone', { clusterId: id })
  }
  return deleted
}
