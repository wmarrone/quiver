/** HTTP API DTOs for `/api/org-relationships`. */
export type OrgRelationshipResponse = {
  id: number
  slug: string
  sourceOrgId: number
  targetOrgId: number
  context: number
  isHipaaBa: boolean
  metadata: Record<string, unknown> | null
  deactivatedAt: string | null
  createdAt: string
  updatedAt: string
}

export type CreateOrgRelationshipRequest = {
  sourceOrgId: number
  targetOrgId: number
  context: number
  isHipaaBa?: boolean
  metadata?: Record<string, unknown> | null
}

/** PATCH /api/org-relationships/:slug — only BA flag and metadata (immutable graph). */
export type PatchOrgRelationshipRequest = {
  isHipaaBa?: boolean
  metadata?: Record<string, unknown> | null
}
