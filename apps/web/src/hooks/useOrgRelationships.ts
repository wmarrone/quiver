import type { OrgRelationshipResponse } from '@quiver/types'
import { useQuery } from '@tanstack/react-query'
import { useApiClient } from '@/providers/ApiClientProvider'

export type OrgRelationshipsBundle = {
  relationships: OrgRelationshipResponse[]
  hasHipaaBa: boolean
}

export function useOrgRelationships(orgSlug: string | undefined) {
  const client = useApiClient()
  return useQuery({
    queryKey: ['org-relationships', orgSlug],
    enabled: orgSlug != null && orgSlug.length > 0,
    queryFn: async (): Promise<OrgRelationshipsBundle> => {
      const rows = await client.orgs.listRelationships(orgSlug!)
      const relationships = rows.filter((r) => r.deactivatedAt == null)
      const hasHipaaBa = relationships.some((r) => r.isHipaaBa)
      return { relationships, hasHipaaBa }
    },
  })
}

/** Org IDs that participate in any active HIPAA BA relationship (for list BA column). */
export function useOrgIdsWithHipaaBa() {
  const client = useApiClient()
  return useQuery({
    queryKey: ['org-relationships', 'hipaa-ba-ids'],
    queryFn: async (): Promise<ReadonlySet<number>> => {
      const all = await client.orgRelationships.list()
      const active = all.filter((r) => r.deactivatedAt == null && r.isHipaaBa)
      const ids = new Set<number>()
      for (const r of active) {
        ids.add(r.sourceOrgId)
        ids.add(r.targetOrgId)
      }
      return ids
    },
  })
}
